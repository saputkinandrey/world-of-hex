import {
    calculateRationNutrition,
    type RationTarget,
} from "../ration-nutrition";
import type {
    ConsumeRationsInput,
    ConsumptionResult,
    DailyConsumption,
} from "./types";

const NUTRIENT_KEYS = ["protein", "energy", "water", "weightLbs"] as const;
const emptyNutrition = (): RationTarget => ({
    protein: 0,
    energy: 0,
    water: 0,
    weightLbs: 0,
    taste: 0,
});

function deficit(required: RationTarget, supplied: RationTarget): RationTarget {
    return {
        protein: Math.max(0, required.protein - supplied.protein),
        energy: Math.max(0, required.energy - supplied.energy),
        water: Math.max(0, required.water - supplied.water),
        weightLbs: Math.max(0, required.weightLbs - supplied.weightLbs),
        taste: Math.max(0, required.taste - supplied.taste),
    };
}

export function consumeRations(input: ConsumeRationsInput): ConsumptionResult {
    if (!Number.isInteger(input.days) || input.days < 1)
        throw new Error(
            "Consumption period must be a positive number of days.",
        );
    const stock = { ...input.stock };
    for (const [id, quantity] of Object.entries(stock)) {
        if (!Number.isFinite(quantity) || quantity < 0)
            throw new Error(`Invalid stock for ${id}: ${quantity}`);
    }
    const foods = new Map(input.foods.map((food) => [food.good.id, food]));
    const seen = new Set<string>();
    const lines = input.ration.map((allocation) => {
        if (seen.has(allocation.goodId))
            throw new Error(`Duplicate ration good: ${allocation.goodId}`);
        seen.add(allocation.goodId);
        if (
            !Number.isFinite(allocation.dailyQuantity) ||
            allocation.dailyQuantity < 0
        )
            throw new Error(`Invalid ration for ${allocation.goodId}`);
        const food = foods.get(allocation.goodId);
        if (!food) throw new Error(`Unknown ration good: ${allocation.goodId}`);
        if (!food.profile.edible)
            throw new Error(`Good is not edible: ${allocation.goodId}`);
        return {
            goodId: allocation.goodId,
            requested:
                allocation.dailyQuantity *
                input.population.consumptionEquivalent *
                input.days,
            consumed: 0,
            missing: 0,
        };
    });
    const days: DailyConsumption[] = [];
    const supplied = emptyNutrition();
    const required = { ...input.population.dailyNeed };
    const totalDeficit = emptyNutrition();
    for (const key of NUTRIENT_KEYS) required[key] *= input.days;
    for (let day = 1; day <= input.days; day += 1) {
        const items = input.ration.map((allocation, index) => {
            const food = foods.get(allocation.goodId)!;
            const requested =
                allocation.dailyQuantity *
                input.population.consumptionEquivalent;
            const available = stock[allocation.goodId] ?? 0;
            const consumed = Math.min(available, requested);
            stock[allocation.goodId] = available - consumed;
            lines[index].consumed += consumed;
            return {
                id: allocation.goodId,
                quantity: consumed,
                proteinPerUnit: food.profile.proteinRating,
                energyPerUnit: food.profile.energyRating,
                waterPerUnit: food.profile.waterRating,
                weightLbsPerUnit: food.profile.weightPerUnitLbs,
                costPerUnit: food.good.price,
                edible: food.profile.edible,
                valuableProteins: food.profile.valuableProteins,
                isLimited: false,
            };
        });
        const nutrition = calculateRationNutrition({
            target: input.population.dailyNeed,
            items,
        });
        const dailySupplied: RationTarget = {
            protein: nutrition.protein,
            energy: nutrition.energy,
            water: nutrition.water,
            weightLbs: nutrition.weightLbs,
            taste: nutrition.taste,
        };
        const dailyDeficit = deficit(input.population.dailyNeed, dailySupplied);
        days.push({
            day,
            required: { ...input.population.dailyNeed },
            supplied: dailySupplied,
            deficit: dailyDeficit,
        });
        for (const key of NUTRIENT_KEYS) {
            supplied[key] += dailySupplied[key];
            // A surplus on Monday cannot erase hunger on Friday.
            totalDeficit[key] += dailyDeficit[key];
        }
        supplied.taste += dailySupplied.taste / input.days;
        totalDeficit.taste += dailyDeficit.taste / input.days;
    }
    for (const line of lines)
        line.missing = Math.max(0, line.requested - line.consumed);
    return { stock, lines, days, supplied, required, deficit: totalDeficit };
}
