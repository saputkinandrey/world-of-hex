import type { RationTarget } from "../ration-nutrition";
import type { PopulationGroup, PopulationSummary } from "./types";

export function summarizePopulation(
    groups: readonly PopulationGroup[],
): PopulationSummary {
    const dailyNeed: RationTarget = {
        protein: 0,
        energy: 0,
        water: 0,
        weightLbs: 0,
        taste: 0,
    };
    let residents = 0;
    let workforce = 0;
    let consumptionEquivalent = 0;
    for (const group of groups) {
        if (!Number.isInteger(group.count) || group.count < 0) {
            throw new Error(
                `Invalid population count for ${group.id}: ${group.count}`,
            );
        }
        const { consumptionMultiplier, workforceMultiplier } = group.ageBand;
        if (
            !Number.isFinite(consumptionMultiplier) ||
            consumptionMultiplier < 0 ||
            !Number.isFinite(workforceMultiplier)
        ) {
            throw new Error(`Invalid age coefficients for ${group.id}`);
        }
        const equivalents = group.count * consumptionMultiplier;
        residents += group.count;
        workforce += group.count * workforceMultiplier;
        consumptionEquivalent += equivalents;
        dailyNeed.protein += equivalents * group.consumer.targetProtein;
        dailyNeed.energy += equivalents * group.consumer.targetEnergy;
        dailyNeed.water += equivalents * group.consumer.targetWater;
        dailyNeed.weightLbs += equivalents * group.consumer.targetWeightLbs;
        dailyNeed.taste += equivalents * group.consumer.targetTaste;
    }
    // Taste is diversity of the shared daily menu, not an additive nutrient.
    dailyNeed.taste =
        consumptionEquivalent > 0 ? dailyNeed.taste / consumptionEquivalent : 0;
    return { residents, workforce, consumptionEquivalent, dailyNeed };
}
