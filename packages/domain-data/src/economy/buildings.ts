export interface GrainStorageRules {
    nonStorageAreaSquareMeters: number;
    tonnesPerSquareMeter: number;
    monthlyLossRate: number;
}

export interface GrainStorageBuildingDefinition {
    id: string;
    name: string;
    grainStorage: GrainStorageRules;
}

// Scenario rule approved for the first Farmstead slice, not a historical norm.
export const granaryDefinition: GrainStorageBuildingDefinition = {
    id: "building-granary",
    name: "Зерновой амбар",
    grainStorage: {
        nonStorageAreaSquareMeters: 2,
        tonnesPerSquareMeter: 1,
        monthlyLossRate: 0.01,
    },
};

export function calculateGrainCapacityTonnes(
    rules: GrainStorageRules,
    areaSquareMeters: number,
): number {
    if (!Number.isFinite(areaSquareMeters) || areaSquareMeters < 0) {
        throw new Error(
            `Building area must be finite and non-negative: ${areaSquareMeters}`,
        );
    }
    return (
        Math.max(0, areaSquareMeters - rules.nonStorageAreaSquareMeters) *
        rules.tonnesPerSquareMeter
    );
}
