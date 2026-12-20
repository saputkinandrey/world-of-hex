import {
    applyFoodStorageLoss,
    type FoodStorageLoss,
} from "@wohex/domain-data/economy";
import {
    cellInventory,
    setCellInventory,
    type CellInventories,
} from "./cell-inventory";
import { constructionGood } from "./materials";
import { getFood } from "./catalog";
import {
    reservedLotQuantity,
    projectPhysicalStock,
    materializeStock,
} from "./stock-lots";
import { cellFoodStore } from "./local-food-storage";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";

export interface ContainedStorageResult {
    inventories: CellInventories;
    losses: FoodStorageLoss[];
}
// Reservations and packing restrict access; neither grants preservation. Reuse
// the cell's existing loss law, including its accumulated physical quantum.
export function spoilContainedFood(
    inventories: CellInventories,
    scenario: FarmsteadScenario,
    sites: readonly SettlementSite[],
    days: number,
): ContainedStorageResult {
    let next = inventories;
    const losses: FoodStorageLoss[] = [];
    for (const [tileId, cell] of Object.entries(inventories)) {
        if (
            !cell.lots?.some(
                (lot) =>
                    lot.containerId !== null || reservedLotQuantity(lot) > 0,
            )
        )
            continue;
        const lots = cell.lots.flatMap((lot) => {
            const protectedQuantity =
                lot.containerId !== null
                    ? lot.quantity
                    : reservedLotQuantity(lot);
            if (
                protectedQuantity === 0 ||
                constructionGood(lot.goodId) ||
                !getFood(lot.goodId).profile.edible
            )
                return [lot];
            const stock = { [lot.goodId]: protectedQuantity };
            const result = applyFoodStorageLoss(
                stock,
                cellFoodStore(scenario, sites, tileId, stock),
                days,
                { [lot.goodId]: lot.storageLossProgress ?? 0 },
            );
            const lost = protectedQuantity - (result.stock[lot.goodId] ?? 0);
            losses.push(...result.losses);
            const quantity = Math.max(0, lot.quantity - lost);
            if (quantity === 0) return [];
            const reservations = { ...lot.reservations };
            let excess =
                lot.containerId === null
                    ? lost
                    : Math.max(0, reservedLotQuantity(lot) - quantity);
            for (const [owner, amount] of Object.entries(reservations)) {
                const reduction = Math.min(excess, amount);
                excess -= reduction;
                if (amount === reduction) delete reservations[owner];
                else reservations[owner] = amount - reduction;
            }
            return [
                {
                    ...lot,
                    quantity,
                    reservations,
                    storageLossProgress: result.progress[lot.goodId] ?? 0,
                },
            ];
        });
        const current = materializeStock(cellInventory(next, tileId), tileId);
        next = setCellInventory(
            next,
            tileId,
            projectPhysicalStock({ ...current, lots }),
        );
    }
    return { inventories: next, losses };
}
