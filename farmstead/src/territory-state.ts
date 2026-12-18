import {
    createFieldCampaign,
    type FieldCampaign,
    type FieldDefinition,
} from "@wohex/domain-data/economy";
import type {
    FarmsteadScenario,
    MapTile,
    SettlementSite,
    Terrain,
} from "./scenario-types";
export interface TerritoryState {
    tiles: MapTile[];
    fields: FieldDefinition[];
}
export interface LandChange {
    territory: TerritoryState;
    fields: FieldCampaign;
}
export function createTerritory(scenario: FarmsteadScenario): TerritoryState {
    return {
        tiles: scenario.tiles.map((tile) => ({ ...tile })),
        fields: scenario.fields.map((field) => ({ ...field })),
    };
}
export function scenarioWithTerritory(
    scenario: FarmsteadScenario,
    territory: TerritoryState,
): FarmsteadScenario {
    return { ...scenario, tiles: territory.tiles, fields: territory.fields };
}
export function registerCultivatedSites(
    territory: TerritoryState,
    campaign: FieldCampaign,
    sites: readonly SettlementSite[],
    scenario: FarmsteadScenario,
): LandChange {
    const fields = sites
        .filter(
            (site) => site.capabilities.cultivatedAreaHectares !== undefined,
        )
        .map((site) => ({
            id: site.id,
            tileId: site.tileId,
            areaHectares: site.capabilities.cultivatedAreaHectares!,
        }));
    for (const field of fields)
        if (territory.fields.some((entry) => entry.id === field.id))
            throw new Error("Duplicate cultivated site: " + field.id);
    const combined = [...territory.fields, ...fields];
    return {
        territory: {
            ...territory,
            fields: combined,
            tiles: territory.tiles.map((tile) => {
                const field = combined.find(
                    (field) => field.tileId === tile.id,
                );
                return field
                    ? { ...tile, terrain: "field", fieldId: field.id }
                    : tile;
            }),
        },
        fields: {
            ...campaign,
            plots: [
                ...campaign.plots,
                ...createFieldCampaign(fields, scenario.crop).plots,
            ],
        },
    };
}
export function returnFieldToMeadow(
    territory: TerritoryState,
    campaign: FieldCampaign,
    tileId: string,
    scenario: FarmsteadScenario,
    fieldId?: string,
): LandChange {
    if (!territory.tiles.some((tile) => tile.id === tileId))
        throw new Error("Unknown field cell: " + tileId);
    const removed = new Set(
        territory.fields
            .filter(
                (field) =>
                    field.tileId === tileId &&
                    (!fieldId || field.id === fieldId),
            )
            .map((field) => field.id),
    );
    const fields = territory.fields.filter((field) => !removed.has(field.id));
    const plots = campaign.plots.filter((plot) => !removed.has(plot.fieldId));
    return {
        territory: {
            ...territory,
            fields,
            tiles: territory.tiles.map((tile) => {
                if (tile.id !== tileId) return tile;
                const remaining = fields.find(
                    (field) => field.tileId === tileId,
                );
                if (remaining) return { ...tile, fieldId: remaining.id };
                const { fieldId, ...ground } = tile;
                return { ...ground, terrain: "meadow" };
            }),
        },
        fields: plots.length
            ? { ...campaign, plots }
            : createFieldCampaign([], scenario.crop),
    };
}
export function clearForestTile(
    territory: TerritoryState,
    tileId: string,
): TerritoryState {
    return changeTerrain(territory, tileId, "forest", "meadow");
}
export function changeTerrain(
    territory: TerritoryState,
    tileId: string,
    from: Terrain,
    to: Terrain,
): TerritoryState {
    const tile = territory.tiles.find((entry) => entry.id === tileId);
    if (!tile || tile.terrain !== from)
        throw new Error("Unexpected terrain for resource depletion: " + tileId);
    return {
        ...territory,
        tiles: territory.tiles.map((entry) =>
            entry.id === tileId ? { ...entry, terrain: to } : entry,
        ),
    };
}
