import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const core = require("@wohex/domain-data/economy");
const {
    createFarmstead,
    applyCommand,
    projectFarmsteadState,
} = require("../tmp/commonjs/farmstead/src/simulation.js");
const {
    createSettlerScenario,
} = require("../tmp/commonjs/farmstead/src/scenarios/settlers.js");
const {
    levktry,
} = require("../tmp/commonjs/farmstead/src/scenarios/levktry.js");
const {
    cellInventory,
    setCellInventory,
    resourceMassKg,
} = require("../tmp/commonjs/farmstead/src/cell-inventory.js");
const {
    physicalEntity,
    STANDING_GRAIN_ID,
    SOWN_SEED_ID,
    STANDING_STRAW_ID,
    SOIL_RED_ID,
    SOIL_GREEN_ID,
    SOIL_BLUE_ID,
    BUILDABLE_SPACE_ID,
    RIVER_WATER_ID,
} = require("../tmp/commonjs/farmstead/src/physical-entities.js");
const {
    TIMBER_ID,
    OFFCUTS_ID,
    STRAW_ID,
    TIMBER_KG_PER_PERSON_DAY,
} = require("../tmp/commonjs/farmstead/src/materials.js");

const {
    barleyGrowthProcess,
    resetFieldBiomass,
} = require("../tmp/commonjs/farmstead/src/crop-biology.js");
const {
    advanceProduction,
    productionLocations,
    productionRecipe,
} = require("../tmp/commonjs/farmstead/src/production.js");
const {
    resourceIndex,
} = require("../tmp/commonjs/farmstead/src/resource-index.js");
const {
    advanceRiverFlows,
} = require("../tmp/commonjs/farmstead/src/river-flow.js");
const {
    initialNaturalResources,
} = require("../tmp/commonjs/farmstead/src/forest-resources.js");
const {
    buildingBlueprints,
} = require("../tmp/commonjs/farmstead/src/construction-blueprints.js");
const close = (a, b, tolerance = 1e-6) =>
    assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
const mass = (flows) =>
    flows.reduce(
        (sum, flow) => sum + flow.quantity * (flow.entity.unitMassKg ?? 0),
        0,
    );
const next = (state, scenario) =>
    applyCommand(state, scenario, { type: "advance-week" });

test("forest depletion produces timber and explicit offcuts with no lost mass, limited by both stock and real labour", () => {
    const scenario = createSettlerScenario(398971269);
    const tile = scenario.tiles.find((tile) => tile.terrain === "forest");
    const inventories = setCellInventory({}, tile.id, {
        food: {},
        materials: {},
        naturalResources: { harvestableTimberCubicMeters: 1 },
    });
    const result = advanceProduction({
        scenario,
        inventories,
        goodId: TIMBER_ID,
        tileId: tile.id,
        budget: { availablePersonDays: 100, usedPersonDays: 0 },
        labourLimit: 100,
    });
    const cell = cellInventory(result.inventories, tile.id);
    close(cell.naturalResources.harvestableTimberCubicMeters, 0);
    close(cell.materials[TIMBER_ID], 250);
    close(cell.materials[OFFCUTS_ID], 250);
    close(cell.materials[TIMBER_ID] + cell.materials[OFFCUTS_ID], 500);
    close(result.budget.usedPersonDays, 250 / TIMBER_KG_PER_PERSON_DAY);
    close(
        resourceIndex(result.inventories).stored.get(OFFCUTS_ID).get(tile.id),
        250,
    );
    close(
        cellInventory(inventories, tile.id).naturalResources
            .harvestableTimberCubicMeters,
        1,
    );
});

function plantedField() {
    const scenario = {
        ...levktry,
        fields: [levktry.fields[0]],
        initialElapsedDays: 15,
    };
    let state = createFarmstead(scenario);
    state = applyCommand(state, scenario, { type: "start-sowing" });
    for (
        let week = 0;
        week < 3 && state.fields.plots[0].phase === "sowing";
        week++
    )
        state = next(state, scenario);
    assert.equal(state.fields.plots[0].phase, "growing");
    return { scenario, state, tileId: scenario.fields[0].tileId };
}

test("barley yield and nutrient consumption are limited by the cell's scarcest nutrient", () => {
    let { scenario, state, tileId } = plantedField();
    const cell = cellInventory(state.inventories, tileId);
    state = projectFarmsteadState({
        ...state,
        inventories: setCellInventory(state.inventories, tileId, {
            ...cell,
            naturalResources: { ...cell.naturalResources, [SOIL_RED_ID]: 25 },
        }),
    });
    for (let week = 0; week < 5; week++) state = next(state, scenario);
    close(state.fields.plots[0].yieldMultiplier, 0.5);
    close(state.fields.plots[0].standingKg, 352.5);
    const grown = cellInventory(state.inventories, tileId);
    close(grown.naturalResources[SOIL_RED_ID], 0);
    close(grown.naturalResources[SOIL_GREEN_ID], 75);
    close(grown.naturalResources[SOIL_BLUE_ID], 100);
    close(grown.naturalResources[SOWN_SEED_ID], 0);
    close(grown.naturalResources[STANDING_STRAW_ID], 352.5);
    state = applyCommand(state, scenario, { type: "start-harvest" });
    for (let week = 0; week < 3; week++) state = next(state, scenario);
    assert.ok(
        cellInventory(state.inventories, tileId).food[scenario.crop.goodId] > 0,
    );
    close(cellInventory(state.inventories, tileId).materials[STRAW_ID], 352.5);
});

test("an exhausted nutrient produces no harvest while water and atmospheric stocks are absent", () => {
    let { scenario, state, tileId } = plantedField();
    const cell = cellInventory(state.inventories, tileId);
    state = projectFarmsteadState({
        ...state,
        inventories: setCellInventory(state.inventories, tileId, {
            ...cell,
            naturalResources: { ...cell.naturalResources, [SOIL_RED_ID]: 0 },
        }),
    });
    for (let week = 0; week < 5; week++) state = next(state, scenario);
    close(state.fields.plots[0].standingKg, 0);
    close(
        cellInventory(state.inventories, tileId).naturalResources[SOWN_SEED_ID],
        0,
    );
    assert.deepEqual(
        Object.keys(
            cellInventory(state.inventories, tileId).naturalResources,
        ).filter((id) => /water|co2|oxygen|root|vapour|residue/.test(id)),
        [],
    );
});

test("an idle field restores the three nutrient channels during the warm fallow season without labour", () => {
    const scenario = {
        ...levktry,
        fields: [levktry.fields[0]],
        initialElapsedDays: 15,
    };
    let state = createFarmstead(scenario);
    const tileId = scenario.fields[0].tileId;
    const cell = cellInventory(state.inventories, tileId);
    state = projectFarmsteadState({
        ...state,
        inventories: setCellInventory(state.inventories, tileId, {
            ...cell,
            naturalResources: {
                ...cell.naturalResources,
                [SOIL_RED_ID]: 0,
                [SOIL_GREEN_ID]: 20,
                [SOIL_BLUE_ID]: 95,
            },
        }),
    });
    state = next(state, scenario);
    const recovered = cellInventory(state.inventories, tileId).naturalResources;
    close(recovered[SOIL_RED_ID], 10);
    close(recovered[SOIL_GREEN_ID], 30);
    close(recovered[SOIL_BLUE_ID], 100);
    close(state.journal[0].usedFieldPersonDays, 0);
});

test("food spoilage removes edible stock and records losses without producing another stored good", () => {
    const store = {
        capacityKg: 10000,
        daysPerMonth: 15,
        monthlyLossRate: 0.01,
        massKgPerUnit: { "research-barley": resourceMassKg("research-barley") },
    };
    const result = core.applyFoodStorageLoss(
        { "research-barley": 1000 },
        store,
        15,
    );
    close(result.stock["research-barley"], 990);
    close(result.losses[0].quantity, 10);
    assert.deepEqual(Object.keys(result.stock), ["research-barley"]);
    const scenario = createSettlerScenario(398971269);
    const state = next(createFarmstead(scenario), scenario);
    assert.ok(state.journal[0].storageLosses.some((loss) => loss.massKg > 0));
    assert.ok(
        Object.values(state.inventories).every(
            (cell) => Object.keys(cell.materials).length === 0,
        ),
    );
});

test("a water warehouse target schedules generic extraction and delivery, consumes finite river water and stops when exhausted", () => {
    const original = createSettlerScenario(398971269);
    const scenario = {
        ...original,
        tiles: original.tiles.map((tile) =>
            tile.terrain === "river"
                ? {
                      ...tile,
                      riverFlow: { inflowKgPerWeek: 0, outflowKgPerWeek: 0 },
                  }
                : tile,
        ),
    };
    let state = createFarmstead(scenario);
    const [bank, river] = [
        ...productionLocations(scenario, productionRecipe("resource-water")),
    ][0];
    let inventories = state.inventories;
    for (const tile of scenario.tiles.filter(
        (tile) => tile.terrain === "river",
    )) {
        const cell = cellInventory(inventories, tile.id);
        inventories = setCellInventory(inventories, tile.id, {
            ...cell,
            naturalResources: {
                ...cell.naturalResources,
                [RIVER_WATER_ID]: tile.id === river ? 80 : 0,
            },
        });
    }
    state = projectFarmsteadState({ ...state, inventories });
    state = applyCommand(state, scenario, {
        type: "set-stock-reservation",
        request: {
            tileId: scenario.settlementTileId,
            goodId: "resource-water",
            quantity: 1000,
        },
    });
    assert.ok(
        state.work.jobs.some(
            (job) => job.kind === "production" && job.entityId === bank,
        ),
    );
    state = next(state, scenario);
    close(
        cellInventory(state.inventories, river).naturalResources[
            RIVER_WATER_ID
        ],
        0,
    );
    close(
        cellInventory(state.inventories, scenario.settlementTileId).food[
            "resource-water"
        ],
        960,
    );
    const jobs = state.work.jobs.filter((job) => job.kind === "production");
    close(
        jobs.reduce((sum, job) => sum + job.usedPersonDays, 0),
        80 / 400,
    );
    assert.ok(state.journal[0].usedHaulingPersonDays > 0);
    state = next(state, scenario);
    close(
        cellInventory(state.inventories, scenario.settlementTileId).food[
            "resource-water"
        ],
        0,
    );
    close(
        state.work.jobs
            .filter((job) => job.kind === "production")
            .reduce((sum, job) => sum + job.usedPersonDays, 0),
        80 / 400,
    );
});

test("building footprints are finite Resource claims and cancellation releases only the footprint", () => {
    const scenario = { ...createSettlerScenario(398971269), tileSideMeters: 5 };
    let state = createFarmstead(scenario);
    const order = {
        type: "start-construction",
        tileId: scenario.settlementTileId,
        blueprintId: "semi-dugout",
    };
    state = applyCommand(state, scenario, order);
    close(
        cellInventory(state.inventories, scenario.settlementTileId)
            .naturalResources[BUILDABLE_SPACE_ID],
        1,
    );
    assert.throws(
        () => applyCommand(state, scenario, order),
        /строительной площади/,
    );
    state = applyCommand(state, scenario, {
        type: "cancel-construction",
        projectId: state.construction.projects[0].id,
    });
    close(
        cellInventory(state.inventories, scenario.settlementTileId)
            .naturalResources[BUILDABLE_SPACE_ID],
        25,
    );
    state = applyCommand(state, scenario, order);
    close(
        cellInventory(state.inventories, scenario.settlementTileId)
            .naturalResources[BUILDABLE_SPACE_ID],
        1,
    );
});

test("a new crop resets untracked old biomass without creating soil residue or returning food", () => {
    const inventories = setCellInventory({}, "field", {
        food: {},
        materials: {},
        naturalResources: {
            [SOWN_SEED_ID]: 10,
            [STANDING_GRAIN_ID]: 20,
            [STANDING_STRAW_ID]: 30,
            [SOIL_RED_ID]: 50,
        },
    });
    const reset = resetFieldBiomass(inventories, "field");
    assert.deepEqual(cellInventory(reset, "field"), {
        food: {},
        materials: {},
        naturalResources: { [SOIL_RED_ID]: 50 },
    });
    assert.equal(resetFieldBiomass(reset, "field"), reset);
});

test("river inflow restores depleted water and independent outflow drains a disconnected source", () => {
    const scenario = createSettlerScenario(398971269);
    const river = scenario.tiles.find((tile) => tile.terrain === "river");
    let inventories = setCellInventory({}, river.id, {
        food: {},
        materials: {},
        naturalResources: { [RIVER_WATER_ID]: 0 },
    });
    inventories = advanceRiverFlows(inventories, scenario);
    close(
        cellInventory(inventories, river.id).naturalResources[RIVER_WATER_ID],
        100000,
    );
    inventories = advanceRiverFlows(inventories, scenario);
    close(
        cellInventory(inventories, river.id).naturalResources[RIVER_WATER_ID],
        190000,
    );
    const disconnected = {
        ...scenario,
        tiles: scenario.tiles.map((tile) =>
            tile.id === river.id
                ? {
                      ...tile,
                      riverFlow: { ...tile.riverFlow, inflowKgPerWeek: 0 },
                  }
                : tile,
        ),
    };
    inventories = advanceRiverFlows(inventories, disconnected);
    close(
        cellInventory(inventories, river.id).naturalResources[RIVER_WATER_ID],
        171000,
    );
    const retained = {
        ...scenario,
        tiles: scenario.tiles.map((tile) =>
            tile.id === river.id
                ? {
                      ...tile,
                      riverFlow: { inflowKgPerWeek: 0, outflowKgPerWeek: 0 },
                  }
                : tile,
        ),
    };
    close(
        cellInventory(advanceRiverFlows(inventories, retained), river.id)
            .naturalResources[RIVER_WATER_ID],
        171000,
    );
});

test("forest suitability and recovery are independent cell characteristics used for quantities and logging outputs", () => {
    const original = createSettlerScenario(398971269);
    const forest = original.tiles.find((tile) => tile.terrain === "forest");
    const poor = {
        ...forest,
        quality: {
            ...forest.quality,
            forest: {
                constructionSuitableShare: 0.25,
                timberRecoveryShare: 0.25,
            },
        },
    };
    const rich = {
        ...forest,
        quality: {
            ...forest.quality,
            forest: {
                constructionSuitableShare: 0.75,
                timberRecoveryShare: 0.75,
            },
        },
    };
    close(initialNaturalResources(poor, 100).harvestableTimberCubicMeters, 40);
    close(initialNaturalResources(rich, 100).harvestableTimberCubicMeters, 120);
    for (const tile of [poor, rich]) {
        const scenario = {
            ...original,
            tiles: original.tiles.map((entry) =>
                entry.id === tile.id ? tile : entry,
            ),
        };
        const inventories = setCellInventory({}, tile.id, {
            food: {},
            materials: {},
            naturalResources: { harvestableTimberCubicMeters: 1 },
        });
        const result = advanceProduction({
            scenario,
            inventories,
            goodId: TIMBER_ID,
            tileId: tile.id,
            budget: { availablePersonDays: 100, usedPersonDays: 0 },
            labourLimit: 100,
        });
        const cell = cellInventory(result.inventories, tile.id);
        close(
            cell.materials[TIMBER_ID],
            500 * tile.quality.forest.timberRecoveryShare,
        );
        close(cell.materials[TIMBER_ID] + cell.materials[OFFCUTS_ID], 500);
        close(result.budget.usedPersonDays, cell.materials[TIMBER_ID] / 20);
    }
});

test("rounded construction quantities preserve material balance except explicitly open excavation, and half-day labour steps", () => {
    for (const blueprint of buildingBlueprints)
        for (const node of blueprint.project.nodes) {
            if (node.process.id === "excavate-soil") {
                assert.equal(node.process.massBalance.mode, "open");
                assert.ok(node.process.massBalance.reason.trim().length > 0);
                assert.equal(node.process.inputs.length, 0);
                assert.ok(mass(node.process.outputs) > 0);
            } else {
                close(mass(node.process.inputs), mass(node.process.outputs));
            }
            close(
                node.process.requiredPersonDays * 2,
                Math.round(node.process.requiredPersonDays * 2),
            );
            for (const flow of node.process.inputs.filter((flow) =>
                [TIMBER_ID, "plank-2-inch"].includes(flow.entity.id),
            ))
                close(flow.quantity / 10, Math.round(flow.quantity / 10));
        }
});

test("an open mass balance requires an explicit scope reason while closed processes still reject lost mass", () => {
    const process = barleyGrowthProcess({
        grainKg: 100,
        seedKg: 20,
        yieldMultiplier: 1,
        weeks: 5,
    });
    core.createProcess(process);
    assert.throws(
        () => core.createProcess({ ...process, massBalance: undefined }),
        /mass balance/,
    );
    assert.throws(
        () =>
            core.createProcess({
                ...process,
                massBalance: { mode: "open", reason: " " },
            }),
        /explicit reason/,
    );
});

test("supply planning promises and produces the recovery yield of its actual forest cell", () => {
    const original = createSettlerScenario(398971269);
    const forest = original.tiles.find((tile) => tile.terrain === "forest");
    const scenario = {
        ...original,
        tiles: original.tiles.map((tile) =>
            tile.id === forest.id
                ? {
                      ...tile,
                      quality: {
                          ...tile.quality,
                          forest: {
                              ...tile.quality.forest,
                              timberRecoveryShare: 0.75,
                          },
                      },
                  }
                : tile,
        ),
    };
    let state = createFarmstead(scenario);
    let inventories = state.inventories;
    for (const tile of scenario.tiles.filter(
        (tile) => tile.terrain === "forest",
    )) {
        const cell = cellInventory(inventories, tile.id);
        inventories = setCellInventory(inventories, tile.id, {
            ...cell,
            naturalResources: {
                ...cell.naturalResources,
                harvestableTimberCubicMeters: tile.id === forest.id ? 1 : 0,
            },
        });
    }
    state = projectFarmsteadState({ ...state, inventories });
    state = applyCommand(state, scenario, {
        type: "set-stock-reservation",
        request: {
            tileId: scenario.settlementTileId,
            goodId: TIMBER_ID,
            quantity: 400,
        },
    });
    const produced = state.work.jobs
        .filter((job) => job.kind === "production")
        .reduce((sum, job) => sum + job.requestedOutput, 0);
    close(produced, 375);
    state = next(state, scenario);
    close(state.journal[0].producedTimberKg, 375);
    close(
        cellInventory(state.inventories, scenario.settlementTileId).materials[
            TIMBER_ID
        ],
        375,
    );
    close(
        cellInventory(state.inventories, forest.id).materials[OFFCUTS_ID],
        125,
    );
});
