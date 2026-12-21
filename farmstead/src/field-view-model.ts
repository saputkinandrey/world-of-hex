import { summarizeWorkProgress, type WorkProgress } from "./work-progress";
import type {
    FieldDefinition,
    FieldPlotState,
} from "@wohex/domain-data/economy";
import type { MapTile, SettlementSite } from "./scenario-types";
import type { ResourceIndex } from "./resource-index";
import { SOIL_NUTRIENT_IDS } from "./resource-ids";

export interface FieldRow {
    harvesting: WorkProgress;
    site: SettlementSite;
    tile: MapTile;
    plot: FieldPlotState;
    nutrients: Readonly<Record<string, number>>;
}
interface FieldRowsInput {
    definitions: readonly FieldDefinition[];
    plots: readonly FieldPlotState[];
    sites: readonly SettlementSite[];
    tiles: readonly MapTile[];
    natural: ResourceIndex["natural"];
}
// Join identities once per data change. Rendering a measured copy never searches
// settlement collections or calculates field availability again.
export function fieldRows(input: FieldRowsInput): FieldRow[] {
    const plots = new Map(input.plots.map((plot) => [plot.fieldId, plot]));
    const sites = new Map(input.sites.map((site) => [site.id, site]));
    const tiles = new Map(input.tiles.map((tile) => [tile.id, tile]));
    return input.definitions.map((definition) => {
        const plot = plots.get(definition.id);
        const site = sites.get(definition.id);
        const tile = tiles.get(definition.tileId);
        if (!plot || !site || !tile)
            throw new Error(
                "Missing field state, object or location: " + definition.id,
            );
        return {
            harvesting: summarizeWorkProgress(
                plot.cohorts.map((cohort) => cohort.harvesting),
            ),
            site,
            tile,
            plot,
            nutrients: Object.fromEntries(
                SOIL_NUTRIENT_IDS.map((id) => [
                    id,
                    input.natural.get(id)?.get(tile.id) ?? 0,
                ]),
            ),
        };
    });
}
