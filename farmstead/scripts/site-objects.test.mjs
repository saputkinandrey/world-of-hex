import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const base = "../tmp/commonjs/farmstead/src/";
const { createSettlerScenario } = require(base + "scenarios/settlers.js");
const { createFarmstead, previewWeek } = require(base + "simulation.js");
const { getHousingStatus } = require(base + "housing.js");
const { getFoodStore } = require(base + "agriculture.js");
const { cellFoodStore } = require(base + "local-food-storage.js");
const { BUILDABLE_SPACE_ID } = require(base + "physical-entities.js");

test("the starting caravan is an ordinary placed object with local storage and seasonal shelter", () => {
    const scenario = createSettlerScenario(5);
    const state = createFarmstead(scenario);
    assert.equal(scenario.caravan, undefined);
    assert.equal(state.sites.length, 1);
    const object = state.sites[0];
    assert.equal(object.tileId, scenario.settlementTileId);
    assert.equal(object.artId, "caravan");
    assert.equal(
        object.capabilities.housingCapacity,
        scenario.residents.length,
    );
    assert.equal(
        state.inventories[object.tileId].naturalResources[BUILDABLE_SPACE_ID],
        10000,
    );
    assert.equal(
        getFoodStore(scenario, state.stock, state.sites).capacityKg,
        object.capabilities.foodStorage.capacityKg,
    );
    assert.equal(
        getHousingStatus(scenario, state).seasonalResidents,
        scenario.residents.length,
    );
    const before = structuredClone(state);
    previewWeek(state, scenario);
    assert.deepEqual(state, before);
});

test("capabilities work for arbitrary object kinds and storage follows the object's cell", () => {
    const scenario = createSettlerScenario(5);
    const state = createFarmstead(scenario);
    const destination = scenario.tiles.find(
        (tile) =>
            tile.id !== scenario.settlementTileId && tile.terrain === "meadow",
    ).id;
    const site = {
        ...state.sites[0],
        id: "test-shelter",
        kind: "portable-shelter",
        tileId: destination,
        artId: undefined,
    };
    const sites = [site];
    assert.equal(
        cellFoodStore(scenario, sites, destination, {}).capacityKg,
        site.capabilities.foodStorage.capacityKg,
    );
    assert.equal(
        cellFoodStore(scenario, sites, scenario.settlementTileId, {})
            .capacityKg,
        Infinity,
    );
    assert.equal(
        getHousingStatus(scenario, { ...state, sites }).seasonalResidents,
        scenario.residents.length,
    );
    const winter = {
        ...state,
        sites,
        elapsedDays: site.capabilities.housingSeason.lastWeek * 5,
    };
    assert.equal(
        getHousingStatus(scenario, winter).unshelteredResidents,
        scenario.residents.length,
    );
    assert.equal(getFoodStore(scenario, {}, []).capacityKg, 0);
    assert.equal(
        getHousingStatus(scenario, { ...state, sites: [] })
            .unshelteredResidents,
        scenario.residents.length,
    );
});

test("permanent and seasonal object capacities compose without allocating residents twice", () => {
    const scenario = createSettlerScenario(5);
    const state = createFarmstead(scenario);
    const sites = [
        { ...state.sites[0], capabilities: { housingCapacity: 3 } },
        {
            ...state.sites[0],
            id: "seasonal",
            capabilities: {
                housingCapacity: 4,
                housingSeason: { firstWeek: 4, lastWeek: 13 },
            },
        },
    ];
    const warm = getHousingStatus(scenario, { ...state, sites });
    assert.equal(warm.permanentResidents, 3);
    assert.equal(
        warm.seasonalResidents,
        Math.min(4, scenario.residents.length - 3),
    );
    assert.equal(
        warm.permanentResidents +
            warm.seasonalResidents +
            warm.unshelteredResidents,
        scenario.residents.length,
    );
    const winter = getHousingStatus(scenario, {
        ...state,
        sites,
        elapsedDays: 13 * 5,
    });
    assert.equal(winter.permanentResidents, 3);
    assert.equal(winter.seasonalResidents, 0);
});

test("invalid object storage cannot introduce a fictitious capacity", () => {
    const scenario = createSettlerScenario(5);
    const bad = {
        ...scenario.sites[0],
        capabilities: {
            foodStorage: { capacityKg: NaN, monthlyLossRate: 0.01 },
        },
    };
    assert.throws(
        () => getFoodStore(scenario, {}, [bad]),
        /Invalid food storage capability/,
    );
});
