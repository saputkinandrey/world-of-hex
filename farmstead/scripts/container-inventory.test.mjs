import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { createCaravanScenario } from "./fixtures/caravan-scenario.mjs";
const require = createRequire(import.meta.url);
const inventory = require("../tmp/commonjs/farmstead/src/cell-inventory.js");
const containers = require("../tmp/commonjs/farmstead/src/container-inventory.js");
const operations = require("../tmp/commonjs/farmstead/src/inventory-operations.js");
const {
    resourceIndex,
    stockAccessIndex,
} = require("../tmp/commonjs/farmstead/src/resource-index.js");
const {
    physicalEntity,
} = require("../tmp/commonjs/farmstead/src/physical-entities.js");
const {
    sackDefinition,
} = require("../tmp/commonjs/farmstead/src/packing-profiles.js");
const {
    createFarmstead,
    applyCommand,
    previewWeek,
} = require("../tmp/commonjs/farmstead/src/simulation.js");
const {
    CLOTH_ID,
    EARTH_ID,
} = require("../tmp/commonjs/farmstead/src/materials.js");
const {
    InventoryObservation,
} = require("../tmp/commonjs/farmstead/src/inventory-observation.js");
const grain = "research-barley";
const quantum = physicalEntity(grain).quantityStep;
const empty = () => ({ food: {}, materials: {}, naturalResources: {} });
const position = (placeId) => ({
    kind: "place",
    spaceId: "farmstead",
    placeId,
});
function fixture() {
    let stocks = inventory.setCellInventory({ a: empty(), b: empty() }, "a", {
        ...empty(),
        food: { [grain]: 64 * quantum },
    });
    stocks = containers.addStockContainer(stocks, "a", {
        id: "sack",
        definition: sackDefinition,
        parentId: null,
        condition: "usable",
    });
    return stocks;
}
const access = (stocks, placeId, reservationId) =>
    containers.queryStockAccess(stocks, {
        goodId: grain,
        quantity: 8 * quantum,
        consumerPosition: position(placeId),
        reservationId,
    });
test("reserved split follows its sack: identity, origin, index and access remain physical", () => {
    let stocks = fixture();
    const original = stocks.a.lots[0];
    stocks = containers.reserveLot(
        stocks,
        "a",
        original.id,
        "resident-a",
        4 * quantum,
    );
    const observation = new InventoryObservation(stocks);
    stocks = containers.relocateLot(
        observation.inventories,
        "a",
        original.id,
        8 * quantum,
        "sack",
    );
    const packed = stocks.a.lots.find((lot) => lot.containerId === "sack");
    assert.notEqual(packed.id, original.id);
    assert.equal(packed.originId, original.originId);
    assert.equal(packed.reservations["resident-a"], 4 * quantum);
    assert.equal(
        stocks.a.lots.find((lot) => lot.id === original.id).quantity,
        56 * quantum,
    );
    assert.deepEqual(
        observation.since(0),
        [],
        "packing does not manufacture or consume stock",
    );
    stocks = containers.moveStockContainer(stocks, "a", "b", "sack");
    assert.equal(stocks.b.lots[0].id, packed.id);
    assert.throws(
        () =>
            containers.consumeAvailablePortion(stocks, {
                tileId: "b",
                lotId: packed.id,
                quantity: quantum,
                reservationId: "resident-a",
                consumerPosition: { kind: "route" },
            }),
        /cannot access/,
    );
    assert.throws(
        () =>
            containers.consumeAvailablePortion(stocks, {
                tileId: "b",
                lotId: packed.id,
                quantity: quantum,
                reservationId: "resident-a",
                consumerPosition: position("b"),
            }),
        /not available/,
    );
    assert.equal(
        resourceIndex(stocks).stored.get(grain).get("a"),
        56 * quantum,
    );
    assert.equal(resourceIndex(stocks).stored.get(grain).get("b"), 8 * quantum);
    assert.equal(
        stockAccessIndex(stocks).available.get(grain).get("b"),
        undefined,
    );
    assert.equal(inventory.totalFood(stocks)[grain], 64 * quantum);
    assert.equal(
        access(stocks, "b", "resident-a").availableQuantity,
        0,
        "reservation cannot bypass unpacking",
    );
    assert.equal(access(stocks, "a").availableQuantity, 56 * quantum);
    const mass = containers.containerLoad(stocks.b, "sack").totalMassKg;
    stocks = containers.relocateLot(stocks, "b", packed.id, 8 * quantum, null);
    const consumed = containers.consumeAvailablePortion(stocks, {
        tileId: "b",
        lotId: packed.id,
        quantity: quantum,
        reservationId: "resident-a",
        consumerPosition: position("b"),
    });
    assert.equal(inventory.totalFood(consumed)[grain], 63 * quantum);
    assert.equal(consumed.b.lots[0].reservations["resident-a"], 3 * quantum);
    assert.equal(
        access(stocks, "b", "resident-a").availableQuantity,
        8 * quantum,
    );
    assert.equal(
        access(stocks, "b", "resident-b").availableQuantity,
        4 * quantum,
    );
    assert.equal(stocks.b.lots[0].id, packed.id);
    assert.equal(
        mass,
        sackDefinition.tareMassKg +
            8 * quantum * inventory.resourceMassKg(grain),
    );
    assert.equal(
        containers.queryStockAccess(stocks, {
            goodId: grain,
            quantity: quantum,
            consumerPosition: { kind: "route" },
        }).availableQuantity,
        0,
    );
    observation.close();
});
test("cycle, capacity, incompatibility and deletion reject atomically", () => {
    let stocks = fixture();
    stocks = containers.addStockContainer(stocks, "a", {
        id: "outer",
        definition: {
            ...sackDefinition,
            payloadKg: 1000,
            capacityLitres: 1000,
        },
        parentId: null,
        condition: "usable",
    });
    stocks = containers.nestStockContainer(stocks, "a", "sack", "outer");
    const before = structuredClone(stocks);
    assert.throws(
        () => containers.nestStockContainer(stocks, "a", "outer", "sack"),
        /Cyclic/,
    );
    assert.deepEqual(stocks, before);
    assert.throws(
        () => containers.removeStockContainer(stocks, "a", "outer"),
        /non-empty/,
    );
    let earth = inventory.changeResource(fixture(), "a", EARTH_ID, 0.1);
    const earthLot = earth.a.lots.find((lot) => lot.goodId === EARTH_ID);
    assert.throws(
        () => containers.relocateLot(earth, "a", earthLot.id, 0.1, "sack"),
        /capacity/,
    );
    let water = inventory.changeResource(fixture(), "a", "resource-water", 1);
    const waterLot = water.a.lots.find(
        (lot) => lot.goodId === "resource-water",
    );
    assert.throws(() =>
        containers.relocateLot(water, "a", waterLot.id, 1, "sack"),
    );
});
test("shared Process spends partial labour and changes location once at completion", () => {
    const scenario = createCaravanScenario(123);
    const tileId = scenario.settlementTileId;
    let state = createFarmstead(scenario);
    const lot = state.inventories[tileId].lots.find(
        (entry) => entry.goodId === scenario.crop.goodId,
    );
    const quantity = physicalEntity(lot.goodId).quantityStep * 8;
    state = applyCommand(state, scenario, {
        type: "order-inventory",
        request: {
            action: "pack",
            tileId,
            lotId: lot.id,
            containerId: "initial-bulk-sack",
            quantity,
        },
    });
    const operation = state.work.jobs.find(
        (job) => job.kind === "inventory",
    ).inventoryOperation;
    const required = operation.process.work.requiredPersonDays;
    const zero = operations.advanceInventoryOperation(
        state.inventories,
        operation,
        { availablePersonDays: 0, usedPersonDays: 0 },
        0,
    );
    assert.equal(zero.inventories, state.inventories);
    const partial = operations.advanceInventoryOperation(
        state.inventories,
        operation,
        { availablePersonDays: required, usedPersonDays: 0 },
        required / 2,
    );
    assert.equal(partial.inventories, state.inventories);
    assert.equal(partial.budget.usedPersonDays, required / 2);
    assert.equal(partial.complete, false);
    const finished = operations.advanceInventoryOperation(
        partial.inventories,
        partial.operation,
        partial.budget,
        required,
    );
    assert.equal(finished.complete, true);
    assert.equal(
        finished.inventories[tileId].lots.find(
            (entry) => entry.containerId === "initial-bulk-sack",
        ).quantity,
        quantity,
    );
    const repeated = operations.advanceInventoryOperation(
        finished.inventories,
        finished.operation,
        finished.budget,
        required,
    );
    assert.equal(repeated.inventories, finished.inventories);
    const report = previewWeek(state, scenario);
    assert.ok(
        report.workAllocations.some((entry) => entry.task.kind === "inventory"),
    );
    assert.equal(
        report.work.jobs.find((job) => job.kind === "inventory").status,
        "completed",
    );
});
test("sewing requires real cloth and preserves its mass; cancelled labour is retained", () => {
    const scenario = createCaravanScenario(123);
    let state = createFarmstead(scenario);
    const tileId = scenario.settlementTileId;
    let work = operations.orderInventoryOperation(
        state.work,
        state.inventories,
        scenario,
        { action: "sew", tileId },
    );
    let operation = work.jobs.at(-1).inventoryOperation;
    const required = operation.process.work.requiredPersonDays;
    const missing = operations.advanceInventoryOperation(
        state.inventories,
        operation,
        { availablePersonDays: required, usedPersonDays: 0 },
        required,
    );
    assert.equal(missing.budget.usedPersonDays, 0);
    const stocked = inventory.changeResource(
        state.inventories,
        tileId,
        CLOTH_ID,
        sackDefinition.tareMassKg,
    );
    const partial = operations.advanceInventoryOperation(
        stocked,
        operation,
        { availablePersonDays: required, usedPersonDays: 0 },
        required / 2,
    );
    const cancelled = operations.cancelInventoryOperation(
        {
            ...work,
            jobs: work.jobs.map((job) => ({
                ...job,
                usedPersonDays: required / 2,
                inventoryOperation: partial.operation,
            })),
        },
        work.jobs.at(-1).id,
    );
    assert.equal(cancelled.jobs.at(-1).usedPersonDays, required / 2);
    assert.equal(partial.inventories, stocked);
    const finished = operations.advanceInventoryOperation(
        stocked,
        partial.operation,
        partial.budget,
        required,
    );
    assert.equal(
        inventory.resourceQuantity(finished.inventories[tileId], CLOTH_ID),
        0,
    );
    assert.equal(finished.inventories[tileId].containers.length, 2);
    assert.equal(
        finished.inventories[tileId].containers.at(-1).definition.tareMassKg,
        sackDefinition.tareMassKg,
    );
});

test("packed food requires queued extraction before meals and process inputs", () => {
    const scenario = createCaravanScenario(123);
    const tileId = scenario.settlementTileId;
    let state = createFarmstead(scenario);
    const inventories = inventory.setCellInventory(state.inventories, tileId, {
        ...state.inventories[tileId],
        food: { [grain]: 8 * quantum },
    });
    const lot = inventories[tileId].lots.find(
        (entry) => entry.goodId === grain,
    );
    const packed = containers.relocateLot(
        inventories,
        tileId,
        lot.id,
        8 * quantum,
        "initial-bulk-sack",
    );
    const {
        projectFarmsteadState,
    } = require("../tmp/commonjs/farmstead/src/simulation.js");
    state = projectFarmsteadState({ ...state, inventories: packed });
    const before = previewWeek(state, scenario);
    assert.equal(
        before.lines.find((line) => line.goodId === grain)?.consumed ?? 0,
        0,
    );
    const { createProcess } = require("@wohex/domain-data/economy");
    const {
        advanceCellProcess,
    } = require("../tmp/commonjs/farmstead/src/process-runtime.js");
    const process = createProcess({
        id: "test-conversion",
        name: "test",
        inputs: [{ entity: physicalEntity(grain), quantity: quantum }],
        outputs: [{ entity: physicalEntity(grain), quantity: quantum }],
        means: [],
        requiredPersonDays: 1,
        referenceSkill: 12,
        executionMode: "active",
    });
    const blocked = advanceCellProcess({
        inventories: packed,
        tileId,
        process,
        budget: { availablePersonDays: 1, usedPersonDays: 0 },
        labourLimit: 1,
    });
    assert.equal(blocked.budget.usedPersonDays, 0);
    state = applyCommand(state, scenario, {
        type: "set-stock-reservation",
        request: { tileId, goodId: grain, quantity: 4 * quantum },
    });
    const extractions = state.work.jobs.filter(
        (job) => job.inventoryOperation?.request.action === "unpack",
    );
    assert.equal(extractions.length, 1);
    assert.equal(
        extractions[0].inventoryOperation.request.quantity,
        4 * quantum,
    );
    const report = previewWeek(state, scenario);
    assert.ok(
        report.workAllocations.some(
            (entry) =>
                entry.task.inventoryOperation?.request.action === "unpack",
        ),
    );
    assert.equal(report.inventories[tileId].food[grain], 4 * quantum);
});

test("packing and reservations retain decay progress and never preserve food for free", () => {
    let stocks = fixture();
    stocks = inventory.setCellInventory(stocks, "a", {
        ...stocks.a,
        storageLossProgress: { [grain]: quantum / 2 },
    });
    const original = stocks.a.lots[0];
    const before = structuredClone(stocks);
    stocks = containers.relocateLot(
        stocks,
        "a",
        original.id,
        original.quantity,
        "sack",
    );
    assert.deepEqual(
        before.a.lots[0],
        original,
        "full-lot movement must not mutate the old snapshot",
    );
    assert.equal(stocks.a.storageLossProgress[grain], 0);
    assert.equal(stocks.a.lots[0].storageLossProgress, quantum / 2);
    stocks = containers.moveStockContainer(stocks, "a", "b", "sack");
    stocks = containers.relocateLot(
        stocks,
        "b",
        original.id,
        original.quantity,
        null,
    );
    assert.equal(stocks.b.storageLossProgress[grain], quantum / 2);
    const {
        spoilContainedFood,
    } = require("../tmp/commonjs/farmstead/src/contained-food-storage.js");
    stocks = containers.reserveLot(
        stocks,
        "b",
        original.id,
        "resident",
        original.quantity,
    );
    const scenario = createCaravanScenario(123);
    const spoiled = spoilContainedFood(stocks, scenario, [], 300);
    assert.ok(
        spoiled.losses.some(
            (loss) => loss.goodId === grain && loss.quantity > 0,
        ),
    );
    assert.ok(
        inventory.totalFood(spoiled.inventories)[grain] <
            inventory.totalFood(stocks)[grain],
    );
    const remaining = spoiled.inventories.b.lots[0];
    assert.ok(
        Object.values(remaining.reservations).reduce(
            (sum, amount) => sum + amount,
            0,
        ) <= remaining.quantity,
    );
});

test("an unpack-all order extracts the remaining real lot after storage loss", () => {
    const scenario = createCaravanScenario(123);
    const tileId = scenario.settlementTileId;
    let state = createFarmstead(scenario);
    let stocks = inventory.setCellInventory(state.inventories, tileId, {
        ...state.inventories[tileId],
        food: { [grain]: 8 * quantum },
    });
    const lot = stocks[tileId].lots.find((entry) => entry.goodId === grain);
    stocks = containers.relocateLot(
        stocks,
        tileId,
        lot.id,
        lot.quantity,
        "initial-bulk-sack",
    );
    const work = operations.orderInventoryOperation(
        state.work,
        stocks,
        scenario,
        {
            action: "unpack",
            tileId,
            lotId: lot.id,
            containerId: "initial-bulk-sack",
            quantity: lot.quantity,
        },
    );
    const operation = work.jobs.at(-1).inventoryOperation;
    const {
        spoilContainedFood,
    } = require("../tmp/commonjs/farmstead/src/contained-food-storage.js");
    const spoiled = spoilContainedFood(stocks, scenario, [], 1000).inventories;
    const remaining = spoiled[tileId].lots.find(
        (entry) => entry.id === lot.id,
    ).quantity;
    assert.ok(remaining < lot.quantity);
    const result = operations.advanceInventoryOperation(
        spoiled,
        operation,
        { availablePersonDays: 1, usedPersonDays: 0 },
        1,
    );
    assert.equal(result.complete, true);
    assert.equal(result.inventories[tileId].food[grain], remaining);
    assert.equal(
        inventory.totalFood(result.inventories)[grain],
        inventory.totalFood(spoiled)[grain],
    );
});

test("container hauling charges its current contents instead of the earlier empty quote", () => {
    const scenario = createCaravanScenario(123);
    const tileId = scenario.settlementTileId;
    const source = scenario.tiles.find((tile) => tile.id === tileId);
    const target = scenario.tiles.find(
        (tile) =>
            tile.terrain !== "river" &&
            Math.abs(tile.x - source.x) + Math.abs(tile.y - source.y) === 1,
    );
    const state = createFarmstead(scenario);
    const work = operations.orderInventoryOperation(
        state.work,
        state.inventories,
        scenario,
        {
            action: "move",
            tileId,
            toTileId: target.id,
            containerId: "initial-bulk-sack",
        },
    );
    const operation = work.jobs.at(-1).inventoryOperation;
    const emptyQuote = operation.process.work.requiredPersonDays;
    const lot = state.inventories[tileId].lots.find(
        (entry) => entry.goodId === grain,
    );
    const loaded = containers.relocateLot(
        state.inventories,
        tileId,
        lot.id,
        8 * quantum,
        "initial-bulk-sack",
    );
    const partial = operations.advanceInventoryOperation(
        loaded,
        operation,
        { availablePersonDays: emptyQuote, usedPersonDays: 0 },
        emptyQuote,
    );
    assert.equal(partial.complete, false);
    assert.equal(partial.inventories, loaded);
    assert.ok(partial.operation.process.work.requiredPersonDays > emptyQuote);
    const finished = operations.advanceInventoryOperation(
        loaded,
        partial.operation,
        {
            availablePersonDays: 1,
            usedPersonDays: partial.budget.usedPersonDays,
        },
        1,
    );
    assert.equal(finished.complete, true);
    assert.equal(
        finished.inventories[target.id].containers[0].id,
        "initial-bulk-sack",
    );
});

test("snapshot writes cannot bypass container capacity", () => {
    let stocks = fixture();
    const lot = stocks.a.lots[0];
    stocks = containers.relocateLot(stocks, "a", lot.id, 8 * quantum, "sack");
    const before = structuredClone(stocks);
    assert.throws(
        () =>
            inventory.setCellInventory(stocks, "a", {
                ...stocks.a,
                containers: stocks.a.containers.map((container) => ({
                    ...container,
                    definition: { ...container.definition, payloadKg: 0 },
                })),
            }),
        /capacity/,
    );
    assert.deepEqual(stocks, before);
});

test("mobile meals respect lot reservations and preserve the remaining grain", () => {
    const scenario = createCaravanScenario(123);
    const tileId = scenario.settlementTileId;
    const initial = createFarmstead(scenario);
    const inventories = inventory.setCellInventory(
        initial.inventories,
        tileId,
        {
            ...initial.inventories[tileId],
            food: { [grain]: 10 * quantum },
        },
    );
    const lot = inventories[tileId].lots.find(
        (entry) => entry.goodId === grain,
    );
    const state = applyCommand({ ...initial, inventories }, scenario, {
        type: "reserve-lot",
        tileId,
        lotId: lot.id,
        owner: "seed-test",
        quantity: 8 * quantum,
    });
    const forecast = previewWeek(state, scenario);
    const next = applyCommand(state, scenario, { type: "advance-week" });
    const consumed = forecast.lines.find(
        (line) => line.goodId === grain,
    )?.consumed;
    assert.equal(consumed, 2 * quantum);
    for (const stocks of [forecast.inventories, next.inventories]) {
        const cell = stocks[tileId];
        assert.equal(cell.food[grain], 8 * quantum);
        assert.equal(inventory.availableCellFood(cell)[grain] ?? 0, 0);
        assert.equal(
            cell.lots.find((entry) => entry.id === lot.id).reservations[
                "seed-test"
            ],
            8 * quantum,
        );
    }
});
