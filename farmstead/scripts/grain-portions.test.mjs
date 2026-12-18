import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const base = "../tmp/commonjs/farmstead/src/";
const { physicalEntity, STANDING_GRAIN_ID, SOWN_SEED_ID } = require(
    base + "physical-entities.js",
);
const { getGoodMassKg } = require(base + "catalog.js");
const { levktry } = require(base + "scenarios/levktry.js");
const { createFarmstead, applyCommand } = require(base + "simulation.js");
const { calculateGrainRation, dailyGrainLimitUnits } = require(
    base + "grain-ration.js",
);
const { allocateRations } = require(base + "ration-allocation.js");
const { setCellInventory, cellInventory, transferResource } = require(
    base + "cell-inventory.js",
);
const { transformCell } = require(base + "process-runtime.js");
const { applyFoodStorageLoss } = require("@wohex/domain-data/economy");
const id = levktry.crop.goodId;
const mass = getGoodMassKg(id);
const step = physicalEntity(id).quantityStep;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const store = {
    capacityKg: 12000,
    monthlyLossRate: 0.01,
    daysPerMonth: 15,
    massKgPerUnit: { [id]: mass },
    quantitySteps: { [id]: step },
};

test("grain stock and personal menus accept quarters and reject arbitrary fractions", () => {
    close(step * mass, 0.15625);
    const state = createFarmstead(levktry);
    assert.throws(
        () =>
            setCellInventory(state.inventories, "test", {
                food: { [id]: step / 2 },
                materials: {},
                naturalResources: {},
            }),
        /whole portions/,
    );
    assert.throws(
        () =>
            createFarmstead({
                ...levktry,
                initialStock: { ...levktry.initialStock, [id]: step / 2 },
            }),
        /whole portions/,
    );
    const command = {
        type: "set-ration",
        residentId: state.diets[0].residentId,
        goodId: id,
    };
    for (const count of [1, 2, 3, 4]) {
        const next = applyCommand(state, levktry, {
            ...command,
            dailyQuantity: count * step,
        });
        close(
            next.diets[0].ration.find((line) => line.goodId === id)
                .dailyQuantity,
            count * step,
        );
    }
    assert.throws(
        () =>
            applyCommand(state, levktry, {
                ...command,
                dailyQuantity: step / 2,
            }),
        /whole portions/,
    );
    assert.throws(
        () =>
            applyCommand(state, levktry, {
                ...command,
                dailyQuantity: 5 * step,
            }),
        /1 хойник/,
    );
});

test("automatic daily grain rounds nutrients to quarters while respecting mass and historical ceilings", () => {
    const { getFood } = require(base + "catalog.js");
    const profile = getFood(id).profile;
    const input = {
        grainId: id,
        ration: [{ goodId: id, dailyQuantity: 0 }],
        stock: {},
        required: {
            protein: 1.6 * step * profile.proteinRating,
            energy: 1.6 * step * profile.energyRating,
            water: 0,
            taste: 0,
            weightLbs: 3,
        },
    };
    close(calculateGrainRation(input)[0].dailyQuantity, 2 * step);
    close(
        calculateGrainRation({
            ...input,
            required: {
                ...input.required,
                weightLbs: 1.2 * step * profile.weightPerUnitLbs,
            },
        })[0].dailyQuantity,
        step,
    );
    close(
        calculateGrainRation({
            ...input,
            required: { ...input.required, protein: 10000, energy: 10000 },
        })[0].dailyQuantity,
        dailyGrainLimitUnits(id),
    );
});

test("scarce grain is apportioned in whole quarters without roster-order bias", () => {
    const requests = ["a", "b"].map((residentId) => ({
        residentId,
        ration: [{ goodId: id, dailyQuantity: 4 * step }],
    }));
    const stock = { [id]: 3 * step };
    const allocated = allocateRations(stock, requests);
    close(allocated.get("a")[id], 2 * step);
    close(allocated.get("b")[id], step);
    assert.deepEqual(
        [...allocateRations(stock, [...requests].reverse())].sort(),
        [...allocated].sort(),
    );
});

test("quantized spoilage preserves fractional progress and is independent of time partition", () => {
    const stock = { [id]: 1000 / mass };
    const month = applyFoodStorageLoss(stock, store, 15);
    close(month.stock[id] * mass, 990);
    let split = { stock, progress: {} };
    let removed = 0;
    for (let day = 0; day < 15; day++) {
        split = applyFoodStorageLoss(split.stock, store, 1, split.progress);
        for (const loss of split.losses) {
            close(loss.quantity / step, Math.round(loss.quantity / step));
            removed += loss.quantity;
        }
    }
    close(split.stock[id], month.stock[id]);
    close(split.progress[id] ?? 0, month.progress[id] ?? 0);
    close(split.stock[id] + removed, stock[id]);
    const small = applyFoodStorageLoss({ [id]: 4 * step }, store, 1);
    assert.equal(small.losses.length, 0);
    assert.ok(small.progress[id] > 0);
    const later = applyFoodStorageLoss(small.stock, store, 500, small.progress);
    assert.ok(later.losses[0].quantity >= step);
});

test("hauling carries spoilage progress with the grain instead of resetting its age", () => {
    const inventories = setCellInventory({}, "source", {
        food: { [id]: 4 * step },
        materials: {},
        naturalResources: {},
        storageLossProgress: { [id]: step / 2 },
    });
    const after = transferResource(inventories, "source", "target", id, step);
    close(cellInventory(after, "source").food[id], 3 * step);
    close(cellInventory(after, "target").food[id], step);
    close(
        cellInventory(after, "source").storageLossProgress[id],
        (3 * step) / 8,
    );
    close(cellInventory(after, "target").storageLossProgress[id], step / 8);
});

test("the common process retains incomplete grain output until a whole quarter is ready", () => {
    let inventories = setCellInventory({}, "field", {
        food: {},
        materials: {},
        naturalResources: { [SOWN_SEED_ID]: 0.2 },
    });
    const input = {
        id: "thresh-test",
        tileId: "field",
        inputs: [{ entity: physicalEntity(SOWN_SEED_ID), quantity: 0.1 }],
        outputs: [{ entity: physicalEntity(id), quantity: 0.1 / mass }],
    };
    inventories = transformCell({ ...input, inventories });
    close(cellInventory(inventories, "field").food[id] ?? 0, 0);
    inventories = transformCell({ ...input, inventories });
    const cell = cellInventory(inventories, "field");
    close(cell.food[id] * mass, 0.15625);
    close(cell.naturalResources[`pending-material:${id}`] * mass, 0.04375);
    close(cell.naturalResources[SOWN_SEED_ID], 0);
});
