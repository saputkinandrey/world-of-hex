import type { FlowObserver } from "./process-runtime";
import {
    createProcess,
    processInputCapacity,
    type ProcessDefinition,
    type LabourBudget,
} from "@wohex/domain-data/economy";
import { loggingProcess } from "./logging";
import { TIMBER_ID } from "./materials";
import { physicalEntity, RIVER_WATER_ID } from "./physical-entities";
import { NATURAL_TIMBER_ID } from "./forest-resources";
import type { FarmsteadScenario, MapTile, Terrain } from "./scenario-types";
import {
    cellInventory,
    resourceQuantity,
    type CellInventories,
} from "./cell-inventory";
import { advanceCellProcess, cellProcessAvailability } from "./process-runtime";
import { findHaulingDistance } from "./hauling";
import { MINIMUM_PROGRESS_PERSON_DAYS } from "./work-profile";
export interface ProductionRecipe {
    depletion?: ResourceDepletion;
    goodId: string;
    process: ProcessDefinition;
    processForTile?: (tile: MapTile) => ProcessDefinition;
    workSite: "source" | "bank";
}
export interface ResourceDepletion {
    message: string;
    resourceId: string;
    from: Terrain;
    to: Terrain;
}
// Content assumption: 400 kg per workday for filling containers at the bank;
// walking and carrying are separately charged by hauling, not included here.
export const WATER_KG_PER_PERSON_DAY = 400;
export const productionRecipes: readonly ProductionRecipe[] = [
    {
        goodId: TIMBER_ID,
        depletion: {
            message: "Лес вырублен; местность стала лугом.",
            resourceId: NATURAL_TIMBER_ID,
            from: "forest",
            to: "meadow",
        },
        process: loggingProcess(1),
        processForTile: (tile) => loggingProcess(1, tile.quality.forest),
        workSite: "source",
    },
    {
        goodId: "resource-water",
        workSite: "bank",
        process: {
            id: "draw-water",
            minimumProgressPersonDays: MINIMUM_PROGRESS_PERSON_DAYS,
            name: "Забор речной воды",
            executionMode: "active",
            requiredPersonDays: 1,
            referenceSkill: 12,
            means: ["water-container"],
            inputs: [
                {
                    entity: physicalEntity(RIVER_WATER_ID),
                    quantity: WATER_KG_PER_PERSON_DAY,
                },
            ],
            outputs: [
                {
                    entity: physicalEntity("resource-water"),
                    quantity:
                        WATER_KG_PER_PERSON_DAY /
                        physicalEntity("resource-water").unitMassKg!,
                },
            ],
        },
    },
];
export function productionRecipe(goodId: string): ProductionRecipe | undefined {
    return productionRecipes.find((recipe) => recipe.goodId === goodId);
}
export function productionOutput(recipe: ProductionRecipe): number {
    return recipe.process.outputs.find(
        (flow) => flow.entity.id === recipe.goodId,
    )!.quantity;
}
const banksByTiles = new WeakMap<
    FarmsteadScenario["tiles"],
    ReadonlyMap<string, string>
>();
export function productionLocations(
    scenario: FarmsteadScenario,
    recipe: ProductionRecipe,
): ReadonlyMap<string, string> | null {
    if (recipe.workSite === "source") return null;
    let banks = banksByTiles.get(scenario.tiles);
    if (!banks) {
        const used = new Set<string>();
        const locations = new Map<string, string>();
        for (const river of scenario.tiles.filter(
            (tile) => tile.terrain === "river",
        )) {
            const bank = scenario.tiles
                .filter(
                    (tile) =>
                        tile.terrain !== "river" &&
                        !used.has(tile.id) &&
                        Math.abs(tile.x - river.x) +
                            Math.abs(tile.y - river.y) ===
                            1,
                )
                .map((tile) => ({
                    tile,
                    distance:
                        tile.id === scenario.settlementTileId
                            ? 0
                            : findHaulingDistance(
                                  scenario,
                                  tile.id,
                                  scenario.settlementTileId,
                              ),
                }))
                .filter((entry) => entry.distance !== null)
                .sort(
                    (a, b) =>
                        a.distance! - b.distance! ||
                        a.tile.id.localeCompare(b.tile.id),
                )[0];
            if (bank) {
                locations.set(bank.tile.id, river.id);
                used.add(bank.tile.id);
            }
        }
        banks = locations;
        banksByTiles.set(scenario.tiles, banks);
    }
    return banks;
}
export interface ProductionWorkInput {
    onFlow?: FlowObserver;
    outputLimit?: number;
    goodId: string;
    tileId: string;
    scenario: FarmsteadScenario;
    inventories: CellInventories;
    budget: LabourBudget;
    labourLimit: number;
}
export function advanceProduction(input: ProductionWorkInput) {
    const recipe = productionRecipe(input.goodId);
    if (!recipe) throw new Error("No production recipe for " + input.goodId);
    const source =
        productionLocations(input.scenario, recipe)?.get(input.tileId) ??
        input.tileId;
    const definition = productionProcess(recipe, input.scenario, input.tileId);
    const inputLocations = new Map(
        recipe.process.inputs.map((flow) => [flow.entity.id, source]),
    );
    const available = cellProcessAvailability({
        ...input,
        process: createProcess(definition),
        inputLocations,
    });
    const capacity = processInputCapacity(definition, available);
    const requested =
        (input.outputLimit ?? Infinity) / productionOutput(recipe);
    const repetitions =
        capacity > 0 && requested > 0
            ? Math.min(
                  Math.max(
                      1,
                      input.labourLimit / definition.requiredPersonDays,
                  ),
                  capacity,
                  requested,
              )
            : 1;
    const result = advanceCellProcess({
        ...input,
        process: createProcess({
            ...definition,
            requiredPersonDays: definition.requiredPersonDays * repetitions,
            inputs: definition.inputs.map((flow) => ({
                ...flow,
                quantity: flow.quantity * repetitions,
            })),
            outputs: definition.outputs.map((flow) => ({
                ...flow,
                quantity: flow.quantity * repetitions,
            })),
        }),
        inputLocations,
    });
    return {
        ...result,
        producedOutput:
            resourceQuantity(
                cellInventory(result.inventories, input.tileId),
                input.goodId,
            ) -
            resourceQuantity(
                cellInventory(input.inventories, input.tileId),
                input.goodId,
            ),
    };
}

const tilesBySnapshot = new WeakMap<
    FarmsteadScenario["tiles"],
    ReadonlyMap<string, MapTile>
>();
export function productionProcess(
    recipe: ProductionRecipe,
    scenario: FarmsteadScenario,
    tileId: string,
): ProcessDefinition {
    let tiles = tilesBySnapshot.get(scenario.tiles);
    if (!tiles) {
        tiles = new Map(scenario.tiles.map((tile) => [tile.id, tile]));
        tilesBySnapshot.set(scenario.tiles, tiles);
    }
    const tile = tiles.get(tileId);
    if (!tile) throw new Error("Missing production site: " + tileId);
    return productionProcessForTile(recipe, tile);
}
const definitionsByRecipe = new WeakMap<
    ProductionRecipe,
    WeakMap<MapTile, ProcessDefinition>
>();
export function productionProcessForTile(
    recipe: ProductionRecipe,
    tile: MapTile,
): ProcessDefinition {
    if (!recipe.processForTile) return recipe.process;
    let definitions = definitionsByRecipe.get(recipe);
    if (!definitions) {
        definitions = new WeakMap();
        definitionsByRecipe.set(recipe, definitions);
    }
    let definition = definitions.get(tile);
    if (!definition) {
        definition = recipe.processForTile(tile);
        definitions.set(tile, definition);
    }
    return definition;
}
