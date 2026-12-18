import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const base = "../tmp/commonjs/farmstead/src/";
const { createSettlerScenario } = require(base + "scenarios/settlers.js");
const { createFarmstead, applyCommand, previewWeek } = require(
    base + "simulation.js",
);
const { cellInventory, setCellInventory, resourceMassKg } = require(
    base + "cell-inventory.js",
);
const { transformCell } = require(base + "process-runtime.js");
const { discardPendingOutputs } = require(base + "process-output-lifecycle.js");
const { resetFieldBiomass } = require(base + "crop-biology.js");
const { spoilPendingFood } = require(base + "pending-food-storage.js");
const {
    physicalEntity,
    SOWN_SEED_ID,
    STANDING_GRAIN_ID,
    SOIL_RED_ID,
} = require(base + "physical-entities.js");
const { TIMBER_ID, pendingMaterialId } = require(base + "materials.js");
const { resourceIndex } = require(base + "resource-index.js");

const scenario = createSettlerScenario(5);
const tileId = scenario.settlementTileId;
const close = (actual, expected) =>
    assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const advance = (state) =>
    applyCommand(state, scenario, { type: "advance-week" });
const pending = (inventories, resourceId, ownerId) =>
    cellInventory(inventories, tileId).naturalResources[
        pendingMaterialId(resourceId, ownerId)
    ] ?? 0;
function growFields(count) {
    let state = createFarmstead(scenario);
    for (let i = 0; i < count; i++)
        state = applyCommand(state, scenario, {
            type: "start-construction",
            tileId,
            blueprintId: "field-acre",
        });
    state = advance(state);
    state = applyCommand(state, scenario, { type: "start-sowing" });
    return advance(advance(state));
}

test("removing a growing field disposes its unfinished output and updates the index and journal", () => {
    let state = growFields(1);
    const owner = state.fields.plots[0].fieldId;
    const id = pendingMaterialId(STANDING_GRAIN_ID, owner);
    close(pending(state.inventories, STANDING_GRAIN_ID, owner), 0.03125);
    assert.ok(resourceIndex(state.inventories).natural.get(id).has(tileId));
    const before = state.inventories;
    state = applyCommand(state, scenario, {
        type: "remove-field",
        fieldId: owner,
    });
    assert.equal(state.fields.plots.length, 0);
    close(pending(state.inventories, STANDING_GRAIN_ID, owner), 0);
    assert.equal(resourceIndex(state.inventories).natural.has(id), false);
    close(pending(before, STANDING_GRAIN_ID, owner), 0.03125);
    assert.ok(
        state.pendingTransactions.some((transaction) =>
            transaction.movements.some(
                (m) =>
                    m.resourceId === id &&
                    m.direction === "input" &&
                    m.quantity === 0.03125,
            ),
        ),
    );
    const forecast = previewWeek(state, scenario);
    state = advance(state);
    assert.deepEqual(state.journal[0], forecast);
    close(pending(state.inventories, STANDING_GRAIN_ID, owner), 0);
});

test("removing one field preserves the other field's biomass and remainder, finished food and unrelated work in progress", () => {
    let state = growFields(2);
    const [first, second] = state.fields.plots;
    const cell = cellInventory(state.inventories, tileId);
    state = {
        ...state,
        inventories: setCellInventory(state.inventories, tileId, {
            ...cell,
            naturalResources: {
                ...cell.naturalResources,
                [pendingMaterialId(TIMBER_ID)]: 0.25,
            },
        }),
    };
    close(
        pending(state.inventories, STANDING_GRAIN_ID, first.fieldId),
        0.03125,
    );
    close(
        pending(state.inventories, STANDING_GRAIN_ID, second.fieldId),
        0.03125,
    );
    const food = structuredClone(cell.food);
    state = applyCommand(state, scenario, {
        type: "remove-field",
        fieldId: first.fieldId,
    });
    assert.deepEqual(state.fields.plots, [second]);
    close(pending(state.inventories, STANDING_GRAIN_ID, first.fieldId), 0);
    close(
        pending(state.inventories, STANDING_GRAIN_ID, second.fieldId),
        0.03125,
    );
    close(
        cellInventory(state.inventories, tileId).naturalResources[
            STANDING_GRAIN_ID
        ],
        second.biomass.grainKg,
    );
    close(pending(state.inventories, TIMBER_ID), 0.25);
    assert.deepEqual(cellInventory(state.inventories, tileId).food, food);
    state = advance(state);
    close(
        pending(state.inventories, STANDING_GRAIN_ID, second.fieldId),
        0.0625,
    );
    close(pending(state.inventories, STANDING_GRAIN_ID, first.fieldId), 0);
});

test("the common output lifecycle isolates owners for any discrete resource and preserves released portions", () => {
    let inventories = setCellInventory({}, tileId, {
        food: {},
        materials: {},
        naturalResources: { [SOWN_SEED_ID]: 1 },
    });
    const emit = (ownerId, quantity) => {
        inventories = transformCell({
            id: "test-output",
            outputOwnerId: ownerId,
            inventories,
            tileId,
            inputs: [{ entity: physicalEntity(SOWN_SEED_ID), quantity }],
            outputs: [{ entity: physicalEntity(TIMBER_ID), quantity }],
        });
    };
    emit("first", 0.3);
    emit("second", 0.3);
    close(cellInventory(inventories, tileId).materials[TIMBER_ID] ?? 0, 0);
    emit("first", 0.2);
    close(cellInventory(inventories, tileId).materials[TIMBER_ID], 0.5);
    inventories = discardPendingOutputs(inventories, tileId, {
        ownerId: "first",
    });
    close(pending(inventories, TIMBER_ID, "second"), 0.3);
    inventories = discardPendingOutputs(inventories, tileId, {
        ownerId: "second",
    });
    close(pending(inventories, TIMBER_ID, "second"), 0);
    close(cellInventory(inventories, tileId).materials[TIMBER_ID], 0.5);
    assert.equal(
        discardPendingOutputs(inventories, tileId, { ownerId: "second" }),
        inventories,
    );
});

test("crop reset clears owned remainders even after all released biomass is gone; cell reset keeps unrelated resources", () => {
    const grain = pendingMaterialId(STANDING_GRAIN_ID, "field");
    const other = pendingMaterialId(STANDING_GRAIN_ID, "other");
    let inventories = setCellInventory({}, tileId, {
        food: {},
        materials: {},
        naturalResources: {
            [grain]: 0.03125,
            [other]: 0.0625,
            [pendingMaterialId(TIMBER_ID)]: 0.25,
        },
    });
    inventories = resetFieldBiomass(inventories, tileId, {
        outputOwnerId: "field",
        biomass: { seedKg: 0, grainKg: 0, strawKg: 0 },
    });
    close(pending(inventories, STANDING_GRAIN_ID, "field"), 0);
    close(pending(inventories, STANDING_GRAIN_ID, "other"), 0.0625);
    inventories = resetFieldBiomass(inventories, tileId);
    close(pending(inventories, STANDING_GRAIN_ID, "other"), 0);
    close(pending(inventories, TIMBER_ID), 0.25);
    assert.equal(resetFieldBiomass(inventories, tileId), inventories);
});

test("owned pending food retains the existing storage spoilage contract", () => {
    const goodId = scenario.crop.goodId;
    const kgPerUnit = resourceMassKg(goodId);
    let inventories = setCellInventory({}, tileId, {
        food: {},
        materials: {},
        naturalResources: { [SOWN_SEED_ID]: 0.1 },
    });
    inventories = transformCell({
        id: "test-food",
        outputOwnerId: "producer",
        tileId,
        inventories,
        inputs: [{ entity: physicalEntity(SOWN_SEED_ID), quantity: 0.1 }],
        outputs: [
            { entity: physicalEntity(goodId), quantity: 0.1 / kgPerUnit },
        ],
    });
    inventories = spoilPendingFood(inventories, scenario, [], 15);
    close(pending(inventories, goodId, "producer") * kgPerUnit, 0.099);
});

test("starting next year's crop clears the previous crop's remainder after harvest without returning food", () => {
    let state = createFarmstead(scenario);
    state = applyCommand(state, scenario, {
        type: "start-construction",
        tileId,
        blueprintId: "field-acre",
    });
    state = advance(state);
    const cell = cellInventory(state.inventories, tileId);
    state = {
        ...state,
        inventories: setCellInventory(state.inventories, tileId, {
            ...cell,
            naturalResources: { ...cell.naturalResources, [SOIL_RED_ID]: 17.5 },
        }),
    };
    state = applyCommand(state, scenario, { type: "start-sowing" });
    state = advance(state);
    for (let i = 0; i < scenario.crop.phases.growingWeeks; i++)
        state = advance(state);
    state = applyCommand(state, scenario, { type: "start-harvest" });
    for (let i = 0; i < scenario.crop.phases.harvestingWeeks; i++)
        state = advance(state);
    const ownerId = state.fields.plots[0].fieldId;
    assert.equal(state.fields.plots[0].phase, "harvested");
    assert.deepEqual(state.fields.plots[0].biomass, {
        seedKg: 0,
        grainKg: 0,
        strawKg: 0,
    });
    close(pending(state.inventories, STANDING_GRAIN_ID, ownerId), 0.03125);
    const {
        DAYS_PER_WEEK,
        WEEKS_PER_MONTH,
        MONTHS_PER_YEAR,
    } = require("@wohex/domain-data/economy");
    const nextSowingDay =
        (WEEKS_PER_MONTH * MONTHS_PER_YEAR +
            scenario.cropSeason.firstWeek -
            1) *
        DAYS_PER_WEEK;
    while (state.elapsedDays < nextSowingDay) state = advance(state);
    const food = structuredClone(cellInventory(state.inventories, tileId).food);
    state = applyCommand(state, scenario, { type: "start-sowing" });
    close(pending(state.inventories, STANDING_GRAIN_ID, ownerId), 0);
    assert.equal(state.fields.plots[0].phase, "sowing");
    assert.deepEqual(cellInventory(state.inventories, tileId).food, food);
});
