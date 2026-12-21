import {
    calculateGrainCapacityTonnes,
    type GrainStorageBuildingDefinition,
} from "@wohex/domain-data/economy";
import type { SiteFoodStorage } from "./scenario-types";

// Translate a construction-area recipe into the placed object's storage capability.
export function areaFoodStorage(
    definition: GrainStorageBuildingDefinition,
    areaSquareMeters: number,
): SiteFoodStorage {
    return {
        capacityKg:
            calculateGrainCapacityTonnes(
                definition.grainStorage,
                areaSquareMeters,
            ) * 1000,
        monthlyLossRate: definition.grainStorage.monthlyLossRate,
    };
}

export function validateFoodStorage(
    storage: SiteFoodStorage,
    objectId: string,
): void {
    if (
        !Number.isFinite(storage.capacityKg) ||
        storage.capacityKg < 0 ||
        !Number.isFinite(storage.monthlyLossRate) ||
        storage.monthlyLossRate < 0 ||
        storage.monthlyLossRate > 1
    )
        throw new Error("Invalid food storage capability: " + objectId);
}
