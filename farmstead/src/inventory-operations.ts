import {
    createProcess,
    advanceProcess,
    KILOGRAMS_PER_POUND,
    WORK_TOLERANCE,
    type ProcessInstance,
    type LabourBudget,
} from "@wohex/domain-data/economy";
import {
    addStockContainer,
    relocateLot,
    moveStockContainer,
    nestStockContainer,
    containerLoad,
} from "./container-inventory";
import {
    cellInventory,
    resourceMassKg,
    resourceQuantity,
    changeResource,
    type CellInventories,
} from "./cell-inventory";
import { materializeStock } from "./stock-lots";
import { sackDefinition, sackEconomics } from "./packing-profiles";
import { CLOTH_ID, SACK_ID } from "./materials";
import { physicalEntity } from "./physical-entities";
import { inheritResourceIndex } from "./resource-index";
import { haulingRules, haulingDistance } from "./hauling";
import type { FarmsteadScenario } from "./scenario-types";
import { defineJob, type WorkState, type WorkJob } from "./work-jobs";

export type InventoryOperationRequest =
    | {
          action: "pack" | "unpack";
          tileId: string;
          lotId: string;
          containerId: string;
          quantity: number;
      }
    | { action: "move"; tileId: string; toTileId: string; containerId: string }
    | {
          action: "nest";
          tileId: string;
          containerId: string;
          parentId: string | null;
      }
    | { action: "sew"; tileId: string };
export interface InventoryOperation {
    request: InventoryOperationRequest;
    process: ProcessInstance;
    personDaysPerKg?: number;
}
export interface InventoryOperationResult {
    inventories: CellInventories;
    operation: InventoryOperation;
    budget: LabourBudget;
    complete: boolean;
}
export function inventoryOperationReferenceExists(
    inventories: CellInventories,
    operation: InventoryOperation,
): boolean {
    const request = operation.request;
    if (request.action === "sew") return true;
    const cell = cellInventory(inventories, request.tileId);
    if (
        !cell.containers?.some(
            (container) => container.id === request.containerId,
        )
    )
        return false;
    if (
        request.action === "nest" &&
        request.parentId !== null &&
        !cell.containers.some((container) => container.id === request.parentId)
    )
        return false;
    return request.action === "pack" || request.action === "unpack"
        ? !!cell.lots?.some((lot) => lot.id === request.lotId)
        : true;
}
function transition(
    inventories: CellInventories,
    operation: InventoryOperation,
): CellInventories {
    const request = operation.request;
    if (request.action === "sew") {
        const withdrawn = changeResource(
            inventories,
            request.tileId,
            CLOTH_ID,
            -sackDefinition.tareMassKg,
        );
        return addStockContainer(withdrawn, request.tileId, {
            id: `sack:${operation.process.definition.id}`,
            definition: sackDefinition,
            parentId: null,
            condition: "usable",
        });
    }
    if (request.action === "move")
        return moveStockContainer(
            inventories,
            request.tileId,
            request.toTileId,
            request.containerId,
        );
    if (request.action === "nest")
        return nestStockContainer(
            inventories,
            request.tileId,
            request.containerId,
            request.parentId,
        );
    const cell = materializeStock(
        cellInventory(inventories, request.tileId),
        request.tileId,
    );
    const lot = cell.lots.find((entry) => entry.id === request.lotId);
    if (
        !lot ||
        (request.action === "unpack"
            ? lot.containerId !== request.containerId
            : lot.containerId !== null)
    )
        throw new Error("Положение партии изменилось.");
    return relocateLot(
        inventories,
        request.tileId,
        request.lotId,
        Math.min(request.quantity, lot.quantity),
        request.action === "pack" ? request.containerId : null,
    );
}
export function inventoryOperationBlocker(
    inventories: CellInventories,
    operation: InventoryOperation,
): string | null {
    try {
        // Validation uses an isolated snapshot; it cannot record flows in the
        // live transaction. Its resulting physical state is discarded.
        const isolated = { ...inventories };
        inheritResourceIndex(inventories, isolated);
        transition(isolated, operation);
        return null;
    } catch (error) {
        if (!(error instanceof Error)) throw error;
        return error.message;
    }
}
export function orderInventoryOperation(
    work: WorkState,
    inventories: CellInventories,
    scenario: FarmsteadScenario,
    request: InventoryOperationRequest,
): WorkState {
    if (
        !scenario.tiles.some(
            (tile) => tile.id === request.tileId && tile.terrain !== "river",
        )
    )
        throw new Error("Inventory work requires a dry-land cell.");
    const id = `inventory-${work.nextId}`;
    let personDays: number;
    let personDaysPerKg: number | undefined;
    if (request.action === "sew") {
        // Closed prototype recipe: prepared cloth includes seam fibre; no
        // invented scrap, separate fibre production or free input supply.
        const materialCost =
            (sackDefinition.tareMassKg / KILOGRAMS_PER_POUND) *
            sackEconomics.clothDollarsPerPound;
        personDays =
            (sackEconomics.priceGurpsDollars - materialCost) /
            ((sackEconomics.tailorMonthlyDollars *
                sackEconomics.routineLabourFactor) /
                sackEconomics.workdaysPerMonth);
    } else if (request.action === "move" || request.action === "nest") {
        const distance =
            request.action === "move"
                ? haulingDistance(scenario, request.tileId, request.toTileId)
                : 0;
        const stock = materializeStock(
            cellInventory(inventories, request.tileId),
            request.tileId,
        );
        const massKg = containerLoad(stock, request.containerId).totalMassKg;
        personDaysPerKg =
            ((2 * distance) / haulingRules.metersPerHour +
                haulingRules.handlingMinutes / 60) /
            haulingRules.hoursPerDay /
            haulingRules.loadKg;
        personDays = massKg * personDaysPerKg;
    } else {
        const stock = materializeStock(
            cellInventory(inventories, request.tileId),
            request.tileId,
        );
        const lot = stock.lots.find((entry) => entry.id === request.lotId);
        if (!lot) throw new Error("Lot not found: " + request.lotId);
        if (request.quantity > lot.quantity + WORK_TOLERANCE)
            throw new Error("Выбранная порция превышает существующую партию.");
        personDaysPerKg =
            haulingRules.handlingMinutes /
            60 /
            haulingRules.hoursPerDay /
            haulingRules.loadKg;
        personDays =
            request.quantity * resourceMassKg(lot.goodId) * personDaysPerKg;
    }
    if (!Number.isFinite(personDays) || personDays <= 0)
        throw new Error("Выберите положительную порцию для работы.");
    const operation: InventoryOperation = {
        request,
        personDaysPerKg,
        process: createProcess({
            id,
            name: request.action,
            inputs:
                request.action === "sew"
                    ? [
                          {
                              entity: physicalEntity(CLOTH_ID),
                              quantity: sackDefinition.tareMassKg,
                          },
                      ]
                    : [],
            outputs:
                request.action === "sew"
                    ? [{ entity: physicalEntity(SACK_ID), quantity: 1 }]
                    : [],
            means: [],
            requiredPersonDays: personDays,
            referenceSkill: 12,
            executionMode: "active",
            massBalance: { mode: "closed" },
        }),
    };
    const blockedReason = inventoryOperationBlocker(inventories, operation);
    if (blockedReason && request.action !== "sew")
        throw new Error(blockedReason);
    const job: WorkJob = {
        ...defineJob({
            id,
            kind: "inventory",
            entityId: request.tileId,
            name: {
                pack: "Упаковка",
                unpack: "Извлечение",
                move: "Перенос тары",
                nest: "Размещение тары",
                sew: "Пошив мешка",
            }[request.action],
            parentId: null,
            dependencies: [],
            dependencyMode: "all",
            requestedOutput: 1,
            status: blockedReason ? "blocked" : "ready",
            blockedReason,
        }),
        inventoryOperation: operation,
    };
    return { ...work, nextId: work.nextId + 1, jobs: [...work.jobs, job] };
}
export function advanceInventoryOperation(
    inventories: CellInventories,
    operation: InventoryOperation,
    budget: LabourBudget,
    labourLimit: number,
): InventoryOperationResult {
    if (
        operation.process.work.completedPersonDays >=
        operation.process.work.requiredPersonDays
    )
        return { inventories, operation, budget, complete: true };
    const blocker = inventoryOperationBlocker(inventories, operation);
    if (blocker) return { inventories, operation, budget, complete: false };
    if (
        operation.personDaysPerKg !== undefined &&
        operation.request.action !== "sew"
    ) {
        const request = operation.request;
        const cell = materializeStock(
            cellInventory(inventories, request.tileId),
            request.tileId,
        );
        const massKg =
            request.action === "move" || request.action === "nest"
                ? containerLoad(cell, request.containerId).totalMassKg
                : Math.min(
                      request.quantity,
                      cell.lots.find((lot) => lot.id === request.lotId)!
                          .quantity,
                  ) *
                  resourceMassKg(
                      cell.lots.find((lot) => lot.id === request.lotId)!.goodId,
                  );
        const requiredPersonDays = Math.max(
            operation.process.work.completedPersonDays,
            massKg * operation.personDaysPerKg,
        );
        operation = {
            ...operation,
            process: {
                ...operation.process,
                definition: {
                    ...operation.process.definition,
                    requiredPersonDays,
                },
                work: { ...operation.process.work, requiredPersonDays },
            },
        };
    }
    const result = advanceProcess({
        process: operation.process,
        budget,
        labourLimit,
        available: new Map(
            operation.process.definition.inputs.map((flow) => [
                flow.entity.id,
                resourceQuantity(
                    cellInventory(inventories, operation.request.tileId),
                    flow.entity.id,
                ),
            ]),
        ),
    });
    return {
        inventories: result.complete
            ? transition(inventories, operation)
            : inventories,
        operation: { ...operation, process: result.process },
        budget: result.budget,
        complete: result.complete,
    };
}
export function cancelInventoryOperation(
    work: WorkState,
    id: string,
): WorkState {
    const job = work.jobs.find(
        (entry) => entry.id === id && entry.kind === "inventory",
    );
    if (!job) throw new Error("Inventory job not found: " + id);
    if (job.status === "completed" || job.status === "cancelled") return work;
    return {
        ...work,
        jobs: work.jobs.map((entry) =>
            entry.id === id
                ? { ...entry, status: "cancelled", blockedReason: null }
                : entry,
        ),
    };
}
