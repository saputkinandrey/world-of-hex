import {
    WORK_TOLERANCE,
    type RationAllocation,
    type Stock,
} from "@wohex/domain-data/economy";
import { getFood } from "./catalog";
import { physicalEntity } from "./physical-entities";
import { assertResourceQuantity } from "./resource-portions";

interface RationCapacityInput {
    ration: readonly RationAllocation[];
    available: Stock;
    maximumWeightLbs: number;
}
interface FoodPortion {
    goodId: string;
    weightLbsPerUnit: number;
    requested: number;
    available: number;
    step?: number;
}
function fitPortions(
    portions: readonly FoodPortion[],
    quantities: readonly number[],
    capacity: number,
): number[] {
    const weight = portions.reduce(
        (sum, portion, index) =>
            sum + quantities[index] * portion.weightLbsPerUnit,
        0,
    );
    const share = weight > 0 ? Math.min(1, capacity / weight) : 1;
    return portions.map((portion, index) => {
        const amount =
            quantities[index] * (portion.weightLbsPerUnit > 0 ? share : 1);
        return portion.step === undefined
            ? amount
            : Math.floor(amount / portion.step + WORK_TOLERANCE) * portion.step;
    });
}
// Preserve available food proportions first; only the remaining mass allowance
// can become a request for missing food. Zero-food-mass items keep their request.
// This bounds the entire personal menu, independently of its manual/auto origin.
export function limitRationMass({
    ration,
    available,
    maximumWeightLbs,
}: RationCapacityInput): RationAllocation[] {
    if (!Number.isFinite(maximumWeightLbs) || maximumWeightLbs < 0)
        throw new Error(
            "Personal food mass limit must be finite and non-negative.",
        );
    const portions = ration.map((line) => {
        assertResourceQuantity(line.goodId, line.dailyQuantity);
        assertResourceQuantity(line.goodId, available[line.goodId] ?? 0);
        return {
            goodId: line.goodId,
            requested: line.dailyQuantity,
            available: Math.min(
                line.dailyQuantity,
                available[line.goodId] ?? 0,
            ),
            weightLbsPerUnit: getFood(line.goodId).profile.weightPerUnitLbs,
            step: physicalEntity(line.goodId).quantityStep,
        };
    });
    const present = fitPortions(
        portions,
        portions.map((portion) => portion.available),
        maximumWeightLbs,
    );
    const used = portions.reduce(
        (sum, portion, index) =>
            sum + present[index] * portion.weightLbsPerUnit,
        0,
    );
    const missing = fitPortions(
        portions,
        portions.map((portion) => portion.requested - portion.available),
        Math.max(0, maximumWeightLbs - used),
    );
    return portions.map((portion, index) => ({
        goodId: portion.goodId,
        dailyQuantity: present[index] + missing[index],
    }));
}
