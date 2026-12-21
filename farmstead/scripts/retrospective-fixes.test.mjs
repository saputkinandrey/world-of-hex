import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import {
    createCaravanScenario,
    caravanSelection,
} from "./fixtures/caravan-scenario.mjs";
const require = createRequire(import.meta.url);
const base = "../tmp/commonjs/farmstead/src/";
const core = require("@wohex/domain-data/economy");
const {
    createFarmstead,
    applyCommand,
    previewWeek,
    projectFarmsteadState,
} = require(base + "simulation.js");
const { SimulationSession } = require(base + "simulation-session.js");
const { ObservableValue, derivedValue } = require(base + "observable.js");
const { snapshotUpdate, mergeSnapshot } = require(base + "snapshot-update.js");
const { cellInventory, changeResource } = require(base + "cell-inventory.js");
const { TIMBER_ID } = require(base + "materials.js");
const { effectivePriority } = require(base + "work-jobs.js");
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
test("help observes only values named by the selected Markdown article", () => {
    const help = require("../tmp/commonjs/farmstead/components/help-content.js");
    const staticArticle = {
        id: "static",
        title: "Static",
        markdown: "# Static article",
    };
    const unreadableScenario = new Proxy(
        {},
        {
            get() {
                throw new Error("Static help read the simulation");
            },
        },
    );
    assert.deepEqual(
        help.selectHelpValues(
            help.helpValueNames(staticArticle),
            unreadableScenario,
        ),
        {},
    );
    const article = {
        id: "start",
        title: "Start",
        markdown: "Families: {{householdCount}}",
    };
    const scenario = createCaravanScenario(5);
    const names = help.helpValueNames(article);
    const before = help.selectHelpValues(names, scenario);
    const terrainChange = help.selectHelpValues(names, {
        ...scenario,
        tiles: [...scenario.tiles],
        fields: [],
    });
    assert.ok(help.sameHelpValues(before, terrainChange));
    const populationChange = help.selectHelpValues(names, {
        ...scenario,
        households: [...scenario.households, scenario.households[0]],
    });
    assert.ok(!help.sameHelpValues(before, populationChange));
    assert.notEqual(
        help.resolveHelpArticle(article, before),
        help.resolveHelpArticle(article, populationChange),
    );
    assert.throws(
        () => help.selectHelpValues(["unknown"], scenario),
        /Unknown help value/,
    );
});
test("metric display units convert through kilograms without changing physical stock", () => {
    const measures = require(base + "trade-units.js");
    // Metric definitions; liquid conversion preserves the existing prototype density.
    for (const [id, kilograms] of [
        ["kg", 1],
        ["tonne", 1000],
        ["litre", 30 / 36],
    ]) {
        const unit = measures.tradeUnit(id);
        close(measures.tradeMass(1, unit), kilograms);
        close(
            measures.tradeMass(measures.tradeQuantity(123.456, unit), unit),
            123.456,
        );
    }
    assert.deepEqual(
        measures.tradeUnits.map((unit) => unit.id),
        ["kg", "tonne", "litre"],
    );
    assert.equal(measures.baseTradeUnit("research-barley").id, "kg");
    assert.equal(measures.baseTradeUnit("resource-water").id, "litre");
    assert.equal(measures.displayTradeUnit(TIMBER_ID, 999).id, "kg");
    assert.equal(measures.displayTradeUnit(TIMBER_ID, 1000).id, "tonne");
});

test("material work consumes whole 0.5 kg portions and leaves insufficient labour untouched", () => {
    const { physicalEntity } = require(base + "physical-entities.js");
    const { advanceCellProcess } = require(base + "process-runtime.js");
    const { PLANK_ID } = require(base + "materials.js");
    const { changeResource } = require(base + "cell-inventory.js");
    const definition = {
        id: "mina-step",
        name: "mina-step",
        requiredPersonDays: 1,
        minimumProgressPersonDays: 0.25,
        executionMode: "active",
        referenceSkill: 0,
        means: [],
        inputs: [{ entity: physicalEntity(TIMBER_ID), quantity: 5 }],
        outputs: [{ entity: physicalEntity(PLANK_ID), quantity: 5 }],
    };
    const inventories = changeResource({}, "cell", TIMBER_ID, 5);
    const run = (limit) =>
        advanceCellProcess({
            process: core.createProcess(definition),
            inventories,
            tileId: "cell",
            budget: { availablePersonDays: limit, usedPersonDays: 0 },
            labourLimit: limit,
        });
    const stalled = run(0.29);
    close(stalled.budget.usedPersonDays, 0);
    assert.equal(stalled.inventories, inventories);
    const progressed = run(0.3);
    close(progressed.budget.usedPersonDays, 0.3);
    close(
        cellInventory(progressed.inventories, "cell").materials[TIMBER_ID],
        3.5,
    );
    close(
        cellInventory(progressed.inventories, "cell").materials[PLANK_ID],
        1.5,
    );
});
test("fractional material output stays in cell work-in-progress without losing mass", () => {
    const { advanceProduction } = require(base + "production.js");
    const { pendingMaterialId, OFFCUTS_ID } = require(base + "materials.js");
    const { NATURAL_TIMBER_ID } = require(base + "forest-resources.js");
    const scenario = createCaravanScenario(5);
    const tile = scenario.tiles.find((entry) => entry.terrain === "forest");
    tile.quality.forest.timberRecoveryShare = 0.37;
    const initial = createFarmstead(scenario);
    const before = cellInventory(initial.inventories, tile.id);
    const result = advanceProduction({
        goodId: TIMBER_ID,
        tileId: tile.id,
        scenario,
        inventories: initial.inventories,
        budget: { availablePersonDays: 0.25, usedPersonDays: 0 },
        labourLimit: 0.25,
    });
    const after = cellInventory(result.inventories, tile.id);
    const rawMass =
        (before.naturalResources[NATURAL_TIMBER_ID] -
            after.naturalResources[NATURAL_TIMBER_ID]) *
        500;
    const pending = after.naturalResources[pendingMaterialId(OFFCUTS_ID)] ?? 0;
    close(
        after.materials[OFFCUTS_ID] / 0.5,
        Math.round(after.materials[OFFCUTS_ID] / 0.5),
    );
    assert.ok(pending > 0 && pending < 0.5);
    close(
        rawMass,
        after.materials[TIMBER_ID] + after.materials[OFFCUTS_ID] + pending,
    );
    close(result.producedOutput, after.materials[TIMBER_ID]);
});
test("resident identities and professions are stable and match household demographics", () => {
    for (const seed of [5, 19, 398971269]) {
        const scenario = createCaravanScenario(seed);
        assert.deepEqual(
            scenario.residents,
            createCaravanScenario(seed).residents,
        );
        assert.equal(
            new Set(scenario.residents.map((person) => person.id)).size,
            scenario.residents.length,
        );
        for (const family of scenario.households) {
            const people = scenario.residents.filter(
                (person) => person.householdId === family.id,
            );
            for (const [band, count] of Object.entries(family.members))
                assert.equal(
                    people.filter((person) => person.ageBandId === band).length,
                    count,
                );
        }
        for (const person of scenario.residents) {
            assert.ok(person.name.length > 0);
            if (["infants", "children"].includes(person.ageBandId))
                assert.equal(person.profession, null);
            else if (person.ageBandId === "teenagers")
                assert.equal(person.profession, "apprentice");
            else assert.ok(person.profession);
        }
        for (const group of scenario.population)
            assert.equal(
                scenario.residents.filter(
                    (person) => person.ageBandId === group.id,
                ).length,
                group.count,
            );
    }
});
function workforce(scenario, workers) {
    const before = core.summarizePopulation(scenario.population).workforce;
    return {
        ...scenario,
        population: scenario.population.map((group) => ({
            ...group,
            ageBand: {
                ...group.ageBand,
                workforceMultiplier:
                    (group.ageBand.workforceMultiplier * workers) / before,
            },
        })),
    };
}
function oneField(workers) {
    const source = createCaravanScenario(398971269);
    const s = workforce(
        {
            ...source,
            initialRation: [],
            fields: [
                {
                    id: "field",
                    tileId: source.settlementTileId,
                    areaHectares: 0.4,
                },
            ],
        },
        workers,
    );
    const initial = projectFarmsteadState({
        ...createFarmstead(s),
        diets: createFarmstead(s).diets.map((diet) => ({
            ...diet,
            grainMode: "manual",
        })),
    });
    const state = applyCommand(initial, s, { type: "start-sowing" });
    return { s, state };
}
test("minimum work bounds apply to labour, inputs and output capacity without consuming a subminimum portion", () => {
    const process = {
        id: "batch",
        requiredPersonDays: 2.5,
        completedPersonDays: 0,
        requiredInput: 132,
        totalOutput: 1,
        minimumProgressPersonDays: 0.25,
    };
    const run = (limits) =>
        core.performWork({
            process,
            budget: { availablePersonDays: 1, usedPersonDays: 0 },
            labourLimit: 1,
            availableInput: 132,
            outputCapacity: 1,
            ...limits,
        });
    for (const limits of [
        { labourLimit: 0.2 },
        { availableInput: 13 },
        { outputCapacity: 0.09 },
    ]) {
        const result = run(limits);
        close(result.usedPersonDays, 0);
        close(result.consumedInput, 0);
        close(result.producedOutput, 0);
    }
    const result = run({ labourLimit: 0.49 });
    close(result.usedPersonDays, 0.25);
    close(result.producedOutput, 0.1);
    close(result.consumedInput, 13.2);
    const nearBoundary = core.performWork({
        process: {
            ...process,
            requiredPersonDays: 1,
            requiredInput: 1_000_000,
        },
        budget: { availablePersonDays: 1, usedPersonDays: 0 },
        labourLimit: 1,
        availableInput: 249999.999,
        outputCapacity: 1,
    });
    assert.ok(nearBoundary.consumedInput <= 249999.999);
});
test("a field creates dated weekly cohorts, merges same-week work and grows early cohorts independently", () => {
    let { s, state } = oneField(0.1);
    state = applyCommand(state, s, { type: "advance-week" });
    close(core.summarizeFieldCampaign(state.fields).sownAreaHectares, 0.08);
    assert.equal(state.fields.plots[0].cohorts.length, 1);
    assert.equal(state.fields.plots[0].cohorts[0].sownAtWeek, 4);
    for (let i = 0; i < 5; i++)
        state = applyCommand(state, s, { type: "advance-week" });
    const cohorts = state.fields.plots[0].cohorts;
    assert.ok(cohorts.length <= 10);
    assert.equal(cohorts.find((c) => c.sownAtWeek === 4).phase, "ready");
    assert.equal(cohorts.find((c) => c.sownAtWeek === 8).phase, "growing");
    assert.ok(cohorts.every((c) => c.areaHectares >= 0.04 - 1e-8));
    let merged = oneField(0.25);
    merged.state = applyCommand(merged.state, merged.s, {
        type: "advance-week",
    });
    assert.equal(merged.state.fields.plots[0].cohorts.length, 1);
    close(merged.state.fields.plots[0].cohorts[0].areaHectares, 0.2);
});
test("the smallest sowing portion consumes 21 whole choinikes through the cell process", () => {
    const { s, state } = oneField(0.05);
    const forecast = previewWeek(state, s);
    const next = applyCommand(state, s, { type: "advance-week" });
    close(next.journal[0].usedFieldPersonDays, 0.25);
    close(core.summarizeFieldCampaign(next.fields).sownAreaHectares, 0.04);
    close(next.journal[0].seedConsumedKg, 13.125);
    close(
        next.journal[0].seedConsumedKg /
            require(base + "trade-units.js").tradeUnit("choinix").kilograms,
        21,
    );
    close(forecast.seedConsumedKg, next.journal[0].seedConsumedKg);
});
test("insufficient labour creates no cohort and spends no seeds", () => {
    let { s, state } = oneField(0.04);
    state = applyCommand(state, s, { type: "advance-week" });
    close(state.journal[0].seedConsumedKg, 0);
    close(state.journal[0].usedFieldPersonDays, 0);
    assert.equal(state.fields.plots[0].cohorts.length, 0);
});
test("harvest cuts the mature cohort while later cohorts keep growing and cell biomass stays consistent", () => {
    let { s, state } = oneField(0.1);
    for (let i = 0; i < 6; i++)
        state = applyCommand(state, s, { type: "advance-week" });
    state = applyCommand(state, s, { type: "start-harvest" });
    state = applyCommand(state, s, { type: "advance-week" });
    const cohorts = state.fields.plots[0].cohorts;
    assert.ok(cohorts.find((c) => c.sownAtWeek === 4).harvestedKg > 0);
    const late = cohorts.find((c) => c.sownAtWeek === 8);
    assert.equal(late.phase, "growing");
    close(late.harvestedKg, 0);
    const { STANDING_GRAIN_ID } = require(base + "physical-entities.js");
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            STANDING_GRAIN_ID
        ],
        cohorts.reduce((sum, c) => sum + c.biomass.grainKg, 0),
    );
});
test("season end fails only the late cohorts and retains the ripe portion for harvest", () => {
    let { s, state } = oneField(0.1);
    state = projectFarmsteadState({
        ...state,
        elapsedDays: 7 * core.DAYS_PER_WEEK,
    });
    for (let i = 0; i < 7; i++)
        state = applyCommand(state, s, { type: "advance-week" });
    assert.equal(
        state.fields.plots[0].cohorts.find((c) => c.sownAtWeek === 8).phase,
        "ready",
    );
    assert.ok(
        state.fields.plots[0].cohorts
            .filter((c) => c.sownAtWeek > 8)
            .every((c) => c.phase === "failed"),
    );
    state = applyCommand(state, s, { type: "start-harvest" });
    for (let i = 0; i < 3; i++)
        state = applyCommand(state, s, { type: "advance-week" });
    assert.ok(state.fields.plots[0].harvestedKg > 0);
    assert.ok(
        state.fields.plots[0].cohorts
            .filter((c) => c.sownAtWeek > 8)
            .every((c) => c.harvestedKg === 0),
    );
});
test("high-priority delivery claims physical timber before low-priority construction", () => {
    const s = createCaravanScenario(398971269);
    let state = createFarmstead(s);
    state = projectFarmsteadState({
        ...state,
        inventories: changeResource(
            state.inventories,
            s.settlementTileId,
            TIMBER_ID,
            20,
        ),
    });
    state = applyCommand(state, s, {
        type: "start-construction",
        tileId: s.settlementTileId,
        blueprintId: "wooden-house",
    });
    state = applyCommand(state, s, {
        type: "set-work-priority",
        jobId: "build:construction-1",
        priority: 1,
    });
    const to = s.tiles.find(
        (t) => t.terrain === "meadow" && t.id !== s.settlementTileId,
    ).id;
    state = applyCommand(state, s, {
        type: "order-haul",
        request: {
            fromTileId: s.settlementTileId,
            toTileId: to,
            goodId: TIMBER_ID,
            quantity: 20,
        },
    });
    const order = state.hauling.orders.find(
        (o) => !o.constructionId && !o.stockReservationId && !o.consumerJobId,
    );
    state = applyCommand(state, s, {
        type: "set-work-priority",
        jobId: `haul:${order.id}`,
        priority: 3,
    });
    const next = applyCommand(state, s, { type: "advance-week" });
    close(
        next.work.jobs.find((job) => job.id === `haul:${order.id}`)
            .producedOutput,
        20,
    );
});
test("reused on-demand production receives consumer priority and releases it when the consumer is cancelled", () => {
    const s = createCaravanScenario(398971269);
    let state = createFarmstead(s);
    const camp = s.tiles.find((t) => t.id === s.settlementTileId);
    const forest = s.tiles.find(
        (t) => t.terrain === "forest" && t.x === camp.x - 1 && t.y === camp.y,
    );
    state = applyCommand(state, s, {
        type: "select-logging-site",
        tileId: forest.id,
    });
    const provider = state.work.jobs.find((j) => j.kind === "production");
    state = applyCommand(state, s, {
        type: "start-construction",
        tileId: s.settlementTileId,
        blueprintId: "wooden-house",
    });
    state = applyCommand(state, s, {
        type: "set-work-priority",
        jobId: "build:construction-1",
        priority: 3,
    });
    close(
        effectivePriority(state.work.jobs.find((j) => j.id === provider.id)),
        3,
    );
    state = applyCommand(state, s, {
        type: "cancel-construction",
        projectId: "construction-1",
    });
    close(
        effectivePriority(state.work.jobs.find((j) => j.id === provider.id)),
        1.5,
    );
    close(previewWeek(state, s).producedTimberKg, 0);
});
test("observing cached values does not recompute; only changed dependencies publish", () => {
    const a = new ObservableValue(1),
        b = new ObservableValue(3);
    let calculations = 0,
        notices = 0;
    const result = derivedValue([a], () => {
        calculations++;
        return a.getSnapshot() * 2;
    });
    const stop = result.subscribe(() => notices++);
    for (let i = 0; i < 100; i++) close(result.getSnapshot(), 2);
    b.set(4);
    a.set(1);
    assert.equal(calculations, 1);
    assert.equal(notices, 0);
    a.set(2);
    assert.equal(calculations, 2);
    assert.equal(notices, 1);
    stop();
});
test("no-op commands preserve the session snapshot and produce an empty update", () => {
    const session = new SimulationSession();
    const before = session.dispatch({
        type: "new-game",
        seed: 398971269,
        selection: caravanSelection(398971269),
    });
    let notifications = 0;
    const stop = session.subscribe(() => notifications++);
    for (let i = 0; i < 10; i++)
        assert.equal(
            session.dispatch({
                type: "set-grain-mode",
                residentId: before.state.diets[0].residentId,
                mode: "automatic",
            }),
            before,
        );
    assert.equal(session.getSnapshot(), before);
    assert.equal(notifications, 0);
    const delta = snapshotUpdate(before, before);
    assert.equal(mergeSnapshot(before, delta), before);
    const next = session.dispatch({
        type: "set-ration",
        residentId: before.state.diets[0].residentId,
        goodId: "resource-water",
        dailyQuantity: 20,
    });
    assert.equal(next.state.work, before.state.work);
    const transported = mergeSnapshot(
        before,
        structuredClone(snapshotUpdate(before, next)),
    );
    assert.equal(transported.state.inventories, before.state.inventories);
    assert.equal(transported.scenario, before.scenario);
    assert.equal(notifications, 1);
    stop();
});
// 787.5 kg for half a year plus 1575 kg of seed, rounded up to 10 kg.
test("ten families start with 2370 kg, covering sowing and half-year consumption", () => {
    const s = createCaravanScenario(5);
    const { getGoodMassKg } = require(base + "catalog.js");
    close(s.initialStock[s.crop.goodId] * getGoodMassKg(s.crop.goodId), 2370);
});
test("repeating production selection and its configured priority is idempotent", () => {
    const session = new SimulationSession();
    const first = session.dispatch({
        type: "new-game",
        seed: 398971269,
        selection: caravanSelection(398971269),
    });
    const tile = first.scenario.tiles.find((t) => t.terrain === "forest").id;
    const selected = session.dispatch({
        type: "select-logging-site",
        tileId: tile,
    });
    assert.equal(
        session.dispatch({ type: "select-logging-site", tileId: tile }),
        selected,
    );
    const job = selected.state.work.jobs.find((j) => j.kind === "production");
    assert.equal(
        session.dispatch({
            type: "set-work-priority",
            jobId: job.id,
            priority: job.priority,
        }),
        selected,
    );
    assert.equal(
        session.dispatch({ type: "set-logging-active", active: true }),
        selected,
    );
});
test("snapshot transport preserves untouched cells and demographic references", () => {
    const session = new SimulationSession();
    const initial = session.dispatch({
        type: "new-game",
        seed: 398971269,
        selection: caravanSelection(398971269),
    });
    const ui = mergeSnapshot(
        null,
        structuredClone(snapshotUpdate(null, initial)),
    );
    const next = session.dispatch({ type: "advance-week" });
    const delta = snapshotUpdate(initial, next);
    assert.equal(delta.kind, "changes");
    assert.equal(delta.state.inventories, undefined);
    assert.ok(Object.keys(delta.cells).length < 400);
    const untouched = initial.scenario.tiles.find(
        (t) => t.terrain === "forest",
    ).id;
    const merged = mergeSnapshot(ui, structuredClone(delta));
    assert.equal(
        merged.state.inventories[untouched],
        ui.state.inventories[untouched],
    );
    assert.equal(merged.scenario.population, ui.scenario.population);
    assert.deepEqual(merged.state.stock, next.state.stock);
});
test("fulfilled deliveries remain completed after their consumer finishes", () => {
    const s = workforce(createCaravanScenario(398971269), 100);
    const { estimateConstruction } = require(base + "construction.js");
    const { remainingHaulQuantity } = require(base + "hauling.js");
    const tile = s.tiles.find(
        (t) => t.terrain === "forest" && t.x === 6 && t.y === 13,
    ).id;
    let state = createFarmstead(s);
    state = projectFarmsteadState({
        ...state,
        inventories: changeResource(
            state.inventories,
            tile,
            TIMBER_ID,
            estimateConstruction("semi-dugout").woodKg,
        ),
    });
    state = applyCommand(state, s, {
        type: "start-construction",
        tileId: s.settlementTileId,
        blueprintId: "semi-dugout",
    });
    state = applyCommand(state, s, { type: "advance-week" });
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        1,
    );
    state = applyCommand(state, s, { type: "advance-week" });
    const completed = state.hauling.orders.filter(
        (o) => remainingHaulQuantity(o) < 1e-8,
    );
    assert.ok(completed.length > 0);
    for (const order of completed) {
        assert.equal(order.cancelled, false);
        assert.equal(
            state.work.jobs.find((j) => j.id === `haul:${order.id}`).status,
            "completed",
        );
    }
});

const { foodInventoryForecast } = require(base + "inventory-forecast.js");
test("food reservation coverage belongs to its destination, not settlement totals", () => {
    const scenario = createCaravanScenario(5);
    const camp = scenario.tiles.find((t) => t.id === scenario.settlementTileId);
    const remote = scenario.tiles.find(
        (t) => t.x === camp.x + 4 && t.y === camp.y,
    );
    let state = createFarmstead(scenario);
    state = applyCommand(state, scenario, {
        type: "set-stock-reservation",
        request: {
            tileId: remote.id,
            goodId: scenario.crop.goodId,
            quantity:
                10000 /
                require(base + "cell-inventory.js").resourceMassKg(
                    scenario.crop.goodId,
                ),
        },
    });
    const forecast = previewWeek(state, scenario);
    const grain = foodInventoryForecast({ scenario, state, forecast }).find(
        (line) => line.goodId === scenario.crop.goodId,
    );
    assert.ok(grain.remaining > 0);
    close(grain.reservationTarget, 10000);
    close(grain.reserved, 0);
    close(grain.reservationMissing, 10000);
    close(grain.free, grain.remaining);
});
test("food forecast includes produced water and closes every product balance", () => {
    const scenario = createCaravanScenario(5);
    let state = createFarmstead(scenario);
    state = applyCommand(state, scenario, {
        type: "set-stock-reservation",
        request: {
            tileId: scenario.settlementTileId,
            goodId: "resource-water",
            quantity: 1200,
        },
    });
    // Non-food targets must not be interpreted as food definitions.
    state = applyCommand(state, scenario, {
        type: "set-stock-reservation",
        request: {
            tileId: scenario.settlementTileId,
            goodId: TIMBER_ID,
            quantity: 30,
        },
    });
    const forecast = previewWeek(state, scenario);
    const lines = foodInventoryForecast({ scenario, state, forecast });
    const water = lines.find((line) => line.goodId === "resource-water");
    close(water.stored, 0);
    close(water.incoming, 100);
    close(water.remaining, 100);
    close(water.reserved, 100);
    close(water.reservationMissing, 0);
    for (const line of lines) {
        close(line.stored + line.incoming, line.expense + line.remaining);
        close(line.remaining, line.reserved + line.free);
    }
});

test("food forecast does not display floating point residue as production", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
        const scenario = createCaravanScenario(seed);
        const state = createFarmstead(scenario);
        const forecast = previewWeek(state, scenario);
        for (const line of foodInventoryForecast({ scenario, state, forecast }))
            assert.equal(line.incoming, 0, `${seed}: ${line.goodId}`);
    }
});

test("water ration rounds the source volume to one whole chous with consistent physical mass", () => {
    const scenario = createCaravanScenario(5);
    const { resourceMassKg } = require(base + "cell-inventory.js");
    const { tradeUnit } = require(base + "trade-units.js");
    const water = scenario.initialRation.find(
        (line) => line.goodId === "resource-water",
    );
    close(water.dailyQuantity, 30);
    close(water.dailyQuantity * resourceMassKg("resource-water"), 2.5);
    close(water.dailyQuantity * 0.1, tradeUnit("chous").litres);
});

test("grain is capped at one choinix and food mass is a ceiling rather than a need", () => {
    const { calculateGrainRation, dailyGrainLimitUnits } = require(
        base + "grain-ration.js",
    );
    const s = createCaravanScenario(5);
    const state = createFarmstead(s);
    const limit = dailyGrainLimitUnits(s.crop.goodId);
    const hungry = {
        ...s,
        population: s.population.map((group) => ({
            ...group,
            consumer: {
                ...group.consumer,
                targetProtein: 900,
                targetEnergy: 5200,
            },
        })),
    };
    const ration = calculateGrainRation({
        required: require(base + "resident-profile.js").residentNutritionNeeds(
            s.residents.find((resident) => resident.ageBandId === "adults"),
            hungry.population,
        ),
        grainId: s.crop.goodId,
        ration: state.diets.find(
            (diet) =>
                s.residents.find((resident) => resident.id === diet.residentId)
                    .ageBandId === "adults",
        ).ration,
        stock: {},
    });
    close(
        ration.find((line) => line.goodId === s.crop.goodId).dailyQuantity,
        limit,
    );
    assert.throws(
        () =>
            applyCommand(state, s, {
                type: "set-ration",
                residentId: state.diets[0].residentId,
                goodId: s.crop.goodId,
                dailyQuantity: limit * 2,
            }),
        /0,625 кг/,
    );
    const report = previewWeek(state, s);
    close(report.deficit.weightLbs, 0);
    assert.ok(report.deficit.protein > 0);
    const limited = s.population.map((group) => ({
        ...group,
        consumer: { ...group.consumer, targetWeightLbs: 0.5 },
    }));
    const capped = calculateGrainRation({
        required: require(base + "resident-profile.js").residentNutritionNeeds(
            s.residents.find((resident) => resident.ageBandId === "adults"),
            limited,
        ),
        grainId: s.crop.goodId,
        ration: state.diets.find(
            (diet) =>
                s.residents.find((resident) => resident.id === diet.residentId)
                    .ageBandId === "adults",
        ).ration,
        stock: {},
    });
    close(
        capped.find((line) => line.goodId === s.crop.goodId).dailyQuantity,
        limit / 4,
    );
});
