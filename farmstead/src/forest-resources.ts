import {
    RIVER_WATER_ID,
    BUILDABLE_SPACE_ID,
    SOIL_RED_ID,
    SOIL_GREEN_ID,
    SOIL_BLUE_ID,
} from "./resource-ids";
import { validateCellQuality } from "./cell-quality";
import type { MapTile } from "./scenario-types";

export const NATURAL_TIMBER_ID = "harvestableTimberCubicMeters";

export interface NaturalResourceStock {
    [resourceId: string]: number | undefined;
    harvestableTimberCubicMeters?: number;
}
interface ForestResourceProfile {
    standingCubicMetersPerHectare: number;
    timberKgPerCubicMeter: number;
}
// EFI reports 162 m3/ha for modern EU forests. Rounded prototype baseline;
// suitability, recovery and density are explicit assumptions, not LTC3 norms.
export const forestResourceProfile: Readonly<ForestResourceProfile> = {
    standingCubicMetersPerHectare: 160,
    timberKgPerCubicMeter: 500,
};
const SQUARE_METERS_PER_HECTARE = 10_000;

export function timberKgPerRawCubicMeter(tile: MapTile): number {
    validateCellQuality(tile);
    return (
        tile.quality.forest.timberRecoveryShare *
        forestResourceProfile.timberKgPerCubicMeter
    );
}
export const RIVER_WATER_KG_PER_SQUARE_METER = 100;
export interface NaturalSourceExchange {
    inflowPerWeek: number;
    nominalOutflowPerWeek: number;
}
interface NaturalSourcePreset {
    exchange?: (tile: MapTile) => NaturalSourceExchange;
    resourceId: string;
    terrains: readonly MapTile["terrain"][];
    quantity: (tile: MapTile, area: number) => number;
}
const dryTerrain = ["forest", "meadow", "field", "settlement"] as const;
export const naturalSourcePresets: readonly NaturalSourcePreset[] = [
    {
        resourceId: NATURAL_TIMBER_ID,
        terrains: ["forest"],
        quantity: (tile, area) =>
            (area *
                forestResourceProfile.standingCubicMetersPerHectare *
                tile.quality.forest.constructionSuitableShare) /
            SQUARE_METERS_PER_HECTARE,
    },
    {
        resourceId: RIVER_WATER_ID,
        exchange: (tile) => {
            const flow = tile.riverFlow;
            if (
                !flow ||
                !Number.isFinite(flow.inflowKgPerWeek) ||
                !Number.isFinite(flow.outflowKgPerWeek) ||
                flow.inflowKgPerWeek < 0 ||
                flow.outflowKgPerWeek < 0
            )
                throw new Error("Invalid river inflow/outflow: " + tile.id);
            return {
                inflowPerWeek: flow.inflowKgPerWeek,
                nominalOutflowPerWeek: flow.outflowKgPerWeek,
            };
        },
        terrains: ["river"],
        quantity: (_tile, area) => area * RIVER_WATER_KG_PER_SQUARE_METER,
    },
    {
        resourceId: BUILDABLE_SPACE_ID,
        terrains: dryTerrain,
        quantity: (_tile, area) => area,
    },
    {
        resourceId: SOIL_RED_ID,
        terrains: dryTerrain,
        quantity: (tile) => tile.quality.soil.red,
    },
    {
        resourceId: SOIL_GREEN_ID,
        terrains: dryTerrain,
        quantity: (tile) => tile.quality.soil.green,
    },
    {
        resourceId: SOIL_BLUE_ID,
        terrains: dryTerrain,
        quantity: (tile) => tile.quality.soil.blue,
    },
];
export function initialNaturalResources(
    tile: MapTile,
    tileSideMeters: number,
): NaturalResourceStock {
    if (!Number.isFinite(tileSideMeters) || tileSideMeters <= 0)
        throw new Error("Invalid terrain cell side.");
    validateCellQuality(tile);
    return Object.fromEntries(
        naturalSourcePresets
            .filter((source) => source.terrains.includes(tile.terrain))
            .map((source) => [
                source.resourceId,
                source.quantity(tile, tileSideMeters ** 2),
            ]),
    );
}

export function harvestableTimberCubicMeters(
    stock: NaturalResourceStock,
): number {
    const quantity = stock.harvestableTimberCubicMeters ?? 0;
    if (!Number.isFinite(quantity) || quantity < 0)
        throw new Error(
            "Forest timber volume must be finite and non-negative.",
        );
    return quantity;
}
