import { assertResourceQuantity } from "./resource-portions";
import { observeCellChange } from "./inventory-observation";
import {
    WORK_TOLERANCE,
    storageProgressAfterWithdrawal,
    type FoodStorageProgress,
    type Stock,
} from "@wohex/domain-data/economy";
import {
    constructionGood,
    constructionGoods,
    type MaterialStock,
} from "./materials";
import { physicalEntity } from "./physical-entities";
import { indexCellChange } from "./resource-index";
import type { NaturalResourceStock } from "./forest-resources";
import {
    materializeStock,
    looseQuantities,
    withdrawLooseStock,
    projectPhysicalStock,
    type PhysicalStock,
} from "./stock-lots";

export interface CellInventory extends PhysicalStock {
    food: Stock;
    materials: MaterialStock;
    naturalResources: NaturalResourceStock;
    storageLossProgress?: FoodStorageProgress;
}
export type CellInventories = Readonly<Record<string, CellInventory>>;

export function cellInventory(
    inventories: CellInventories,
    tileId: string,
): CellInventory {
    return (
        inventories[tileId] ?? { food: {}, materials: {}, naturalResources: {} }
    );
}
export function setCellInventory(
    inventories: CellInventories,
    tileId: string,
    inventory: CellInventory,
): CellInventories {
    for (const quantity of [
        ...Object.values(inventory.food),
        ...Object.values(inventory.materials),
        ...Object.values(inventory.naturalResources),
    ])
        if (!Number.isFinite(quantity) || quantity! < 0)
            throw new Error("Invalid cell stock quantity.");
    for (const [id, quantity] of Object.entries(inventory.food))
        assertResourceQuantity(id, quantity);
    if (inventories[tileId] === inventory) return inventories;
    if (
        inventory.lots ||
        inventory.containers ||
        Object.values({ ...inventory.food, ...inventory.materials }).some(
            (quantity) => quantity! > 0,
        )
    )
        inventory = materializeStock(inventory, tileId);
    const next = { ...inventories, [tileId]: inventory };
    indexCellChange(inventories, next, tileId);
    observeCellChange(inventories, next, tileId);
    return next;
}
export function totalFood(inventories: CellInventories): Stock {
    const total: Record<string, number> = {};
    for (const cell of Object.values(inventories))
        for (const [id, quantity] of Object.entries(
            physicalCellQuantities(cell),
        )) {
            if (constructionGood(id)) continue;
            total[id] = (total[id] ?? 0) + quantity;
        }
    return total;
}
export function totalMaterials(inventories: CellInventories): MaterialStock {
    return Object.fromEntries(
        constructionGoods.map((good) => [
            good.id,
            Object.values(inventories).reduce(
                (sum, cell) =>
                    sum + (physicalCellQuantities(cell)[good.id] ?? 0),
                0,
            ),
        ]),
    );
}
export function resourceMassKg(goodId: string): number {
    const entity = physicalEntity(goodId);
    if (entity.kind !== "good" || entity.unitMassKg === null)
        throw new Error("Not a movable material: " + goodId);
    return entity.unitMassKg;
}
export function resourceName(goodId: string): string {
    return physicalEntity(goodId).name;
}
export function resourceQuantity(
    inventory: CellInventory,
    goodId: string,
): number {
    if (inventory.lots)
        return looseQuantities(inventory.lots, true)[goodId] ?? 0;
    return constructionGood(goodId)
        ? (inventory.materials[goodId as keyof MaterialStock] ?? 0)
        : (inventory.food[goodId] ?? 0);
}
export function changeResource(
    inventories: CellInventories,
    tileId: string,
    goodId: string,
    delta: number,
): CellInventories {
    const cell = cellInventory(inventories, tileId);
    resourceMassKg(goodId);
    const current = constructionGood(goodId)
        ? (cell.materials[goodId as keyof MaterialStock] ?? 0)
        : (cell.food[goodId] ?? 0);
    const quantity = current + delta;
    if (!Number.isFinite(quantity) || quantity < -WORK_TOLERANCE)
        throw new Error("Insufficient stock in cell: " + tileId);
    return setCellInventory(
        inventories,
        tileId,
        constructionGood(goodId)
            ? {
                  ...cell,
                  materials: {
                      ...cell.materials,
                      [goodId]: Math.max(0, quantity),
                  },
              }
            : {
                  ...cell,
                  food: { ...cell.food, [goodId]: Math.max(0, quantity) },
                  ...(cell.storageLossProgress && delta < 0
                      ? {
                            storageLossProgress: storageProgressAfterWithdrawal(
                                cell.storageLossProgress,
                                goodId,
                                resourceQuantity(cell, goodId),
                                Math.max(0, quantity),
                            ),
                        }
                      : {}),
              },
    );
}

export function transferResource(
    inventories: CellInventories,
    fromTileId: string,
    toTileId: string,
    goodId: string,
    quantity: number,
): CellInventories {
    assertResourceQuantity(goodId, quantity);
    if (fromTileId === toTileId || quantity === 0) return inventories;
    const sourceProgress =
        cellInventory(inventories, fromTileId).storageLossProgress?.[goodId] ??
        0;
    const source = materializeStock(
        cellInventory(inventories, fromTileId),
        fromTileId,
    );
    const targetStock = materializeStock(
        cellInventory(inventories, toTileId),
        toTileId,
    );
    const withdrawal = withdrawLooseStock(source, goodId, quantity, fromTileId);
    const afterSource = {
        ...source,
        ...withdrawal.stock,
        storageLossProgress: source.storageLossProgress
            ? storageProgressAfterWithdrawal(
                  source.storageLossProgress,
                  goodId,
                  resourceQuantity(source, goodId),
                  looseQuantities(withdrawal.stock.lots, true)[goodId] ?? 0,
              )
            : undefined,
    };
    const withdrawn = setCellInventory(inventories, fromTileId, afterSource);
    const carried =
        sourceProgress -
        (cellInventory(withdrawn, fromTileId).storageLossProgress?.[goodId] ??
            0);
    const delivered = setCellInventory(
        withdrawn,
        toTileId,
        projectPhysicalStock({
            ...targetStock,
            lots: [...targetStock.lots, ...withdrawal.portions],
        }),
    );
    if (carried <= 0) return delivered;
    const target = cellInventory(delivered, toTileId);
    return setCellInventory(delivered, toTileId, {
        ...target,
        storageLossProgress: {
            ...target.storageLossProgress,
            [goodId]: (target.storageLossProgress?.[goodId] ?? 0) + carried,
        },
    });
}

export function physicalCellQuantities(
    cell: CellInventory,
): Record<string, number> {
    if (!cell.lots) return { ...cell.food, ...cell.materials };
    const result: Record<string, number> = {};
    for (const lot of cell.lots)
        result[lot.goodId] = (result[lot.goodId] ?? 0) + lot.quantity;
    for (const container of cell.containers ?? [])
        result[container.definition.id] = (result[container.definition.id] ?? 0) + 1;
    return result;
}
export function availableCellFood(cell: CellInventory): Stock {
    if (!cell.lots) return cell.food;
    return Object.fromEntries(
        Object.entries(looseQuantities(cell.lots, true)).filter(
            ([id]) => !constructionGood(id),
        ),
    );
}
export function foodAfterAvailableWithdrawal(
    cell: CellInventory,
    remaining: Stock,
): Stock {
    const available = availableCellFood(cell);
    return Object.fromEntries(
        Object.entries(cell.food).map(([id, quantity]) => [
            id,
            Math.max(
                0,
                quantity! - (available[id] ?? 0) + (remaining[id] ?? 0),
            ),
        ]),
    );
}
