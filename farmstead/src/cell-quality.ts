import type { CellQuality, MapTile, RiverFlow } from "./scenario-types";
export function initialCellQuality(): CellQuality {
    return {
        forest: { constructionSuitableShare: 0.5, timberRecoveryShare: 0.5 },
        soil: { red: 100, green: 100, blue: 100 },
    };
}
export function initialRiverFlow(): RiverFlow {
    return { inflowKgPerWeek: 100_000, outflowKgPerWeek: 100_000 };
}
export function validateCellQuality(tile: MapTile): void {
    if (!tile.quality) throw new Error("Missing cell quality: " + tile.id);
    for (const [name, value] of Object.entries(tile.quality.forest))
        if (!Number.isFinite(value) || value < 0 || value > 1)
            throw new Error("Invalid forest quality: " + tile.id + "/" + name);
    for (const [name, value] of Object.entries(tile.quality.soil))
        if (!Number.isFinite(value) || value < 0 || value > 100)
            throw new Error("Invalid soil fertility: " + tile.id + "/" + name);
}
