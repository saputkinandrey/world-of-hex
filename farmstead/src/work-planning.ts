import {
    DAYS_PER_WEEK,
    WORK_TOLERANCE,
    storedFoodMassKg,
    projectMinimumProgress,
    type FieldCampaign,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";
import { constructionCanWork, type ConstructionState } from "./construction";
import type { LoggingState } from "./logging";
import {
    availableHaulQuantity,
    remainingHaulQuantity,
    type HaulingState,
} from "./hauling";
import {
    cellInventory,
    resourceName,
    type CellInventories,
} from "./cell-inventory";
import { cellFoodStore } from "./local-food-storage";
import { TIMBER_ID } from "./materials";
import { productionRecipe, productionOutput } from "./production";
import { effectivePriority } from "./work-jobs";
import {
    inventoryOperationBlocker,
    inventoryOperationReferenceExists,
} from "./inventory-operations";
import { CLOTH_ID } from "./materials";
import { sackDefinition } from "./packing-profiles";
import {
    planWorkSupply,
    type WorkSupplyResult,
} from "./construction-deliveries";
import {
    defineJob,
    dependencyBlocker,
    isActiveJob,
    workPriorities,
    type JobDefinition,
    type WorkState,
} from "./work-jobs";

import type { StockReservation } from "./stock-reservations";

import { scenarioWithTerritory, type TerritoryState } from "./territory-state";

interface WorkPlanningInput {
    territory: TerritoryState;
    reservations: readonly StockReservation[];
    scenario: FarmsteadScenario;
    fields: FieldCampaign;
    construction: ConstructionState;
    logging: LoggingState;
    hauling: HaulingState;
    inventories: CellInventories;
    sites: readonly SettlementSite[];
    elapsedDays: number;
    work: WorkState;
    fieldLabour: ReadonlyMap<string, number>;
}
export function fieldWeeklyLimit(
    campaign: FieldCampaign,
    scenario: FarmsteadScenario,
    id: string,
    used: number,
    action: "sowing" | "harvesting" = campaign.plots.find(
        (entry) => entry.fieldId === id,
    )!.phase === "sowing"
        ? "sowing"
        : "harvesting",
): number {
    const plot = campaign.plots.find((entry) => entry.fieldId === id)!;
    const cap =
        action === "sowing"
            ? plot.sowing.requiredPersonDays / scenario.crop.phases.sowingWeeks
            : plot.harvesting.requiredPersonDays /
              scenario.crop.phases.harvestingWeeks;
    return Math.max(0, cap - used);
}
function fieldDefinitions(input: WorkPlanningInput): JobDefinition[] {
    const week = input.elapsedDays / DAYS_PER_WEEK + 1;
    return input.fields.plots.flatMap((plot) => {
        const field = input.scenario.fields.find(
            (entry) => entry.id === plot.fieldId,
        )!;
        const local = cellInventory(input.inventories, field.tileId);
        const store = cellFoodStore(
            input.scenario,
            input.sites,
            field.tileId,
            local.food,
        );
        const actions: ("sowing" | "harvesting")[] = [];
        if (plot.sowingOpen) actions.push("sowing");
        if (
            input.fields.harvestOrdered &&
            plot.cohorts.some(
                (cohort) => !["harvested", "failed"].includes(cohort.phase),
            )
        )
            actions.push("harvesting");
        return actions.map((action) => {
            const sowing = action === "sowing";
            const ready = plot.cohorts.some(
                (cohort) =>
                    ["ready", "harvesting", "storage-blocked"].includes(
                        cohort.phase,
                    ) && cohort.matureAtWeek! < week,
            );
            const blockedReason =
                fieldWeeklyLimit(
                    input.fields,
                    input.scenario,
                    plot.fieldId,
                    input.fieldLabour.get(`${plot.fieldId}:${action}`) ?? 0,
                    action,
                ) <= WORK_TOLERANCE
                    ? "Недельная норма работ выполнена"
                    : sowing &&
                        (local.food[input.scenario.crop.goodId] ?? 0) <= 0
                      ? "Нет семян в клетке поля"
                      : !sowing && !ready
                        ? "Нет созревших частей поля для сбора"
                        : !sowing &&
                            store.capacityKg -
                                storedFoodMassKg(local.food, store) <=
                                WORK_TOLERANCE
                          ? "Нет места для урожая"
                          : null;
            return {
                id: `field:${input.fields.lastSownYear}:${plot.fieldId}:${sowing ? "sowing" : "harvest"}`,
                kind: "field" as const,
                minimumProgressPersonDays: sowing
                    ? Math.min(
                          plot.sowing.minimumProgressPersonDays ?? 0,
                          plot.sowing.requiredPersonDays -
                              plot.sowing.completedPersonDays,
                      )
                    : Math.min(
                          ...plot.cohorts
                              .filter((cohort) =>
                                  [
                                      "ready",
                                      "harvesting",
                                      "storage-blocked",
                                  ].includes(cohort.phase),
                              )
                              .map((cohort) =>
                                  Math.min(
                                      cohort.harvesting
                                          .minimumProgressPersonDays ?? 0,
                                      cohort.harvesting.requiredPersonDays -
                                          cohort.harvesting.completedPersonDays,
                                  ),
                              ),
                          1,
                      ),
                entityId: plot.fieldId,
                name: `${sowing ? "Посев" : "Сбор"} · ${field.tileId}`,
                parentId: null,
                dependencies: [],
                dependencyMode: "all" as const,
                requestedOutput: null,
                status: blockedReason
                    ? ("blocked" as const)
                    : ("ready" as const),
                blockedReason,
            };
        });
    });
}
function haulingDefinitions(input: WorkPlanningInput): JobDefinition[] {
    return input.hauling.orders.map((order) => ({
        id: `haul:${order.id}`,
        kind: "hauling",
        minimumProgressPersonDays: Math.min(
            order.work.minimumProgressPersonDays ?? 0,
            order.work.requiredPersonDays - order.work.completedPersonDays,
        ),
        entityId: order.id,
        name: `Доставка: ${resourceName(order.goodId)} · ${order.fromTileId} → ${order.toTileId}`,
        parentId:
            order.consumerJobId ??
            (order.constructionId ? `build:${order.constructionId}` : null),
        stockReservationId: order.stockReservationId,
        dependencies: order.producerJobId
            ? [{ jobId: order.producerJobId, condition: "output" }]
            : [],
        dependencyMode: "all",
        requestedOutput: order.work.totalOutput,
        status: order.cancelled
            ? "cancelled"
            : remainingHaulQuantity(order) <= WORK_TOLERANCE
              ? "completed"
              : "ready",
        blockedReason: null,
    }));
}
function baseDefinitions(input: WorkPlanningInput): JobDefinition[] {
    const definitions: JobDefinition[] = [
        ...fieldDefinitions(input),
        ...haulingDefinitions(input),
    ];
    for (const project of input.construction.projects)
        definitions.push({
            id: `build:${project.id}`,
            entityId: project.id,
            kind: "construction",
            name: `${project.name} · ${project.tileId}`,
            parentId: null,
            dependencies: [],
            dependencyMode: "any",
            requestedOutput: 1,
            status: project.cancelled
                ? "cancelled"
                : project.completedAtWeek === null
                  ? "ready"
                  : "completed",
            blockedReason: null,
        });
    if (input.logging.tileId !== null)
        definitions.push({
            id: `logging:${input.logging.tileId}`,
            kind: "production",
            outputGoodId: TIMBER_ID,
            entityId: input.logging.tileId,
            name: `Заготовка древесины · ${input.logging.tileId}`,
            parentId: null,
            dependencies: [],
            dependencyMode: "all",
            requestedOutput: null,
            status: input.logging.active ? "ready" : "paused",
            blockedReason: null,
        });
    return definitions;
}
export function planSettlementJobs(input: WorkPlanningInput): WorkSupplyResult {
    input = {
        ...input,
        scenario: scenarioWithTerritory(input.scenario, input.territory),
    };
    const definitions = baseDefinitions(input);
    const byId = new Map(
        definitions.map((definition) => [definition.id, definition]),
    );
    let jobs = input.work.jobs.map((job) => {
        const definition = byId.get(job.id);
        if (definition) return defineJob(definition, job);
        if (job.kind === "field" && isActiveJob(job))
            return {
                ...job,
                status: "cancelled" as const,
                blockedReason: "Полевой процесс завершён или прекращён",
            };
        if (
            job.kind === "production" &&
            job.parentId === null &&
            !job.stockReservationId
        )
            return input.scenario.tiles.find((tile) => tile.id === job.entityId)
                ?.terrain !== "forest"
                ? { ...job, status: "completed" as const, blockedReason: null }
                : { ...job, status: "paused" as const };
        return job;
    });
    const existingIds = new Set(jobs.map((job) => job.id));
    for (const definition of definitions)
        if (!existingIds.has(definition.id)) jobs.push(defineJob(definition));
    const supply = planWorkSupply({
        ...input,
        work: { ...input.work, jobs },
    });
    const haulInput = { ...input, hauling: supply.hauling };
    const positions = new Map(
        supply.work.jobs.map((job, index) => [job.id, index]),
    );
    const ordersById = new Map(
        supply.hauling.orders.map((order) => [order.id, order]),
    );
    for (const definition of haulingDefinitions(haulInput)) {
        const index = positions.get(definition.id) ?? -1;
        const job = defineJob(definition, supply.work.jobs[index]);
        if (
            definition.parentId === null &&
            ordersById.get(definition.entityId)?.stockReservationId
        )
            job.priority = workPriorities.onDemand;
        if (index < 0) {
            positions.set(job.id, supply.work.jobs.length);
            supply.work.jobs.push(job);
        } else supply.work.jobs[index] = job;
    }
    const suppliedById = new Map(supply.work.jobs.map((job) => [job.id, job]));
    const projectsById = new Map(
        input.construction.projects.map((project) => [project.id, project]),
    );
    jobs = supply.work.jobs.map((job) => {
        const parent = job.parentId
            ? suppliedById.get(job.parentId)
            : undefined;
        if (job.parentId && !parent)
            throw new Error("Missing parent work job: " + job.parentId);
        const priority = parent ? effectivePriority(parent) : job.priority;
        if (!isActiveJob(job) || job.status === "paused")
            return priority === job.priority ? job : { ...job, priority };
        let updated = { ...job, priority };
        if (!isActiveJob(updated) || updated.status === "paused")
            return updated;
        let blockedReason: string | null = updated.blockedReason;
        if (updated.kind === "inventory") {
            if (
                !inventoryOperationReferenceExists(
                    input.inventories,
                    updated.inventoryOperation!,
                )
            )
                return {
                    ...updated,
                    status: "cancelled" as const,
                    blockedReason:
                        "Предмет или партия больше не находятся в указанном месте",
                };
            blockedReason = inventoryOperationBlocker(
                input.inventories,
                updated.inventoryOperation!,
            );
            if (
                updated.inventoryOperation?.request.action === "sew" &&
                (supply.inputLimits.get(updated.id)?.get(CLOTH_ID) ?? 0) <
                    sackDefinition.tareMassKg
            )
                blockedReason =
                    "Ткань уже обещана другой работе или отсутствует";
        }
        if (updated.kind === "production") {
            const recipe = productionRecipe(updated.outputGoodId!);
            if (!recipe)
                throw new Error("Missing production recipe: " + updated.id);
            const rate =
                productionOutput(recipe) / recipe.process.requiredPersonDays;
            updated.minimumProgressPersonDays = Math.min(
                recipe.process.minimumProgressPersonDays ?? 0,
                (supply.resourceLimits.get(updated.id) ?? 0) / rate,
            );
            blockedReason =
                (supply.resourceLimits.get(updated.id) ?? 0) > WORK_TOLERANCE
                    ? null
                    : "Нет доступных входов процесса или потребности";
        }
        if (updated.kind === "hauling") {
            const order = ordersById.get(updated.entityId)!;
            blockedReason =
                availableHaulQuantity({
                    order,
                    inventories: input.inventories,
                    scenario: input.scenario,
                    sites: input.sites,
                }) <= WORK_TOLERANCE ||
                (supply.resourceLimits.get(updated.id) ?? 0) <= WORK_TOLERANCE
                    ? "Нет доступного груза или места в клетке назначения"
                    : null;
        }
        if (updated.kind === "field") {
            const plot = input.fields.plots.find(
                (entry) => entry.fieldId === updated.entityId,
            )!;
            if (updated.id.endsWith(":sowing")) {
                const hasSeeds =
                    (supply.resourceLimits.get(updated.id) ?? 0) >
                    WORK_TOLERANCE;
                updated.dependencyMode = "any";
                updated.dependencies = hasSeeds
                    ? []
                    : supply.hauling.orders
                          .filter(
                              (order) =>
                                  order.consumerJobId === updated.id &&
                                  !order.cancelled,
                          )
                          .map((order) => ({
                              jobId: `haul:${order.id}`,
                              condition: "output" as const,
                          }));
                if (
                    !hasSeeds &&
                    blockedReason !== "Недельная норма работ выполнена"
                )
                    blockedReason = "Ожидает доставку посевного зерна";
            }
        }
        if (updated.kind === "construction") {
            const project = projectsById.get(updated.entityId)!;
            const hasMaterial = constructionCanWork(
                project,
                supply.inputLimits.get(updated.id) ?? new Map(),
            );
            updated.minimumProgressPersonDays = projectMinimumProgress(
                project.graph,
                supply.inputLimits.get(updated.id) ?? new Map(),
            );
            updated.dependencies = hasMaterial
                ? []
                : supply.hauling.orders
                      .filter(
                          (order) =>
                              order.constructionId === project.id &&
                              !order.cancelled,
                      )
                      .map((order) => ({
                          jobId: `haul:${order.id}`,
                          condition: "output" as const,
                      }));
            blockedReason = hasMaterial
                ? null
                : "Ожидает материалы или ресурс на месте";
        }
        return {
            ...updated,
            blockedReason,
            status: blockedReason ? ("blocked" as const) : ("ready" as const),
        };
    });
    const plannedById = new Map(jobs.map((job) => [job.id, job]));
    jobs = jobs.map((job) => {
        if (!isActiveJob(job) || job.status === "paused") return job;
        const blockedReason =
            job.blockedReason ?? dependencyBlocker(job, plannedById);
        return {
            ...job,
            blockedReason,
            status: blockedReason ? ("blocked" as const) : ("ready" as const),
        };
    });
    const activeIds = new Set(jobs.filter(isActiveJob).map((job) => job.id));
    return {
        ...supply,
        work: {
            ...supply.work,
            jobs,
            order: supply.work.order.filter((id) => activeIds.has(id)),
        },
    };
}
