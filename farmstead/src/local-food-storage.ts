import type { FoodStore, Stock } from "@wohex/domain-data/economy";
import { getFoodStore } from "./agriculture";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";

export function cellFoodStore(
    scenario: FarmsteadScenario,
    sites: readonly SettlementSite[],
    tileId: string,
    food: Stock,
): FoodStore {
    const localSites = sites.filter((site) => site.tileId === tileId);
    const store = getFoodStore(scenario, food, localSites);
    // Ground piles remain unlimited until exposed-storage rules are modeled.
    const sheltered = localSites.some(
        (site) => !!site.capabilities.foodStorage,
    );
    const storage = localSites.find((site) => !!site.capabilities.foodStorage);
    return {
        ...store,
        capacityKg: sheltered ? store.capacityKg : Infinity,
        monthlyLossRate:
            storage?.capabilities.foodStorage?.monthlyLossRate ??
            store.monthlyLossRate,
    };
}
