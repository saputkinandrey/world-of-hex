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

export interface CellInventory {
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
    const next = { ...inventories, [tileId]: inventory };
    indexCellChange(inventories, next, tileId);
    observeCellChange(inventories, next, tileId);
    return next;
}
export function totalFood(inventories: CellInventories): Stock {
    const total: Record<string, number> = {};
    for (const cell of Object.values(inventories))
        for (const [id, quantity] of Object.entries(cell.food))
            total[id] = (total[id] ?? 0) + quantity;
    return total;
}
export function totalMaterials(inventories: CellInventories): MaterialStock {
    return Object.fromEntries(
        constructionGoods.map((good) => [
            good.id,
            Object.values(inventories).reduce(
                (sum, cell) => sum + (cell.materials[good.id] ?? 0),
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
    const quantity = resourceQuantity(cell, goodId) + delta;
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
    const sourceProgress =
        cellInventory(inventories, fromTileId).storageLossProgress?.[goodId] ??
        0;
    const withdrawn = changeResource(
        inventories,
        fromTileId,
        goodId,
        -quantity,
    );
    const carried =
        sourceProgress -
        (cellInventory(withdrawn, fromTileId).storageLossProgress?.[goodId] ??
            0);
    const delivered = changeResource(withdrawn, toTileId, goodId, quantity);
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
