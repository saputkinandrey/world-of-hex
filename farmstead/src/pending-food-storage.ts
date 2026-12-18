import { applyFoodStorageLoss } from "@wohex/domain-data/economy";
import type { CellInventories } from "./cell-inventory";
import { setCellInventory } from "./cell-inventory";
import { physicalEntity } from "./physical-entities";
import { pendingOutputReference } from "./materials";
import { getFood } from "./catalog";
import { cellFoodStore } from "./local-food-storage";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";

export function spoilPendingFood(
    inventories: CellInventories,
    scenario: FarmsteadScenario,
    sites: readonly SettlementSite[],
    days: number,
): CellInventories {
    let next = inventories;
    for (const [tileId, cell] of Object.entries(inventories)) {
        const definitions = new Map(
            Object.keys(cell.naturalResources)
                .filter((id) => pendingOutputReference(id) !== undefined)
                .map(physicalEntity)
                .filter((entity) => {
                    if (!entity.foodGoodId) return false;
                    const food = getFood(entity.foodGoodId).profile;
                    return food.edible && food.weightPerUnitLbs > 0;
                })
                .map((entity) => [entity.id, entity]),
        );
        const entries = Object.entries(cell.naturalResources).filter(
            ([id, quantity]) => definitions.has(id) && quantity! > 0,
        );
        if (!entries.length) continue;
        const stock = Object.fromEntries(entries) as Readonly<
            Record<string, number>
        >;
        const store = cellFoodStore(scenario, sites, tileId, {});
        const result = applyFoodStorageLoss(
            stock,
            {
                ...store,
                massKgPerUnit: Object.fromEntries(
                    entries.map(([id]) => [
                        id,
                        definitions.get(id)!.unitMassKg!,
                    ]),
                ),
                quantitySteps: {},
                entities: Object.fromEntries(
                    entries.map(([id]) => [id, definitions.get(id)!]),
                ),
            },
            days,
        );
        next = setCellInventory(next, tileId, {
            ...cell,
            naturalResources: { ...cell.naturalResources, ...result.stock },
        });
    }
    return next;
}
