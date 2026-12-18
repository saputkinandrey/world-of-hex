import type { PopulationGroup, RationTarget } from "@wohex/domain-data/economy";
import type { Resident } from "./scenario-types";
function residentProfile(
    resident: Resident,
    groups: readonly PopulationGroup[],
): PopulationGroup {
    const profile = groups.find((group) => group.id === resident.ageBandId);
    if (!profile)
        throw new Error(
            `Missing nutrition profile for resident ${resident.id}: ${resident.ageBandId}`,
        );
    const factor = profile.ageBand.consumptionMultiplier;
    if (!Number.isFinite(factor) || factor < 0)
        throw new Error(
            `Invalid consumption multiplier for resident ${resident.id}: ${factor}`,
        );
    return profile;
}
export function residentConsumptionMultiplier(
    resident: Resident,
    groups: readonly PopulationGroup[],
): number {
    return residentProfile(resident, groups).ageBand.consumptionMultiplier;
}
export function residentNutritionNeeds(
    resident: Resident,
    groups: readonly PopulationGroup[],
): RationTarget {
    const profile = residentProfile(resident, groups),
        factor = profile.ageBand.consumptionMultiplier;
    return {
        protein: profile.consumer.targetProtein * factor,
        energy: profile.consumer.targetEnergy * factor,
        water: profile.consumer.targetWater * factor,
        weightLbs: profile.consumer.targetWeightLbs * factor,
        taste: factor > 0 ? profile.consumer.targetTaste : 0,
    };
}
