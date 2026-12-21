import { assertResourceQuantity } from "./resource-portions";
import { physicalEntity } from "./physical-entities";
import { pendingMaterialId } from "./materials";
import {
    createProcess,
    advanceProcess,
    type FlowEntry,
    type ProcessWorkInput,
    type ProcessWorkResult,
} from "@wohex/domain-data/economy";
import { WORK_TOLERANCE } from "@wohex/domain-data/economy";
import {
    cellInventory,
    changeResource,
    resourceQuantity,
    setCellInventory,
    type CellInventories,
} from "./cell-inventory";
import type { ResourceMovement } from "./inventory-observation";
export type { ResourceMovement } from "./inventory-observation";
export type FlowObserver = (movement: ResourceMovement) => void;
export function applyFlow(
    inventories: CellInventories,
    tileId: string,
    flow: FlowEntry,
    sign: number,
    onFlow?: FlowObserver,
    outputOwnerId?: string,
): CellInventories {
    const next = applyResourceFlow(
        inventories,
        tileId,
        flow,
        sign,
        outputOwnerId,
    );
    if (onFlow && flow.entity.locationScope === "cell") {
        const quantityAt = (stocks: CellInventories): number => {
            const cell = cellInventory(stocks, tileId);
            return flow.entity.kind === "good"
                ? resourceQuantity(cell, flow.entity.id)
                : (cell.naturalResources[flow.entity.id] ?? 0);
        };
        const delta = quantityAt(next) - quantityAt(inventories);
        if (delta !== 0)
            onFlow({
                tileId,
                resourceId: flow.entity.id,
                direction: delta < 0 ? "input" : "output",
                quantity: Math.abs(delta),
            });
    }
    return next;
}
function applyResourceFlow(
    inventories: CellInventories,
    tileId: string,
    flow: FlowEntry,
    sign: number,
    outputOwnerId?: string,
): CellInventories {
    if (flow.entity.locationScope === "project" || flow.quantity === 0)
        return inventories;
    const entity = physicalEntity(flow.entity.id);
    if (
        entity.kind !== flow.entity.kind ||
        entity.unitMassKg !== flow.entity.unitMassKg ||
        entity.quantityStep !== flow.entity.quantityStep
    )
        throw new Error(
            "Flow entity contradicts the physical registry: " + flow.entity.id,
        );
    const step = entity.quantityStep;
    if (sign < 0) assertResourceQuantity(entity.id, flow.quantity);
    if (step !== undefined && sign > 0) {
        const bufferId = pendingMaterialId(entity.id, outputOwnerId);
        const cell = cellInventory(inventories, tileId);
        const total = (cell.naturalResources[bufferId] ?? 0) + flow.quantity;
        const finished = Math.floor(total / step + WORK_TOLERANCE) * step;
        const remainder = Math.max(0, total - finished);
        const pending = remainder < WORK_TOLERANCE ? 0 : remainder;
        const buffered =
            (cell.naturalResources[bufferId] ?? 0) === pending
                ? inventories
                : setCellInventory(inventories, tileId, {
                      ...cell,
                      naturalResources: {
                          ...cell.naturalResources,
                          [bufferId]: pending,
                      },
                  });
        if (finished === 0) return buffered;
        inventories = buffered;
        flow = { ...flow, quantity: finished };
    }
    if (flow.entity.kind === "good")
        return changeResource(
            inventories,
            tileId,
            flow.entity.id,
            sign * flow.quantity,
        );
    const cell = cellInventory(inventories, tileId);
    const quantity =
        (cell.naturalResources[flow.entity.id] ?? 0) + sign * flow.quantity;
    if (quantity < -WORK_TOLERANCE)
        throw new Error(
            "Insufficient stationary resource: " +
                tileId +
                "/" +
                flow.entity.id,
        );
    return setCellInventory(inventories, tileId, {
        ...cell,
        naturalResources: {
            ...cell.naturalResources,
            [flow.entity.id]: Math.max(0, quantity),
        },
    });
}

export interface CellProcessInput extends Omit<ProcessWorkInput, "available"> {
    outputOwnerId?: string;
    inventories: CellInventories;
    tileId: string;
    inputLocations?: ReadonlyMap<string, string>;
    onFlow?: FlowObserver;
}
export interface CellProcessResult extends ProcessWorkResult {
    inventories: CellInventories;
}
export function advanceCellProcess(input: CellProcessInput): CellProcessResult {
    const available = cellProcessAvailability(input);
    const result = advanceProcess({ ...input, available });
    let inventories = input.inventories;
    for (const flow of result.inputs)
        inventories = applyFlow(
            inventories,
            input.inputLocations?.get(flow.entity.id) ?? input.tileId,
            flow,
            -1,
            input.onFlow,
        );
    for (const flow of result.outputs)
        inventories = applyFlow(
            inventories,
            input.tileId,
            flow,
            1,
            input.onFlow,
            input.outputOwnerId,
        );
    return { ...result, inventories };
}
export function cellProcessAvailability(
    input: CellProcessInput,
): ReadonlyMap<string, number> {
    return new Map(
        input.process.definition.inputs.map((flow) => {
            if (flow.entity.locationScope !== "cell")
                throw new Error(
                    "A cell process cannot access project resources: " +
                        flow.entity.id,
                );
            const cell = cellInventory(
                input.inventories,
                input.inputLocations?.get(flow.entity.id) ?? input.tileId,
            );
            return [
                flow.entity.id,
                flow.entity.kind === "good"
                    ? resourceQuantity(cell, flow.entity.id)
                    : (cell.naturalResources[flow.entity.id] ?? 0),
            ] as const;
        }),
    );
}

export interface CellTransformationInput {
    outputOwnerId?: string;
    onFlow?: FlowObserver;
    id: string;
    tileId: string;
    inventories: CellInventories;
    inputs: readonly FlowEntry[];
    outputs: readonly FlowEntry[];
}
export function transformCell(input: CellTransformationInput): CellInventories {
    const result = advanceCellProcess({
        ...input,
        process: createProcess({
            id: input.id,
            name: input.id,
            inputs: input.inputs,
            outputs: input.outputs,
            means: [],
            executionMode: "instant",
            requiredPersonDays: 0,
            referenceSkill: 0,
        }),
        budget: { availablePersonDays: 0, usedPersonDays: 0 },
        labourLimit: 0,
    });
    if (!result.complete)
        throw new Error(
            "Insufficient inputs for cell transformation: " +
                input.id +
                "/" +
                input.tileId,
        );
    return result.inventories;
}
