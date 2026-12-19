import {
    projectDemand,
    performWork,
    WORK_TOLERANCE,
    type WorkProcess,
} from "@wohex/domain-data/economy";
import type { FieldCampaign, FlowEntry } from "@wohex/domain-data/economy";
import { constructionCanWork, type ConstructionState } from "./construction";
import type { FarmsteadScenario } from "./scenario-types";
import type { StockReservation } from "./stock-reservations";
import { remainingHaulQuantity, type HaulingState } from "./hauling";
import { getGoodMassKg } from "./catalog";
import { physicalEntity } from "./physical-entities";
import { CLOTH_ID } from "./materials";
import { sackDefinition } from "./packing-profiles";
import { productionRecipe, productionOutput } from "./production";
import {
    effectivePriority,
    orderWorkJobs,
    isActiveJob,
    workPriorities,
    type WorkJob,
    type WorkPriority,
    type WorkState,
} from "./work-jobs";

// Transient consumer contract: eligibility is evaluated against unclaimed local
// inputs as one batch. The allocator does not know any process-specific norm.
export interface LocalWorkRequirement {
    canAdvance: (available: ReadonlyMap<string, number>) => boolean;
}
export interface SupplyDemand {
    localWork?: LocalWorkRequirement;
    localInputTileId?: string;
    claimLocalStock?: boolean;
    id: string;
    tileId: string;
    flow: FlowEntry;
    priority: WorkPriority;
    jobId?: string;
    constructionId?: string;
    consumerJobId?: string;
    stockReservationId?: string;
    manualOrderId?: string;
    productionJobId?: string;
}
export interface DemandInput {
    scenario: FarmsteadScenario;
    fields: FieldCampaign;
    construction: ConstructionState;
    hauling: HaulingState;
    reservations: readonly StockReservation[];
    work: WorkState;
}
function canPerformMinimumWork(
    process: WorkProcess,
    availableInput: number,
): boolean {
    return (
        performWork({
            process,
            budget: {
                availablePersonDays: process.requiredPersonDays,
                usedPersonDays: 0,
            },
            labourLimit:
                process.requiredPersonDays - process.completedPersonDays,
            availableInput,
            outputCapacity: process.totalOutput,
        }).usedPersonDays > WORK_TOLERANCE
    );
}

// Adapters describe requirements only. Claims, promises, production and delivery
// are handled by the same allocator for every demand.
export function supplyDemands(input: DemandInput): SupplyDemand[] {
    const job = (id: string): WorkJob => {
        const value = input.work.jobs.find((entry) => entry.id === id);
        if (!value) throw new Error("Missing supply job: " + id);
        return value;
    };
    const result: SupplyDemand[] = [];
    for (const owner of input.work.jobs.filter(
        (job) =>
            job.kind === "inventory" &&
            isActiveJob(job) &&
            job.status !== "paused" &&
            job.inventoryOperation?.request.action === "sew",
    )) {
        result.push({
            id: `${owner.id}|${CLOTH_ID}`,
            jobId: owner.id,
            consumerJobId: owner.id,
            tileId: owner.entityId,
            localWork: {
                canAdvance: (available) =>
                    (available.get(CLOTH_ID) ?? 0) >= sackDefinition.tareMassKg,
            },
            flow: {
                entity: physicalEntity(CLOTH_ID),
                quantity: sackDefinition.tareMassKg,
            },
            priority: effectivePriority(owner),
        });
    }
    for (const project of input.construction.projects) {
        if (project.cancelled || project.completedAtWeek !== null) continue;
        const owner = job(`build:${project.id}`);
        const localWork: LocalWorkRequirement = {
            canAdvance: (available) => constructionCanWork(project, available),
        };
        for (const flow of projectDemand(project.graph).values())
            result.push({
                id: `${owner.id}|${flow.entity.id}`,
                localWork,
                jobId: owner.id,
                constructionId: project.id,
                tileId: project.tileId,
                flow,
                priority: effectivePriority(owner),
            });
    }
    for (const plot of input.fields.plots) {
        if (plot.phase !== "sowing") continue;
        const field = input.scenario.fields.find(
            (entry) => entry.id === plot.fieldId,
        );
        const owner = input.work.jobs.find(
            (entry) =>
                entry.kind === "field" &&
                entry.entityId === plot.fieldId &&
                isActiveJob(entry) &&
                entry.id.endsWith(":sowing"),
        );
        if (!field || !owner)
            throw new Error("Missing sowing demand: " + plot.fieldId);
        result.push({
            id: `${owner.id}|${input.scenario.crop.goodId}`,
            jobId: owner.id,
            consumerJobId: owner.id,
            localWork: {
                canAdvance: (available) =>
                    canPerformMinimumWork(
                        plot.sowing,
                        (available.get(input.scenario.crop.goodId) ?? 0) *
                            getGoodMassKg(input.scenario.crop.goodId),
                    ),
            },
            tileId: field.tileId,
            priority: effectivePriority(owner),
            flow: {
                entity: physicalEntity(input.scenario.crop.goodId),
                quantity:
                    (Math.max(
                        0,
                        1 -
                            plot.sowing.completedPersonDays /
                                plot.sowing.requiredPersonDays,
                    ) *
                        plot.sowing.requiredInput) /
                    getGoodMassKg(input.scenario.crop.goodId),
            },
        });
    }
    for (const reservation of input.reservations)
        result.push({
            id: reservation.id,
            claimLocalStock: false,
            stockReservationId: reservation.id,
            tileId: reservation.tileId,
            priority: workPriorities.onDemand,
            flow: {
                entity: physicalEntity(reservation.goodId),
                quantity: reservation.quantity,
            },
        });
    for (const order of input.hauling.orders) {
        if (
            order.constructionId ||
            order.consumerJobId ||
            order.stockReservationId ||
            order.cancelled ||
            remainingHaulQuantity(order) <= WORK_TOLERANCE
        )
            continue;
        const owner = job(`haul:${order.id}`);
        result.push({
            id: owner.id,
            jobId: owner.id,
            manualOrderId: order.id,
            localInputTileId: order.fromTileId,
            localWork: {
                canAdvance: (available) =>
                    canPerformMinimumWork(
                        order.work,
                        available.get(order.goodId) ?? 0,
                    ),
            },
            tileId: order.toTileId,
            priority: effectivePriority(owner),
            flow: {
                entity: physicalEntity(order.goodId),
                quantity: remainingHaulQuantity(order),
            },
        });
    }
    for (const owner of input.work.jobs.filter(
        (entry) =>
            entry.kind === "production" &&
            entry.parentId === null &&
            !entry.stockReservationId &&
            entry.requestedOutput === null &&
            entry.priority !== workPriorities.onDemand &&
            entry.status !== "paused" &&
            isActiveJob(entry),
    )) {
        const recipe = productionRecipe(owner.outputGoodId!);
        if (!recipe)
            throw new Error("Missing explicit production recipe: " + owner.id);
        result.push({
            id: owner.id,
            jobId: owner.id,
            productionJobId: owner.id,
            tileId: owner.entityId,
            priority: effectivePriority(owner),
            flow: {
                entity: physicalEntity(owner.outputGoodId!),
                quantity: productionOutput(recipe),
            },
        });
    }
    const positions = new Map(
        orderWorkJobs(input.work.jobs, input.work.order).map((entry, index) => [
            entry.id,
            index,
        ]),
    );
    return result.sort(
        (a, b) =>
            b.priority - a.priority ||
            (positions.get(a.jobId ?? "") ?? positions.size) -
                (positions.get(b.jobId ?? "") ?? positions.size),
    );
}
