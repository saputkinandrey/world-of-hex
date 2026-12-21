import type { FlowEntry } from "@wohex/domain-data/economy";
import {
    naturalSourcePresets,
    type NaturalSourceExchange,
} from "./forest-resources";
import { productionRecipes, productionProcessForTile } from "./production";
import type { ResourceIndex } from "./resource-index";
import type { FarmsteadScenario, MapTile } from "./scenario-types";

export interface ResourceStockRow {
    kind: "stock";
    id: string;
    resourceId: string;
    tile: MapTile;
    quantity: number;
}
export interface ResourceRecovery {
    goodId: string;
    share: number;
}
export interface ResourceSourceRow extends Omit<ResourceStockRow, "kind"> {
    kind: "source";
    exchange?: NaturalSourceExchange;
    recoveries: readonly ResourceRecovery[];
}
export type ResourceRow = ResourceStockRow | ResourceSourceRow;

export function resourceStocks(
    tiles: ReadonlyMap<string, MapTile>,
    stored: ResourceIndex["stored"],
): ResourceStockRow[] {
    return [...stored].flatMap(([resourceId, locations]) =>
        [...locations].map(([tileId, quantity]) => {
            const tile = tiles.get(tileId);
            if (!tile)
                throw new Error("Stock references missing cell: " + tileId);
            return {
                kind: "stock",
                id: `${tileId}|${resourceId}`,
                resourceId,
                tile,
                quantity,
            };
        }),
    );
}
function flowMass(flow: FlowEntry): number {
    return flow.quantity * (flow.entity.unitMassKg ?? 0);
}
// Resource definitions own locations and exchange; recipes own conversion yields.
// This projection reads the incremental index and never plans or mutates work.
export function resourceSources(
    scenario: FarmsteadScenario,
    natural: ResourceIndex["natural"],
): ResourceSourceRow[] {
    const rows: ResourceSourceRow[] = [];
    for (const source of naturalSourcePresets) {
        const recipes = productionRecipes.filter((recipe) =>
            recipe.process.inputs.some(
                (flow) => flow.entity.id === source.resourceId,
            ),
        );
        if (!recipes.length) continue;
        const locations = natural.get(source.resourceId);
        for (const tile of scenario.tiles) {
            if (!source.terrains.includes(tile.terrain)) continue;
            const recoveries = recipes.flatMap((recipe) => {
                const process = productionProcessForTile(recipe, tile);
                const inputMass = process.inputs.reduce(
                    (sum, flow) => sum + flowMass(flow),
                    0,
                );
                const output = process.outputs.find(
                    (flow) => flow.entity.id === recipe.goodId,
                );
                return inputMass > 0 && output
                    ? [
                          {
                              goodId: recipe.goodId,
                              share: flowMass(output) / inputMass,
                          },
                      ]
                    : [];
            });
            // Keep a depleted source visible until its normal terrain lifecycle
            // removes it; replenishing sources remain inspectable at zero stock.
            rows.push({
                kind: "source",
                id: `${tile.id}|${source.resourceId}`,
                resourceId: source.resourceId,
                tile,
                quantity: locations?.get(tile.id) ?? 0,
                exchange: source.exchange?.(tile),
                recoveries,
            });
        }
    }
    return rows;
}
