import { createProcess, DAYS_PER_WEEK } from "@wohex/domain-data/economy";
import { RIVER_WATER_ID, physicalEntity } from "./physical-entities";
import {
    naturalSourcePresets,
    RIVER_WATER_KG_PER_SQUARE_METER,
} from "./forest-resources";
import { cellInventory, type CellInventories } from "./cell-inventory";
import { advanceCellProcess } from "./process-runtime";
import type { FarmsteadScenario } from "./scenario-types";
// Inflow is a boundary flux. Nominal outflow is measured at the reference level;
// it falls proportionally as the cell dries, producing a stable flowing reserve.
export function advanceRiverFlows(
    inventories: CellInventories,
    scenario: FarmsteadScenario,
): CellInventories {
    const source = naturalSourcePresets.find(
        (entry) => entry.resourceId === RIVER_WATER_ID,
    )!;
    let next = inventories;
    for (const tile of scenario.tiles.filter(
        (tile) => tile.terrain === "river",
    )) {
        const flow = source.exchange!(tile);
        const water =
            cellInventory(next, tile.id).naturalResources[RIVER_WATER_ID] ?? 0;
        const reference =
            scenario.tileSideMeters ** 2 * RIVER_WATER_KG_PER_SQUARE_METER;
        const outgoing = Math.min(
            water,
            (flow.nominalOutflowPerWeek * water) / reference,
        );
        if (outgoing === 0 && flow.inflowPerWeek === 0) continue;
        next = advanceCellProcess({
            inventories: next,
            tileId: tile.id,
            budget: { availablePersonDays: 0, usedPersonDays: 0 },
            labourLimit: 0,
            elapsedDays: DAYS_PER_WEEK,
            process: createProcess({
                id: "river-flow",
                name: "Приток и отток реки",
                inputs: [
                    {
                        entity: physicalEntity(RIVER_WATER_ID),
                        quantity: outgoing,
                    },
                ],
                outputs: [
                    {
                        entity: physicalEntity(RIVER_WATER_ID),
                        quantity: flow.inflowPerWeek,
                    },
                ],
                massBalance: {
                    mode: "open",
                    reason: "River inflow/outflow cross the simulated cell boundary.",
                },
                means: [],
                executionMode: "passive",
                requiredPersonDays: 0,
                referenceSkill: 0,
                durationDays: DAYS_PER_WEEK,
            }),
        }).inventories;
    }
    return next;
}
