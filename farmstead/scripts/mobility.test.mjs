import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createCaravanScenario } from "./fixtures/caravan-scenario.mjs";
const require = createRequire(import.meta.url);
const { DAYS_PER_WEEK } = require("@wohex/domain-data/economy");
const m = require("../tmp/commonjs/farmstead/src/mobility.js");
const {
    createFarmstead,
    applyCommand,
    previewWeek,
} = require("../tmp/commonjs/farmstead/src/simulation.js");
const {
    createMobileLabour,
} = require("../tmp/commonjs/farmstead/src/mobile-labour.js");
const profile = {
    basicMove: 5,
    basicLiftKg: 10,
    loadKg: 0,
    conditionFactor: 1,
    hikingSucceeded: false,
};
const segment = (terrain = "average", meters = 100000) => ({
    from: m.farmsteadPlace("a"),
    to: m.farmsteadPlace("b"),
    meters,
    terrain,
    weatherFactor: 1,
});
const actor = (id) => ({
    id,
    position: m.farmsteadPlace("a"),
    profile,
    journey: null,
    spentDays: 0,
    travelledMeters: 0,
});
test("B17 and B351: load, condition, terrain and successful Hiking affect independent movement", () => {
    assert.equal(m.effectiveMove({ ...profile, loadKg: 20 }), 4);
    assert.equal(m.effectiveMove({ ...profile, loadKg: 101 }), 0);
    const rate = m.segmentMetersPerDay(profile, segment(), "hiking");
    assert.equal(rate, 5 * 10 * 1609.344);
    assert.equal(
        m.segmentMetersPerDay({ ...profile, loadKg: 20 }, segment(), "hiking") /
            rate,
        0.8,
    );
    assert.equal(
        m.segmentMetersPerDay(profile, segment("bad"), "hiking") / rate,
        0.5,
    );
    assert.equal(
        m.segmentMetersPerDay(
            { ...profile, conditionFactor: 0.5 },
            segment(),
            "hiking",
        ) / rate,
        0.5,
    );
    assert.equal(
        m.segmentMetersPerDay(
            { ...profile, hikingSucceeded: true },
            segment(),
            "hiking",
        ) / rate,
        1.2,
    );
    assert.equal(
        m.segmentMetersPerDay(profile, segment(), "local"),
        5 * 0.9144 * 86400,
    );
});
test("movement crosses terrain boundaries; pause retains position and costs; animal travels independently", () => {
    const first = segment("average", 1000),
        second = {
            ...segment("bad", 100000),
            from: m.farmsteadPlace("b"),
            to: m.farmsteadPlace("c"),
        };
    let state = m.startJourney(
        { actors: [actor("resident"), actor("animal")] },
        "animal",
        {
            id: "trip",
            segments: [first, second],
            mode: "hiking",
            paused: false,
        },
    );
    const moved = m.advanceActor(m.mobileActor(state, "animal"), 0.05);
    assert.equal(moved.position.segmentIndex, 1);
    const expected =
        (0.05 - 1000 / (5 * 10 * 1609.344)) * (5 * 10 * 1609.344 * 0.5);
    assert.ok(Math.abs(moved.position.progressMeters - expected) < 1e-6);
    state = m.replaceActor(state, moved);
    state = m.pauseJourney(state, "animal", true);
    assert.deepEqual(
        m.advanceActor(m.mobileActor(state, "animal"), 1),
        m.mobileActor(state, "animal"),
    );
    state = m.pauseJourney(state, "animal", false);
    assert.ok(
        m.advanceActor(m.mobileActor(state, "animal"), 1).travelledMeters >
            moved.travelledMeters,
    );
    assert.deepEqual(
        m.consumerLocation(state, "resident"),
        m.farmsteadPlace("a"),
    );
});
test("passenger location follows the transport adapter, without a copied coordinate", () => {
    const passenger = {
        ...actor("passenger"),
        position: { kind: "transport", transportId: "cart" },
    };
    const state = { actors: [passenger] };
    assert.throws(() => m.consumerLocation(state, "passenger"), /adapter/);
    assert.deepEqual(
        m.consumerLocation(state, "passenger", () => m.farmsteadPlace("a")),
        m.farmsteadPlace("a"),
    );
    assert.deepEqual(
        m.consumerLocation(state, "passenger", () => m.farmsteadPlace("b")),
        m.farmsteadPlace("b"),
    );
});
test("same household: one resident stays, one travels; daily meals use accessible stores exactly once", () => {
    const base = createCaravanScenario(5);
    const family = base.households.find(
        (f) =>
            base.residents.filter(
                (r) => r.householdId === f.id && r.ageBandId === "adults",
            ).length >= 2,
    );
    const residents = base.residents
        .filter((r) => r.householdId === family.id && r.ageBandId === "adults")
        .slice(0, 2);
    const scenario = { ...base, residents };
    let state = createFarmstead(scenario);
    const away = scenario.tiles.find(
        (t) => t.id !== scenario.settlementTileId && t.terrain !== "river",
    );
    const traveller = state.mobility.actors[1];
    state = {
        ...state,
        mobility: m.replaceActor(state.mobility, {
            ...traveller,
            profile: { ...traveller.profile, basicMove: 1 },
        }),
    };
    state = applyCommand(state, scenario, {
        type: "move-actor",
        actorId: traveller.id,
        destination: away.id,
        mode: "hiking",
    });
    const forecast = previewWeek(state, scenario);
    const home = forecast.residents.find(
        (r) => r.residentId === residents[0].id,
    );
    const moving = forecast.residents.find(
        (r) => r.residentId === residents[1].id,
    );
    assert.ok(home.days[0].supplied.water > 0);
    assert.equal(moving.days[0].supplied.water, 0);
    assert.equal(home.days.length, DAYS_PER_WEEK);
    assert.equal(moving.days.length, DAYS_PER_WEEK);
    const next = applyCommand(state, scenario, { type: "advance-week" });
    assert.deepEqual(next.journal[0].residents, forecast.residents);
    assert.deepEqual(
        m.consumerLocation(next.mobility, residents[0].id),
        m.farmsteadPlace(scenario.settlementTileId),
    );
    assert.equal(next.elapsedDays, state.elapsedDays + DAYS_PER_WEEK);
});
test("individual labour ledger excludes travellers and cannot spend a worker twice", () => {
    const base = createCaravanScenario(5),
        resident = base.residents.find((r) => r.ageBandId === "adults");
    const scenario = { ...base, residents: [resident] };
    const state = createFarmstead(scenario),
        tile = scenario.settlementTileId;
    const ledger = createMobileLabour(scenario, state.mobility);
    const first = ledger.allocate(tile, 7);
    assert.equal(first.productive, DAYS_PER_WEEK);
    first.commit(DAYS_PER_WEEK);
    assert.equal(ledger.allocate(tile, 7).productive, 0);
    const travelling = {
        ...state.mobility.actors[0],
        position: {
            kind: "route",
            spaceId: "farmstead",
            routeId: "r",
            segmentIndex: 0,
            progressMeters: 0,
        },
    };
    assert.equal(
        createMobileLabour(scenario, { actors: [travelling] }).allocate(tile, 7)
            .productive,
        0,
    );
});

test("arrival releases the exact remaining interval; contiguous work does not repeat a commute", () => {
    const base = createCaravanScenario(5),
        resident = base.residents.find((r) => r.ageBandId === "adults");
    const scenario = { ...base, residents: [resident] },
        state = createFarmstead(scenario);
    const home = scenario.settlementTileId;
    const ledger = createMobileLabour(
        scenario,
        state.mobility,
        new Map([[resident.id, 0.5]]),
    );
    const part = ledger.allocate(home, 10);
    assert.equal(part.productive, DAYS_PER_WEEK - 0.5);
    part.commit(part.productive);
    assert.equal(ledger.allocate(home, 10).productive, 0);
    const destination = m
        .farmsteadRoute(
            scenario,
            home,
            scenario.tiles.find((t) => t.id !== home && t.terrain !== "river")
                .id,
        )
        .at(-1).to.placeId;
    const travelLedger = createMobileLabour(scenario, state.mobility);
    const first = travelLedger.allocate(
        destination,
        1 + travelLedger.overhead(destination),
    );
    assert.ok(first.commit(first.productive) > 0);
    const second = travelLedger.allocate(destination, 1);
    assert.equal(second.commit(second.productive), 0);
});

test("aggregate hauling uses the assigned actor's loaded Move and conserves stock", () => {
    const {
        createHaulOrder,
        advanceHauling,
    } = require("../tmp/commonjs/farmstead/src/hauling.js");
    const {
        haulingWorkRate,
    } = require("../tmp/commonjs/farmstead/src/hauling-mobility.js");
    const {
        changeResource,
        cellInventory,
    } = require("../tmp/commonjs/farmstead/src/cell-inventory.js");
    const { TIMBER_ID } = require("../tmp/commonjs/farmstead/src/materials.js");
    const scenario = createCaravanScenario(5),
        state = createFarmstead(scenario);
    const from = scenario.settlementTileId,
        to = scenario.tiles[0].id;
    const order = createHaulOrder(
        { fromTileId: from, toTileId: to, goodId: TIMBER_ID, quantity: 100 },
        scenario,
        1,
    );
    const light = { ...state.mobility.actors[0], profile };
    const heavy = { ...light, profile: { ...profile, loadKg: 30 } };
    const lightRate = haulingWorkRate(light, order, scenario),
        heavyRate = haulingWorkRate(heavy, order, scenario);
    assert.ok(lightRate > heavyRate && heavyRate > 0);
    assert.equal(
        haulingWorkRate(
            { ...light, profile: { ...profile, loadKg: 101 } },
            order,
            scenario,
        ),
        0,
    );
    const inventories = changeResource(state.inventories, from, TIMBER_ID, 100);
    const run = (rate) =>
        advanceHauling({
            hauling: { orders: [order] },
            inventories,
            scenario,
            sites: state.sites,
            // Long enough to tell the rates apart despite whole 20 kg loads.
            budget: { availablePersonDays: 0.5, usedPersonDays: 0 },
            labourLimit: 0.5,
            workRate: rate,
        });
    const fast = run(lightRate),
        slow = run(heavyRate);
    assert.ok(fast.movedKg > slow.movedKg);
    for (const result of [fast, slow]) {
        assert.ok(result.budget.usedPersonDays <= 0.5 + 1e-9);
        assert.ok(
            Math.abs(
                (cellInventory(result.inventories, from).materials[TIMBER_ID] ??
                    0) +
                    (cellInventory(result.inventories, to).materials[
                        TIMBER_ID
                    ] ?? 0) -
                    100,
            ) < 1e-8,
        );
    }
});
