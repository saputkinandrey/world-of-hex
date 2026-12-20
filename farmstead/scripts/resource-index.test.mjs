import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const {
    resourceIndex,
} = require("../tmp/commonjs/farmstead/src/resource-index.js");
const {
    cellInventory,
    setCellInventory,
    changeResource,
} = require("../tmp/commonjs/farmstead/src/cell-inventory.js");
const {
    createFarmstead,
    applyCommand,
    projectFarmsteadState,
    previewWeek,
} = require("../tmp/commonjs/farmstead/src/simulation.js");
const {
    createSettlerScenario,
} = require("../tmp/commonjs/farmstead/src/scenarios/settlers.js");
const {
    planSettlementJobs,
} = require("../tmp/commonjs/farmstead/src/work-planning.js");
const {
    fieldStartBlocker,
} = require("../tmp/commonjs/farmstead/src/agriculture.js");
const { TIMBER_ID } = require("../tmp/commonjs/farmstead/src/materials.js");
const {
    NATURAL_TIMBER_ID,
} = require("../tmp/commonjs/farmstead/src/forest-resources.js");
const {
    remainingHaulQuantity,
} = require("../tmp/commonjs/farmstead/src/hauling.js");
const grain = "research-barley";
const emptyCell = () => ({ food: {}, materials: {}, naturalResources: {} });
const TIMBER_KG_PER_RAW_CUBIC_METER = 250; // Expected output for the fixture cell quality (50%).
const close = (actual, expected) =>
    assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

function assertIndex(inventories) {
    const expected = { stored: new Map(), natural: new Map() };
    for (const [tileId, cell] of Object.entries(inventories)) {
        const objects = {};
        for (const container of cell.containers ?? [])
            objects[container.definition.id] =
                (objects[container.definition.id] ?? 0) + 1;
        for (const [kind, quantities] of [
            ["stored", { ...cell.food, ...cell.materials, ...objects }],
            ["natural", cell.naturalResources],
        ]) {
            for (const [id, quantity] of Object.entries(quantities))
                if (quantity > 0) {
                    if (!expected[kind].has(id))
                        expected[kind].set(id, new Map());
                    expected[kind].get(id).set(tileId, quantity);
                }
        }
    }
    assert.deepEqual(resourceIndex(inventories), expected);
}
function planningInput(state, scenario, inventories = state.inventories) {
    return {
        territory: state.territory,
        reservations: state.reservations,
        scenario,
        fields: state.fields,
        construction: state.construction,
        logging: state.logging,
        hauling: state.hauling,
        inventories,
        sites: state.sites,
        elapsedDays: state.elapsedDays,
        work: state.work,
        fieldLabour: new Map(),
    };
}

test("resource index is sparse, preserves old snapshots and updates only changed resource buckets", () => {
    let cells = {
        a: {
            food: { [grain]: 10, "resource-water": 2 },
            materials: { [TIMBER_ID]: 20 },
            naturalResources: { [NATURAL_TIMBER_ID]: 4.5 },
        },
        b: {
            food: { "research-peas": 4 },
            materials: { [TIMBER_ID]: 0 },
            naturalResources: { [NATURAL_TIMBER_ID]: 0 },
        },
    };
    const original = resourceIndex(cells);
    assertIndex(cells);
    assert.equal(resourceIndex(cells), original);
    assert.equal(original.stored.get(TIMBER_ID).has("b"), false);
    const next = changeResource(cells, "a", grain, -10);
    const updated = resourceIndex(next);
    assert.equal(updated.stored.has(grain), false);
    assert.equal(updated.stored.get(TIMBER_ID), original.stored.get(TIMBER_ID));
    assert.equal(
        updated.stored.get("research-peas"),
        original.stored.get("research-peas"),
    );
    assert.equal(updated.natural, original.natural);
    assert.equal(original.stored.get(grain).get("a"), 10);
    cells = setCellInventory(next, "a", {
        ...cellInventory(next, "a"),
        naturalResources: { [NATURAL_TIMBER_ID]: 0 },
    });
    assert.equal(resourceIndex(cells).natural.has(NATURAL_TIMBER_ID), false);
    assert.equal(updated.natural.get(NATURAL_TIMBER_ID).get("a"), 4.5);
    cells = changeResource(cells, "b", TIMBER_ID, 5);
    assert.equal(resourceIndex(cells).stored.get(TIMBER_ID).get("b"), 5);
    assertIndex(cells);
});

test("changing one cell never reads resources in unchanged cells to reconstruct the index", () => {
    let forbidReads = false;
    const untouched = {
        get food() {
            assert.equal(forbidReads, false);
            return { [grain]: 3 };
        },
        get materials() {
            assert.equal(forbidReads, false);
            return {};
        },
        get naturalResources() {
            assert.equal(forbidReads, false);
            return { [NATURAL_TIMBER_ID]: 9 };
        },
    };
    const cells = { a: emptyCell(), b: untouched };
    const original = resourceIndex(cells);
    forbidReads = true;
    const next = changeResource(cells, "a", TIMBER_ID, 7);
    const index = resourceIndex(next);
    assert.equal(index.stored.get(TIMBER_ID).get("a"), 7);
    assert.equal(index.stored.get(grain), original.stored.get(grain));
    assert.equal(index.natural, original.natural);
    assert.throws(
        () => changeResource(next, "a", TIMBER_ID, -8),
        /Insufficient/,
    );
    assert.equal(resourceIndex(next), index);
});

test("replanning reads the existing index without enumerating cell inventories again", () => {
    const scenario = createSettlerScenario(398971269);
    let state = createFarmstead(scenario);
    for (let index = 0; index < 2; index++)
        state = applyCommand(state, scenario, {
            type: "start-construction",
            blueprintId: "wooden-granary",
            tileId: scenario.settlementTileId,
        });
    let scans = 0;
    const inventories = new Proxy(state.inventories, {
        ownKeys(target) {
            scans++;
            return Reflect.ownKeys(target);
        },
    });
    const index = resourceIndex(inventories);
    assert.equal(scans, 1);
    const input = planningInput(state, scenario, inventories);
    for (let pass = 0; pass < 5; pass++) {
        const plan = planSettlementJobs(input);
        assert.deepEqual(plan.hauling, state.hauling);
        assert.equal(resourceIndex(inventories), index);
    }
    assert.equal(scans, 1, "planner must not rebuild the index from cells");
});

test("index stays consistent through eating, spoilage, logging, delivery, construction, sowing, harvest and reset", () => {
    const scenario = createSettlerScenario(398971269);
    const camp = scenario.tiles.find(
        (tile) => tile.id === scenario.settlementTileId,
    );
    const source = `${camp.x - 1}:${camp.y}`;
    const field = `${camp.x + 1}:${camp.y}`;
    let state = createFarmstead(scenario);
    const step = (command) => {
        const previous = state;
        state = applyCommand(state, scenario, command);
        assertIndex(previous.inventories);
        assertIndex(state.inventories);
    };
    assertIndex(state.inventories);
    step({ type: "select-logging-site", tileId: source });
    step({
        type: "start-construction",
        blueprintId: "wooden-granary",
        tileId: camp.id,
    });
    step({
        type: "start-construction",
        blueprintId: "field-acre",
        tileId: field,
    });
    step({ type: "advance-week" });
    assert.ok(state.journal[0].producedTimberKg > 0);
    assert.ok(state.journal[0].consumedTimberKg > 0);
    assert.ok(state.journal[0].storageLosses.length > 0);
    assert.equal(
        resourceIndex(state.inventories).stored.get(grain).has(field),
        false,
    );
    step({ type: "start-sowing" });
    step({ type: "advance-week" });
    assert.ok(state.journal[0].seedConsumedKg > 0);
    assert.ok(state.journal[0].hauledKg > 0);
    for (
        let turn = 0;
        fieldStartBlocker(state, scenario, "harvesting") && turn < 10;
        turn++
    )
        step({ type: "advance-week" });
    step({ type: "start-harvest" });
    for (let turn = 0; turn < scenario.crop.phases.harvestingWeeks; turn++)
        step({ type: "advance-week" });
    assert.ok(
        resourceIndex(state.inventories).stored.get(grain).get(field) > 0,
    );
    step({ type: "reset" });
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        0,
    );
    assert.equal(state.fields.plots.length, 0);
});

test("existing promises, priority changes and cancellation cannot promise the same stored stock or natural output twice", () => {
    const scenario = createSettlerScenario(398971269);
    const camp = scenario.tiles.find(
        (tile) => tile.id === scenario.settlementTileId,
    );
    const source = `${camp.x - 1}:${camp.y}`;
    const other = `${camp.x + 1}:${camp.y}`;
    let state = createFarmstead(scenario);
    state = projectFarmsteadState({
        ...state,
        inventories: {
            [camp.id]: cellInventory(state.inventories, camp.id),
            [other]: cellInventory(state.inventories, other),
            [source]: {
                food: {},
                materials: { [TIMBER_ID]: 100 },
                naturalResources: { [NATURAL_TIMBER_ID]: 1 },
            },
        },
    });
    state = applyCommand(state, scenario, {
        type: "order-haul",
        request: {
            fromTileId: source,
            toTileId: camp.id,
            goodId: TIMBER_ID,
            quantity: 40,
        },
    });
    state = applyCommand(state, scenario, {
        type: "start-construction",
        blueprintId: "wooden-granary",
        tileId: camp.id,
    });
    state = applyCommand(state, scenario, {
        type: "start-construction",
        blueprintId: "wooden-granary",
        tileId: other,
    });
    state = applyCommand(state, scenario, {
        type: "set-stock-reservation",
        request: { tileId: camp.id, goodId: TIMBER_ID, quantity: 80 },
    });
    state = applyCommand(state, scenario, {
        type: "set-work-priority",
        jobId: "build:construction-2",
        priority: 3,
    });
    const originalIndex = resourceIndex(state.inventories);
    const verifyClaims = () => {
        const plan = planSettlementJobs(planningInput(state, scenario));
        const physical = plan.work.jobs
            .filter((job) => job.kind === "hauling")
            .reduce(
                (sum, job) => sum + (plan.resourceLimits.get(job.id) ?? 0),
                0,
            );
        const naturalOutput = plan.work.jobs
            .filter((job) => job.kind === "production")
            .reduce(
                (sum, job) => sum + (plan.resourceLimits.get(job.id) ?? 0),
                0,
            );
        close(physical, 100);
        close(naturalOutput, TIMBER_KG_PER_RAW_CUBIC_METER);
        assert.equal(
            resourceIndex(state.inventories).stored,
            originalIndex.stored,
        );
        assert.equal(
            resourceIndex(state.inventories).natural.get(NATURAL_TIMBER_ID),
            originalIndex.natural.get(NATURAL_TIMBER_ID),
        );
        assert.equal(originalIndex.stored.get(TIMBER_ID).get(source), 100);
        assert.equal(
            originalIndex.natural.get(NATURAL_TIMBER_ID).get(source),
            1,
        );
        return plan;
    };
    const high = verifyClaims();
    assert.ok(
        high.hauling.orders
            .filter(
                (order) =>
                    !order.cancelled &&
                    order.constructionId &&
                    remainingHaulQuantity(order) > 1e-8,
            )
            .every((order) => order.constructionId === "construction-2"),
    );
    state = applyCommand(state, scenario, {
        type: "cancel-construction",
        projectId: "construction-2",
    });
    const redirected = verifyClaims();
    assert.ok(
        redirected.hauling.orders
            .filter((order) => order.constructionId === "construction-2")
            .every((order) => order.cancelled),
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    assertIndex(state.inventories);
    assert.ok(
        state.journal[0].producedTimberKg <=
            TIMBER_KG_PER_RAW_CUBIC_METER + 1e-8,
    );
    assert.ok(
        state.journal[0].consumedTimberKg <=
            100 + TIMBER_KG_PER_RAW_CUBIC_METER + 1e-8,
    );
});
