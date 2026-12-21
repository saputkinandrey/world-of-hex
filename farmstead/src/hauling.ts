import { assertResourceQuantity } from "./resource-portions";
import {
    performWork,
    WORK_TOLERANCE,
    storedFoodMassKg,
    type LabourBudget,
    type WorkProcess,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";
import { constructionGood } from "./materials";
import { physicalEntity } from "./physical-entities";
import { haulingSteps } from "./hauling-paths";
import {
    cellInventory,
    transferResource,
    resourceMassKg,
    resourceQuantity,
    type CellInventories,
} from "./cell-inventory";
import { cellFoodStore } from "./local-food-storage";

// Explicit prototype assumptions, not LTC3 production norms.
export const haulingRules = {
    loadKg: 20,
    metersPerHour: 4000,
    hoursPerDay: 8,
    handlingMinutes: 5,
};
export interface HaulOrder {
    demandId?: string;
    id: string;
    fromTileId: string;
    toTileId: string;
    goodId: string;
    distanceMeters: number;
    work: WorkProcess;
    constructionId?: string;
    consumerJobId?: string;
    stockReservationId?: string;
    producerJobId?: string;
    cancelled: boolean;
}
export interface HaulingState {
    orders: HaulOrder[];
}
export interface HaulRequest {
    fromTileId: string;
    toTileId: string;
    goodId: string;
    quantity: number;
}
export function haulingDistance(
    scenario: FarmsteadScenario,
    from: string,
    to: string,
): number {
    if (from === to) throw new Error("Выберите разные клетки для переноса.");
    const distance = findHaulingDistance(scenario, from, to);
    if (distance === null)
        throw new Error(
            "Нет сухопутного пути: переправа через реку пока не поддерживается.",
        );
    return distance;
}
export function findHaulingDistance(
    scenario: FarmsteadScenario,
    from: string,
    to: string,
): number | null {
    const steps = haulingSteps(scenario.tiles, from, to);
    return steps === null ? null : steps * scenario.tileSideMeters;
}
export function remainingHaulQuantity(order: HaulOrder): number {
    return Math.max(
        0,
        order.work.totalOutput *
            (1 -
                order.work.completedPersonDays / order.work.requiredPersonDays),
    );
}
export function retargetHaulOrder(
    order: HaulOrder,
    remaining: number,
): HaulOrder {
    if (Math.abs(remaining - remainingHaulQuantity(order)) <= WORK_TOLERANCE)
        return order;
    if (!Number.isFinite(remaining) || remaining <= 0)
        throw new Error("Invalid remaining delivery quantity.");
    const completed = order.work.totalOutput - remainingHaulQuantity(order);
    const total = completed + remaining;
    return {
        ...order,
        work: {
            ...order.work,
            requiredInput: total,
            totalOutput: total,
            requiredPersonDays:
                (total * order.work.requiredPersonDays) /
                order.work.totalOutput,
        },
    };
}
export function createHaulOrder(
    request: HaulRequest,
    scenario: FarmsteadScenario,
    sequence: number,
): HaulOrder {
    if (!Number.isFinite(request.quantity) || request.quantity <= 0)
        throw new Error("Количество для переноса должно быть положительным.");
    assertResourceQuantity(request.goodId, request.quantity);
    const distanceMeters = haulingDistance(
        scenario,
        request.fromTileId,
        request.toTileId,
    );
    const massKg = request.quantity * resourceMassKg(request.goodId);
    const hoursPerLoad =
        (2 * distanceMeters) / haulingRules.metersPerHour +
        haulingRules.handlingMinutes / 60;
    const requiredPersonDays =
        ((massKg / haulingRules.loadKg) * hoursPerLoad) /
        haulingRules.hoursPerDay;
    if (!Number.isFinite(requiredPersonDays))
        throw new Error("Invalid hauling workload.");
    const id = `haul-${sequence}`;
    return {
        fromTileId: request.fromTileId,
        toTileId: request.toTileId,
        goodId: request.goodId,
        id,
        distanceMeters,
        cancelled: false,
        work: {
            minimumProgressPersonDays: hoursPerLoad / haulingRules.hoursPerDay,
            id,
            requiredPersonDays,
            completedPersonDays: 0,
            requiredInput: request.quantity,
            totalOutput: request.quantity,
        },
    };
}
interface HaulingWeekInput {
    workRate?: number;
    hauling: HaulingState;
    inventories: CellInventories;
    scenario: FarmsteadScenario;
    sites: readonly SettlementSite[];
    budget: LabourBudget;
    labourLimit: number;
}
interface HaulingWeekResult {
    hauling: HaulingState;
    inventories: CellInventories;
    budget: LabourBudget;
    movedKg: number;
}
interface HaulAvailabilityInput {
    order: HaulOrder;
    inventories: CellInventories;
    scenario: FarmsteadScenario;
    sites: readonly SettlementSite[];
}
export function availableHaulQuantity(input: HaulAvailabilityInput): number {
    const { order } = input;
    if (order.cancelled) return 0;
    const source = cellInventory(input.inventories, order.fromTileId);
    const target = cellInventory(input.inventories, order.toTileId);
    const massLimited =
        !constructionGood(order.goodId) && order.goodId !== "resource-water";
    const capacity = massLimited
        ? cellFoodStore(input.scenario, input.sites, order.toTileId, {
              ...target.food,
              [order.goodId]: target.food[order.goodId] ?? 0,
          })
        : undefined;
    const free = !capacity
        ? order.work.totalOutput
        : Math.max(
              0,
              capacity.capacityKg - storedFoodMassKg(target.food, capacity),
          ) / resourceMassKg(order.goodId);
    const quantity = Math.min(
        remainingHaulQuantity(order),
        resourceQuantity(source, order.goodId),
        free,
    );
    const step = physicalEntity(order.goodId).quantityStep;
    return step === undefined
        ? quantity
        : Math.floor(quantity / step + WORK_TOLERANCE) * step;
}
export function advanceHauling(input: HaulingWeekInput): HaulingWeekResult {
    let inventories = input.inventories;
    let budget = input.budget;
    let limit = input.labourLimit;
    let movedKg = 0;
    const orders = input.hauling.orders.map((order) => {
        if (order.cancelled) return order;
        const quantity = availableHaulQuantity({
            order,
            inventories,
            scenario: input.scenario,
            sites: input.sites,
        });
        const rate = input.workRate ?? 1;
        if (!Number.isFinite(rate) || rate <= 0)
            throw new Error("Invalid hauling work rate.");
        const actualWork = {
            ...order.work,
            requiredPersonDays: order.work.requiredPersonDays / rate,
            completedPersonDays: order.work.completedPersonDays / rate,
            minimumProgressPersonDays:
                (order.work.minimumProgressPersonDays ?? 0) / rate,
        };
        const result = performWork({
            process: actualWork,
            budget,
            labourLimit: limit,
            availableInput: quantity,
            outputCapacity: quantity,
        });
        budget = result.budget;
        limit = Math.max(0, limit - result.usedPersonDays);
        if (result.producedOutput > 0) {
            inventories = transferResource(
                inventories,
                order.fromTileId,
                order.toTileId,
                order.goodId,
                result.producedOutput,
            );
            movedKg += result.producedOutput * resourceMassKg(order.goodId);
        }
        return {
            ...order,
            work: {
                ...result.process,
                requiredPersonDays: order.work.requiredPersonDays,
                completedPersonDays: result.process.completedPersonDays * rate,
                minimumProgressPersonDays: order.work.minimumProgressPersonDays,
            },
        };
    });
    return {
        hauling: { ...input.hauling, orders },
        inventories,
        budget,
        movedKg,
    };
}
