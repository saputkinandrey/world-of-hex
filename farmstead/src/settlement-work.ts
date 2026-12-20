import { haulingWorkRate } from "./hauling-mobility";
import { createMobileLabour } from "./mobile-labour";
import type { MobilityState } from "./mobility";
import { InventoryObservation } from "./inventory-observation";
import { advanceInventoryOperation } from "./inventory-operations";
import type { ResourceTransaction } from "./journal-events";
import type { ResourceMovement } from "./process-runtime";
import {
    sumResourceMovements,
    type JournalEvent,
    type JournalWorkEvent,
} from "./journal-events";
import {
    advanceProduction,
    productionRecipe,
    productionOutput,
} from "./production";
import { advanceLocalBiology } from "./crop-biology";
import {
    DAYS_PER_WEEK,
    WORK_TOLERANCE,
    type FieldCampaign,
    type LabourBudget,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";
import type { CellInventories } from "./cell-inventory";
import { cellInventory, resourceMassKg } from "./cell-inventory";
import { TIMBER_ID } from "./materials";
import type { LoggingState } from "./logging";
import { advanceHauling, type HaulingState } from "./hauling";
import { advanceConstruction, type ConstructionState } from "./construction";
import { advanceLocalFields } from "./local-fields";
import { planSettlementJobs, fieldWeeklyLimit } from "./work-planning";
import type { WorkState, WorkJob } from "./work-jobs";
import { currentWeekOfYear, currentYear } from "./agriculture";
import {
    runWorkQueue,
    WORK_QUANTUM_PERSON_DAYS,
    type WorkExecutionInput,
    type WorkQueueResult,
} from "./work-queue";

import type { StockReservation } from "./stock-reservations";

import {
    scenarioWithTerritory,
    changeTerrain,
    registerCultivatedSites,
    type TerritoryState,
} from "./territory-state";
import { syncSowingReservation } from "./stock-reservations";

interface MobileWorkExecutionInput extends WorkExecutionInput {
    haulingRate?: number;
}
interface SettlementWorkInput {
    mobility?: MobilityState;
    occupiedDays?: ReadonlyMap<string, number>;
    observation?: InventoryObservation;
    territory: TerritoryState;
    reservations: readonly StockReservation[];
    scenario: FarmsteadScenario;
    elapsedDays: number;
    fields: FieldCampaign;
    logging: LoggingState;
    hauling: HaulingState;
    construction: ConstructionState;
    inventories: CellInventories;
    sites: readonly SettlementSite[];
    work: WorkState;
    budget: LabourBudget;
}
interface SettlementWorkResult {
    transactions: ResourceTransaction[];
    territory: TerritoryState;
    logging: LoggingState;
    reservations: StockReservation[];
    events: JournalEvent[];
    fields: FieldCampaign;
    hauling: HaulingState;
    construction: ConstructionState;
    inventories: CellInventories;
    completedSites: SettlementSite[];
    completedFieldIds: string[];
    producedTimberKg: number;
    consumedTimberKg: number;
    hauledKg: number;
    seedConsumedKg: number;
    harvestedKg: number;
    fieldLossKg: number;
    queue: WorkQueueResult;
    work: WorkState;
}
export function advanceSettlementWork(
    input: SettlementWorkInput,
): SettlementWorkResult {
    const observation =
        input.observation ?? new InventoryObservation(input.inventories);
    try {
        return runSettlementWork(
            {
                ...input,
                inventories: input.observation
                    ? input.inventories
                    : observation.inventories,
            },
            observation,
        );
    } finally {
        if (!input.observation) observation.close();
    }
}
function runSettlementWork(
    input: SettlementWorkInput,
    observation: InventoryObservation,
): SettlementWorkResult {
    let territory = input.territory;
    let scenario = scenarioWithTerritory(input.scenario, territory);
    let logging = input.logging;
    let reservations = [...input.reservations];
    const events: JournalEvent[] = [];
    const workEvents = new Map<string, JournalWorkEvent>();
    const transactions: ResourceTransaction[] = [];
    const biologyStart = observation.mark();
    const week = input.elapsedDays / DAYS_PER_WEEK + 1;
    const biology = advanceLocalBiology({
        campaign: input.fields,
        scenario,
        elapsedDays: input.elapsedDays,
        inventories: input.inventories,
    });
    const biologyMovements = observation.since(biologyStart);
    if (biologyMovements.length) {
        const transaction: ResourceTransaction = {
            purpose: "field",
            label: input.scenario.crop.name,
            movements: biologyMovements,
        };
        transactions.push(transaction);
        events.push({ kind: "process", ...transaction });
    }
    let fields = biology.campaign;
    let hauling = input.hauling;
    let construction = input.construction;
    let inventories = biology.inventories;
    let work = input.work;
    let resourceLimits: ReadonlyMap<string, number> = new Map();
    let inputLimits: ReadonlyMap<
        string,
        ReadonlyMap<string, number>
    > = new Map();
    const completedSites: SettlementSite[] = [];
    const completedFieldIds: string[] = [];
    const sites = (): readonly SettlementSite[] => [
        ...input.sites,
        ...completedSites,
    ];
    const fieldLabour = new Map<string, number>();
    let producedTimberKg = 0;
    let consumedTimberKg = 0;
    let hauledKg = 0;
    let seedConsumedKg = 0;
    let harvestedKg = 0;
    const fieldLimit = (id: string, action: "sowing" | "harvesting"): number =>
        fieldWeeklyLimit(
            fields,
            scenario,
            id,
            fieldLabour.get(`${id}:${action}`) ?? 0,
            action,
        );
    const tasks = (order: readonly string[]): WorkJob[] => {
        work = { ...work, order: [...order] };
        const plan = planSettlementJobs({
            scenario,
            reservations,
            territory,
            fields,
            hauling,
            construction,
            logging,
            inventories,
            sites: sites(),
            elapsedDays: input.elapsedDays,
            work,
            fieldLabour,
        });
        work = plan.work;
        hauling = plan.hauling;
        resourceLimits = plan.resourceLimits;
        inputLimits = plan.inputLimits;
        return work.jobs;
    };
    const record = (
        task: WorkJob,
        before: LabourBudget,
        after: LabourBudget,
        output: number,
        complete: boolean,
    ): LabourBudget => {
        work = {
            ...work,
            jobs: work.jobs.map((job) =>
                job.id === task.id
                    ? {
                          ...job,
                          usedPersonDays:
                              job.usedPersonDays +
                              after.usedPersonDays -
                              before.usedPersonDays,
                          producedOutput: job.producedOutput + output,
                          status: complete ? "completed" : job.status,
                      }
                    : job,
            ),
        };
        return after;
    };
    const executeProduction = ({
        task,
        budget,
        labourLimit,
    }: WorkExecutionInput): LabourBudget => {
        const recipe = productionRecipe(task.outputGoodId!);
        if (!recipe)
            throw new Error("Missing production recipe for job: " + task.id);
        const rate =
            productionOutput(recipe) / recipe.process.requiredPersonDays;
        const remaining =
            task.requestedOutput === null
                ? Infinity
                : Math.max(0, task.requestedOutput - task.producedOutput);
        const result = advanceProduction({
            outputLimit: Math.min(remaining, resourceLimits.get(task.id) ?? 0),
            goodId: task.outputGoodId!,
            tileId: task.entityId,
            scenario,
            inventories,
            budget,
            labourLimit: Math.min(
                labourLimit,
                (resourceLimits.get(task.id) ?? 0) / rate,
                remaining / rate,
            ),
        });
        inventories = result.inventories;
        if (task.outputGoodId === TIMBER_ID)
            producedTimberKg += result.producedOutput;
        const depletion = recipe.depletion;
        if (
            result.producedOutput > 0 &&
            depletion &&
            (cellInventory(inventories, task.entityId).naturalResources[
                depletion.resourceId
            ] ?? 0) <= WORK_TOLERANCE
        ) {
            territory = changeTerrain(
                territory,
                task.entityId,
                depletion.from,
                depletion.to,
            );
            scenario = scenarioWithTerritory(input.scenario, territory);
            if (logging.tileId === task.entityId)
                logging = { tileId: null, active: false };
            events.push({
                kind: "message",
                tileId: task.entityId,
                message: depletion.message,
            });
        }
        return record(
            task,
            budget,
            result.budget,
            result.producedOutput,
            remaining <= result.producedOutput + WORK_TOLERANCE,
        );
    };
    const executeHauling = ({
        task,
        budget,
        labourLimit,
        haulingRate = 1,
    }: MobileWorkExecutionInput): LabourBudget => {
        const order = hauling.orders.find(
            (entry) => entry.id === task.entityId,
        )!;
        const result = advanceHauling({
            hauling: { orders: [order] },
            workRate: haulingRate,
            scenario,
            sites: sites(),
            inventories,
            budget,
            labourLimit: Math.min(
                labourLimit,
                ((resourceLimits.get(task.id) ?? 0) *
                    order.work.requiredPersonDays) /
                    order.work.requiredInput /
                    haulingRate,
            ),
        });
        hauling = {
            orders: hauling.orders.map((entry) =>
                entry.id === order.id ? result.hauling.orders[0] : entry,
            ),
        };
        inventories = result.inventories;
        hauledKg += result.movedKg;
        return record(
            task,
            budget,
            result.budget,
            result.movedKg / resourceMassKg(order.goodId),
            result.hauling.orders[0].work.requiredPersonDays -
                result.hauling.orders[0].work.completedPersonDays <=
                WORK_TOLERANCE,
        );
    };
    const executeConstruction = ({
        task,
        budget,
        labourLimit,
    }: WorkExecutionInput): LabourBudget => {
        const project = construction.projects.find(
            (entry) => entry.id === task.entityId,
        )!;
        const result = advanceConstruction({
            construction: { projects: [project] },
            inventories,
            budget,
            labourLimit,
            inputLimits: inputLimits,
            week,
        });
        construction = {
            projects: construction.projects.map((entry) =>
                entry.id === project.id
                    ? result.construction.projects[0]
                    : entry,
            ),
        };
        inventories = result.inventories;
        consumedTimberKg += result.consumedTimberKg;
        completedSites.push(...result.completedSites);
        if (
            result.completedSites.some(
                (site) =>
                    site.capabilities.cultivatedAreaHectares !== undefined,
            )
        ) {
            const before = scenario;
            const change = registerCultivatedSites(
                territory,
                fields,
                result.completedSites,
                scenario,
            );
            territory = change.territory;
            fields = change.fields;
            scenario = scenarioWithTerritory(input.scenario, territory);
            reservations = syncSowingReservation(
                reservations,
                before,
                scenario,
            );
        }
        return record(
            task,
            budget,
            result.budget,
            (result.budget.usedPersonDays - budget.usedPersonDays) /
                project.assembly.requiredPersonDays,
            result.construction.projects[0].completedAtWeek !== null,
        );
    };
    const executeField = ({
        task,
        budget,
        labourLimit,
    }: WorkExecutionInput): LabourBudget => {
        const plot = fields.plots.find(
            (entry) => entry.fieldId === task.entityId,
        )!;
        const action = task.id.endsWith(":sowing") ? "sowing" : "harvesting";
        const result = advanceLocalFields({
            action,
            campaign: { ...fields, plots: [plot] },
            scenario,
            sites: sites(),
            inventories,
            elapsedDays: input.elapsedDays,
            labourLimit: Math.min(
                labourLimit,
                fieldLimit(plot.fieldId, action),
                action === "sowing" && plot.sowing.requiredInput > 0
                    ? ((resourceLimits.get(task.id) ?? 0) *
                          resourceMassKg(scenario.crop.goodId) *
                          plot.sowing.requiredPersonDays) /
                          plot.sowing.requiredInput
                    : labourLimit,
            ),
            budget,
        });
        const plots = fields.plots.map((entry) =>
            entry.fieldId === plot.fieldId ? result.campaign.plots[0] : entry,
        );
        const complete =
            fields.plots.some(
                (entry) => !["harvested", "failed"].includes(entry.phase),
            ) &&
            plots.every((entry) =>
                ["harvested", "failed"].includes(entry.phase),
            ) &&
            plots.some((entry) => entry.phase === "harvested");
        fields = {
            ...fields,
            plots,
            lastHarvestYear: complete
                ? currentYear(input.elapsedDays)
                : fields.lastHarvestYear,
        };
        fieldLabour.set(
            `${plot.fieldId}:${action}`,
            (fieldLabour.get(`${plot.fieldId}:${action}`) ?? 0) +
                result.budget.usedPersonDays -
                budget.usedPersonDays,
        );
        inventories = result.inventories;
        seedConsumedKg += result.seedConsumedKg;
        harvestedKg += result.harvestedKg;
        completedFieldIds.push(...result.completedFieldIds);
        const updated = result.campaign.plots[0];
        const completeJob =
            action === "sowing"
                ? !updated.sowingOpen
                : updated.cohorts.every((cohort) =>
                      ["harvested", "failed"].includes(cohort.phase),
                  ) && !updated.sowingOpen;
        return record(
            task,
            budget,
            result.budget,
            action === "sowing"
                ? ((result.budget.usedPersonDays - budget.usedPersonDays) *
                      plot.areaHectares) /
                      plot.sowing.requiredPersonDays
                : result.harvestedKg,
            completeJob,
        );
    };
    const executors: Record<
        WorkJob["kind"],
        (allocation: MobileWorkExecutionInput) => LabourBudget
    > = {
        inventory: ({ task, budget, labourLimit }) => {
            const result = advanceInventoryOperation(
                inventories,
                task.inventoryOperation!,
                budget,
                labourLimit,
            );
            inventories = result.inventories;
            work = {
                ...work,
                jobs: work.jobs.map((job) =>
                    job.id === task.id
                        ? { ...job, inventoryOperation: result.operation }
                        : job,
                ),
            };
            return record(
                task,
                budget,
                result.budget,
                result.complete ? 1 : 0,
                result.complete,
            );
        },
        production: executeProduction,
        hauling: executeHauling,
        construction: executeConstruction,
        field: executeField,
    };
    const allocateLabour = input.mobility
        ? createMobileLabour(scenario, input.mobility, input.occupiedDays)
        : null;
    const workPlace = (task: WorkJob): string => {
        if (task.kind === "hauling")
            return hauling.orders.find((order) => order.id === task.entityId)!
                .fromTileId;
        if (task.kind === "construction")
            return construction.projects.find(
                (project) => project.id === task.entityId,
            )!.tileId;
        if (task.kind === "field")
            return scenario.fields.find((field) => field.id === task.entityId)!
                .tileId;
        return task.entityId;
    };
    const queue = runWorkQueue({
        overhead: (task) =>
            allocateLabour?.overhead(
                workPlace(task),
                Math.max(
                    WORK_QUANTUM_PERSON_DAYS,
                    task.minimumProgressPersonDays ?? 0,
                ),
            ) ?? 0,
        order: work.order,
        budget: input.budget,
        tasks,
        execute: (allocation) => {
            const { task, budget } = allocation;
            const start = observation.mark();
            const project =
                task.kind === "construction"
                    ? construction.projects.find(
                          (entry) => entry.id === task.entityId,
                      )
                    : undefined;
            const field =
                task.kind === "field"
                    ? scenario.fields.find(
                          (entry) => entry.id === task.entityId,
                      )
                    : undefined;
            const haul =
                task.kind === "hauling"
                    ? hauling.orders.find((entry) => entry.id === task.entityId)
                    : undefined;
            const tileId =
                project?.tileId ??
                field?.tileId ??
                haul?.toTileId ??
                task.entityId;
            const slice = allocateLabour?.allocate(
                workPlace(task),
                allocation.labourLimit,
                haul
                    ? (actor) => haulingWorkRate(actor, haul, scenario) > 0
                    : undefined,
                !!haul,
            );
            const executed = executors[task.kind]({
                ...allocation,
                labourLimit: slice?.productive ?? allocation.labourLimit,
                haulingRate:
                    haul && slice?.actor
                        ? haulingWorkRate(slice.actor, haul, scenario)
                        : 1,
            });
            const travel =
                slice?.commit(
                    executed.usedPersonDays - budget.usedPersonDays,
                ) ?? 0;
            if (travel > 0)
                work = {
                    ...work,
                    jobs: work.jobs.map((job) =>
                        job.id === task.id
                            ? {
                                  ...job,
                                  travelPersonDays:
                                      (job.travelPersonDays ?? 0) + travel,
                              }
                            : job,
                    ),
                };
            const after = {
                ...executed,
                usedPersonDays: executed.usedPersonDays + travel,
                travelPersonDays: travel,
            };
            const personDays = executed.usedPersonDays - budget.usedPersonDays;
            const changes = observation.since(start);
            if (personDays > 0 || changes.length) {
                const previous = workEvents.get(task.id);
                const event: JournalWorkEvent = {
                    kind: "work",
                    jobId: task.id,
                    workKind: task.kind,
                    subject:
                        project?.name ??
                        sites().find((site) => site.id === field?.id)?.name,
                    tileId,
                    fromTileId: haul?.fromTileId,
                    personDays: (previous?.personDays ?? 0) + personDays,
                    travelPersonDays:
                        (previous?.travelPersonDays ?? 0) + travel,
                    completed:
                        work.jobs.find((entry) => entry.id === task.id)
                            ?.status === "completed",
                    movements: sumResourceMovements([
                        ...(previous?.movements ?? []),
                        ...changes,
                    ]),
                };
                if (previous) Object.assign(previous, event);
                else {
                    workEvents.set(task.id, event);
                    events.push(event);
                }
            }
            return after;
        },
    });
    transactions.push(
        ...[...workEvents.values()].map((event) => ({
            purpose: event.workKind,
            label: event.subject ?? event.workKind,
            movements: event.movements,
        })),
    );
    return {
        transactions,
        territory,
        logging,
        reservations,
        events,
        fields,
        hauling,
        construction,
        inventories,
        completedSites,
        completedFieldIds,
        producedTimberKg,
        consumedTimberKg,
        hauledKg,
        seedConsumedKg,
        harvestedKg,
        fieldLossKg: biology.fieldLossKg,
        queue,
        work: { ...work, order: queue.order },
    };
}
