import { GRAIN_QUANTUM_CHOINIKES } from "./trade-standards";
import type { Resident } from "./scenario-types";
import { residentNutritionNeeds } from "./resident-profile";
import { tradeUnit } from "./trade-units";
import {
    DAYS_PER_WEEK,
    WORK_TOLERANCE,
    type PopulationGroup,
    type RationAllocation,
    type Stock,
    type RationTarget,
} from "@wohex/domain-data/economy";
import { getFood, getGoodMassKg } from "./catalog";

// User-approved historical ceiling, independent of nutrient demand.
export const MAX_DAILY_GRAIN_CHOINIKES = 1;

export function dailyGrainLimitUnits(grainId: string): number {
    return (
        (MAX_DAILY_GRAIN_CHOINIKES * tradeUnit("choinix").kilograms) /
        getGoodMassKg(grainId)
    );
}

interface GrainRationInput {
    required: RationTarget;
    grainId: string;
    ration: readonly RationAllocation[];
    stock: Stock;
}

// Protein and energy determine grain demand; food mass is only an upper limit.
// Water and variety remain
// separate requirements; grain must never conceal their deficits.
const GRAIN_NUTRIENTS = [
    ["protein", "proteinRating"],
    ["energy", "energyRating"],
] as const;

export function calculateGrainRation(
    input: GrainRationInput,
): RationAllocation[] {
    const required = input.required;
    const grain = getFood(input.grainId).profile;
    if (!input.ration.some((line) => line.goodId === input.grainId))
        throw new Error("Automatic grain ration requires a grain menu row.");
    let dailyGrainUnits = 0;
    for (const [need, rating] of GRAIN_NUTRIENTS) {
        const supplied = input.ration.reduce((sum, line) => {
            if (line.goodId === input.grainId) return sum;
            const available = Math.min(
                input.stock[line.goodId] ?? 0,
                line.dailyQuantity,
            );
            return sum + available * getFood(line.goodId).profile[rating];
        }, 0);
        const deficit = Math.max(0, required[need] - supplied);
        if (deficit > 0 && grain[rating] <= 0)
            throw new Error(`Grain cannot cover the ${need} requirement.`);
        if (deficit > 0)
            dailyGrainUnits = Math.max(
                dailyGrainUnits,
                deficit / grain[rating],
            );
    }
    // User-approved nearest quarter-choinix per resident per day.
    const choinixKg = tradeUnit("choinix").kilograms;
    const grainUnitKg = getGoodMassKg(input.grainId);
    const otherFoodWeightLbs = input.ration.reduce((sum, line) => {
        if (line.goodId === input.grainId) return sum;
        const available = Math.min(
            input.stock[line.goodId] ?? 0,
            line.dailyQuantity,
        );
        return sum + available * getFood(line.goodId).profile.weightPerUnitLbs;
    }, 0);
    const massCapacityUnits =
        Math.max(0, required.weightLbs - otherFoodWeightLbs) /
        grain.weightPerUnitLbs;
    const wholeChoinikes = Math.min(
        MAX_DAILY_GRAIN_CHOINIKES,
        Math.round(
            (dailyGrainUnits * grainUnitKg) /
                choinixKg /
                GRAIN_QUANTUM_CHOINIKES,
        ) * GRAIN_QUANTUM_CHOINIKES,
        Math.floor(
            (massCapacityUnits * grainUnitKg) /
                choinixKg /
                GRAIN_QUANTUM_CHOINIKES +
                WORK_TOLERANCE,
        ) * GRAIN_QUANTUM_CHOINIKES,
    );
    const wholePortion = (wholeChoinikes * choinixKg) / grainUnitKg;
    return input.ration.map((line) =>
        line.goodId === input.grainId
            ? { ...line, dailyQuantity: wholePortion }
            : { ...line },
    );
}

export function weeklyGrainRequirementKg(
    population: readonly PopulationGroup[],
    grainId: string,
    residents: readonly Resident[],
): number {
    return residents.reduce((sum, resident) => {
        const ration = calculateGrainRation({
            required: residentNutritionNeeds(resident, population),
            grainId,
            ration: [{ goodId: grainId, dailyQuantity: 0 }],
            stock: {},
        });
        return (
            sum +
            ration[0].dailyQuantity * DAYS_PER_WEEK * getGoodMassKg(grainId)
        );
    }, 0);
}
