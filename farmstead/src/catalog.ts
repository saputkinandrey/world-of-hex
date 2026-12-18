import {
    defaultEconomyConfig,
    KILOGRAMS_PER_POUND,
    type FoodDefinition,
} from "@wohex/domain-data/economy";

const goods = new Map(
    defaultEconomyConfig.goods.map((good) => [good.id, good]),
);
const profiles = new Map(
    defaultEconomyConfig.goodProfiles.map((profile) => [
        profile.goodType,
        profile,
    ]),
);

export function getFood(goodId: string): FoodDefinition {
    const good = goods.get(goodId);
    if (!good) throw new Error(`Unknown good: ${goodId}`);
    const profile = profiles.get(good.goodType);
    if (!profile)
        throw new Error(
            `No nutrition profile for ${goodId} (${good.goodType})`,
        );
    return { good, profile };
}

export function getGoodMassKg(goodId: string): number {
    const mass = getFood(goodId).profile.weightPerUnitLbs * KILOGRAMS_PER_POUND;
    if (mass <= 0) throw new Error(`Good has no physical unit mass: ${goodId}`);
    return mass;
}
