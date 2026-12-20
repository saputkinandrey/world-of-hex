import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const {
    HECTARES_PER_ACRE,
} = require("../tmp/commonjs/farmstead/src/land-units.js");
const {
    summarizePopulation,
    summarizeFieldCampaign,
    performWork,
    consumeRations,
    DAYS_PER_WEEK,
    KILOGRAMS_PER_POUND,
} = require("@wohex/domain-data/economy");
const {
    levktry,
} = require("../tmp/commonjs/farmstead/src/scenarios/levktry.js");
const {
    createFarmstead,
    previewWeek,
    applyCommand,
    getFood,
    JOURNAL_WEEK_LIMIT,
} = require("../tmp/commonjs/farmstead/src/simulation.js");
const { getGoodMassKg } = require("../tmp/commonjs/farmstead/src/catalog.js");
const {
    getFieldPlan,
    getFoodStore,
    fieldStartBlocker,
    currentYear,
    WEEKS_PER_YEAR,
} = require("../tmp/commonjs/farmstead/src/agriculture.js");
const {
    applyFoodStorageLoss,
    storedFoodMassKg,
} = require("@wohex/domain-data/economy");
const {
    workPriorities,
} = require("../tmp/commonjs/farmstead/src/work-jobs.js");

const {
    fieldAreaAcres,
} = require("../tmp/commonjs/farmstead/src/scenarios/levktry-agriculture.js");

function setAllResidentRations(state, scenario, change) {
    return state.diets.reduce(
        (next, diet) =>
            applyCommand(next, scenario, {
                type: "set-ration",
                residentId: diet.residentId,
                ...change,
            }),
        state,
    );
}
function emptyDiets(state) {
    return state.diets.map((diet) => ({
        ...diet,
        grainMode: "manual",
        ration: [],
    }));
}
const grainId = levktry.crop.goodId;
const population = summarizePopulation(levktry.population);
const summary = (state) => summarizeFieldCampaign(state.fields);
const nextWeek = (state, scenario = levktry) =>
    applyCommand(state, scenario, { type: "advance-week" });
const withWorkforce = (scenario, workforce) => ({
    ...scenario,
    population: scenario.population.map((group) => ({
        ...group,
        ageBand: {
            ...group.ageBand,
            workforceMultiplier:
                (group.ageBand.workforceMultiplier * workforce) /
                summarizePopulation(scenario.population).workforce,
        },
    })),
});
// A fixture for cancellation/replanning tests: execute half of one delivery with
// the real actor rate, instead of shrinking every person's productivity below one load.
function withPartialHaul(state, scenario) {
    const {
        advanceHauling,
    } = require("../tmp/commonjs/farmstead/src/hauling.js");
    const {
        haulingWorkRate,
    } = require("../tmp/commonjs/farmstead/src/hauling-mobility.js");
    const order = state.hauling.orders.find((order) => !order.cancelled);
    const actor = state.mobility.actors.find(
        (actor) => actor.profile && haulingWorkRate(actor, order, scenario) > 0,
    );
    const rate = haulingWorkRate(actor, order, scenario);
    const limit = order.work.requiredPersonDays / rate / 2;
    const result = advanceHauling({
        hauling: { orders: [order] },
        scenario,
        sites: state.sites,
        inventories: state.inventories,
        budget: { availablePersonDays: limit, usedPersonDays: 0 },
        labourLimit: limit,
        workRate: rate,
    });
    const output =
        order.work.totalOutput -
        remainingHaulQuantity(result.hauling.orders[0]);
    return projectFarmsteadState({
        ...state,
        inventories: result.inventories,
        hauling: {
            orders: state.hauling.orders.map((entry) =>
                entry.id === order.id ? result.hauling.orders[0] : entry,
            ),
        },
        work: {
            ...state.work,
            jobs: state.work.jobs.map((job) =>
                job.id === `haul:${order.id}`
                    ? {
                          ...job,
                          usedPersonDays:
                              job.usedPersonDays + result.budget.usedPersonDays,
                          producedOutput: output,
                      }
                    : job,
            ),
        },
    });
}
const close = (actual, expected) =>
    assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

const {
    projectFarmsteadState,
} = require("../tmp/commonjs/farmstead/src/simulation.js");
const {
    cellInventory,
    setCellInventory,
    changeResource,
} = require("../tmp/commonjs/farmstead/src/cell-inventory.js");
const {
    BUILDABLE_SPACE_ID,
    FIELD_SPACE_ID,
    PREPARED_FIELD_SPACE_ID,
} = require("../tmp/commonjs/farmstead/src/physical-entities.js");
const acreSquareMeters = HECTARES_PER_ACRE * 10000;
function assertFieldSpaceReleased(before, after, tileId) {
    const {
        pendingMaterialId,
    } = require("../tmp/commonjs/farmstead/src/materials.js");
    const expected = structuredClone(before.inventories);
    const resources = expected[tileId].naturalResources;
    resources[BUILDABLE_SPACE_ID] += resources[FIELD_SPACE_ID];
    resources[FIELD_SPACE_ID] = 0;
    const ids = new Set(
        before.territory.fields
            .filter((field) => field.tileId === tileId)
            .map((field) => field.id),
    );
    for (const plot of before.fields.plots.filter((plot) =>
        ids.has(plot.fieldId),
    ))
        for (const [id, value] of [
            ["sown-barley-kg", plot.biomass.seedKg],
            ["standing-barley-kg", plot.biomass.grainKg],
            ["standing-straw-dry-kg", plot.biomass.strawKg],
        ]) {
            if (value > 0)
                resources[id] = Math.max(0, (resources[id] ?? 0) - value);
            delete resources[pendingMaterialId(id, plot.fieldId)];
        }
    assert.deepEqual(after.inventories, expected);
}
// Old fixtures use canonical catalogue units. Convert test piles explicitly to
// whole physical portions; invalid quantities are tested directly at the API.
const grainStep =
    require("../tmp/commonjs/farmstead/src/physical-entities.js").physicalEntity(
        grainId,
    ).quantityStep;
const wholeGrain = (quantity) =>
    Math.floor(quantity / grainStep + 1e-8) * grainStep;
// Fixtures place resources explicitly; runtime processes never use total stock.
const withFoodStock = (state, stock, tileId = levktry.settlementTileId) => {
    let inventories = state.inventories;
    for (const [id, cell] of Object.entries(state.inventories))
        inventories = setCellInventory(inventories, id, {
            ...cell,
            food: {},
            storageLossProgress: {},
        });
    inventories = setCellInventory(inventories, tileId, {
        ...cellInventory(inventories, tileId),
        food: Object.fromEntries(
            Object.entries(stock).map(([id, quantity]) => {
                const step =
                    require("../tmp/commonjs/farmstead/src/physical-entities.js").resourceQuantityStep(
                        id,
                    );
                return [
                    id,
                    step === undefined
                        ? quantity
                        : Math.floor(quantity / step + 1e-8) * step,
                ];
            }),
        ),
        storageLossProgress: {},
    });
    return projectFarmsteadState({ ...state, inventories });
};
const withMaterials = (
    state,
    materials,
    tileId = createSettlerScenario(398971269).settlementTileId,
) =>
    projectFarmsteadState({
        ...state,
        inventories: setCellInventory(state.inventories, tileId, {
            ...cellInventory(state.inventories, tileId),
            materials,
        }),
    });
const supplyFields = (state, scenario = levktry) => {
    let inventories = state.inventories;
    for (const field of scenario.fields) {
        const units =
            ((field.areaHectares * scenario.crop.seedKgPerHectare) /
                getGoodMassKg(scenario.crop.goodId)) *
            1.1;
        inventories = changeResource(
            inventories,
            scenario.settlementTileId,
            scenario.crop.goodId,
            -units,
        );
        inventories = changeResource(
            inventories,
            field.tileId,
            scenario.crop.goodId,
            units,
        );
    }
    return projectFarmsteadState({ ...state, inventories });
};

test("Levktry preserves the source snapshot, age coefficients and aggregate food needs", () => {
    assert.equal(population.residents, 69);
    close(population.workforce, 14.25);
    close(population.consumptionEquivalent, 29.6);
    close(population.dailyNeed.protein, 266.4);
    close(population.dailyNeed.energy, 1539.2);
    close(population.dailyNeed.water, 799.2);
    close(population.dailyNeed.weightLbs, 88.8);
    close(population.dailyNeed.taste, 3);
});

test("scenario houses contain exactly the population, and the settlement occupies the map centre", () => {
    for (const group of levktry.population) {
        assert.equal(
            levktry.households.reduce(
                (sum, household) => sum + (household.members[group.id] ?? 0),
                0,
            ),
            group.count,
        );
    }
    assert.equal(
        new Set(levktry.tiles.map((tile) => tile.id)).size,
        levktry.tiles.length,
    );
    assert.equal(levktry.tiles.length, levktry.mapWidth * levktry.mapHeight);
    const center = levktry.tiles.filter(
        (tile) => tile.terrain === "settlement",
    );
    assert.equal(center.length, 1);
    assert.equal(center[0].x, Math.floor(levktry.mapWidth / 2));
    assert.equal(center[0].y, Math.floor(levktry.mapHeight / 2));
    assert.equal(
        levktry.sites
            .filter((site) => site.kind === "house")
            .reduce((sum, site) => sum + site.capabilities.housingCapacity, 0),
        population.residents,
    );
});

test("preview is pure; one week spends actual goods exactly once and advances the shared calendar", () => {
    const initial = createFarmstead(levktry);
    const before = structuredClone(initial);
    const forecast = previewWeek(initial, levktry);
    assert.deepEqual(initial, before);
    const after = nextWeek(initial);
    assert.equal(after.elapsedDays, DAYS_PER_WEEK);
    assert.equal(DAYS_PER_WEEK, 5);
    assert.deepEqual(after.stock, forecast.stock);
    close(
        after.journal[0].lines.find((line) => line.goodId === grainId)
            .consumed * getGoodMassKg(grainId),
        31 * 2 * 0.15625 * DAYS_PER_WEEK,
    );
    close(
        after.stock["resource-water"],
        initial.stock["resource-water"] -
            30 * population.consumptionEquivalent * DAYS_PER_WEEK,
    );
    for (const line of after.journal[0].lines)
        close(
            before.stock[line.goodId] - after.stock[line.goodId],
            line.consumed +
                (after.journal[0].storageLosses.find(
                    (loss) => loss.goodId === line.goodId,
                )?.quantity ?? 0),
        );
    close(after.journal[0].deficit.weightLbs, 0);
    // Quarter-choinix portions cover protein; energy shortfalls remain visible.
    close(after.journal[0].deficit.protein, 0);
    assert.ok(after.journal[0].deficit.energy > 0);
    for (const key of ["water", "taste"])
        close(after.journal[0].deficit[key], 0);
    assert.deepEqual(initial, before);
});

test("depleted stores never go negative, and consumption plus spoilage reconciles the original stock", () => {
    let state = createFarmstead(levktry);
    const spent = {};
    for (let week = 0; week < 50; week += 1) {
        state = nextWeek(state);
        for (const line of state.journal[0].lines)
            spent[line.goodId] = (spent[line.goodId] ?? 0) + line.consumed;
        for (const loss of state.journal[0].storageLosses)
            spent[loss.goodId] = (spent[loss.goodId] ?? 0) + loss.quantity;
        assert.ok(
            Object.values(state.stock).every((quantity) => quantity >= 0),
        );
    }
    assert.ok(Object.values(state.stock).every((quantity) => quantity === 0));
    assert.ok(state.journal[0].lines.every((line) => line.consumed === 0));
    close(
        state.journal[0].deficit.energy,
        population.dailyNeed.energy * DAYS_PER_WEEK,
    );
    for (const [id, quantity] of Object.entries(levktry.initialStock))
        close(spent[id], quantity);
});

test("changing the water ration changes hydration, stores and the actual result", () => {
    const initial = createFarmstead(levktry);
    const changed = setAllResidentRations(initial, levktry, {
        goodId: "resource-water",
        dailyQuantity: 0,
    });
    const after = nextWeek(changed);
    const baseline = nextWeek(initial);
    assert.equal(
        after.stock["resource-water"],
        initial.stock["resource-water"],
    );
    assert.ok(after.journal[0].deficit.water > 0);
    close(baseline.journal[0].deficit.water, 0);
    assert.notDeepEqual(after.stock, baseline.stock);
    assert.equal(
        levktry.initialRation.find((line) => line.goodId === "resource-water")
            .dailyQuantity,
        30,
    );
});

test("an empty menu advances time, consumes nothing and exposes all unmet needs", () => {
    let state = createFarmstead(levktry);
    for (const line of levktry.initialRation)
        state = setAllResidentRations(state, levktry, {
            goodId: line.goodId,
            dailyQuantity: 0,
        });
    const after = nextWeek(state);
    for (const [id, quantity] of Object.entries(state.stock)) {
        if (id !== "resource-water") assert.ok(after.stock[id] < quantity);
        else close(after.stock[id], quantity);
    }
    assert.ok(
        Object.values(after.journal[0].supplied).every((value) => value === 0),
    );
    assert.ok(
        Object.entries(after.journal[0].deficit).every(([key, value]) =>
            key === "weightLbs" ? value === 0 : value > 0,
        ),
    );
});

test("splitting a week into days gives identical remaining stock and nutrient totals", () => {
    const state = createFarmstead(levktry);
    const input = {
        population,
        ration: levktry.initialRation,
        stock: { ...state.stock, "food-cabbage": 100 },
        foods: levktry.initialRation.map((line) => getFood(line.goodId)),
        days: DAYS_PER_WEEK,
    };
    const week = consumeRations(input);
    let stock = input.stock;
    const supplied = { protein: 0, energy: 0, water: 0, weightLbs: 0 };
    for (let day = 0; day < DAYS_PER_WEEK; day += 1) {
        const result = consumeRations({ ...input, stock, days: 1 });
        stock = result.stock;
        for (const key of Object.keys(supplied))
            supplied[key] += result.supplied[key];
    }
    assert.deepEqual(stock, week.stock);
    for (const key of Object.keys(supplied))
        close(supplied[key], week.supplied[key]);
});

test("a large early surplus does not erase a later daily deficit", () => {
    const input = {
        population,
        stock: { "food-palladian-barley-round": 1000 },
        ration: [{ goodId: "food-palladian-barley-round", dailyQuantity: 100 }],
        foods: [getFood("food-palladian-barley-round")],
        days: DAYS_PER_WEEK,
    };
    const result = consumeRations(input);
    assert.ok(result.supplied.energy > result.required.energy / 2);
    assert.equal(result.days[0].deficit.energy, 0);
    assert.ok(result.deficit.energy > 0);
    assert.equal(result.days[1].supplied.energy, 0);
});

test("invalid and duplicate menu rows fail clearly instead of corrupting stores", () => {
    const state = createFarmstead(levktry);
    assert.throws(
        () =>
            setAllResidentRations(state, levktry, {
                goodId: "resource-water",
                dailyQuantity: -1,
            }),
        /non-negative/,
    );
    assert.throws(
        () =>
            setAllResidentRations(state, levktry, {
                goodId: "unknown",
                dailyQuantity: 1,
            }),
        /not in the resident/,
    );
    assert.throws(
        () =>
            previewWeek(
                {
                    ...state,
                    diets: state.diets.map((diet) => ({
                        ...diet,
                        ration: [...diet.ration, diet.ration[0]],
                    })),
                },
                levktry,
            ),
        /Duplicate/,
    );
    assert.throws(() => getFood("unknown"), /Unknown good/);
});

test("reset restores the scenario and journal snapshots survive subsequent menu changes", () => {
    const state = nextWeek(createFarmstead(levktry));
    const report = structuredClone(state.journal[0]);
    const changed = setAllResidentRations(state, levktry, {
        goodId: "resource-water",
        dailyQuantity: 0,
    });
    nextWeek(changed);
    assert.deepEqual(state.journal[0], report);
    assert.deepEqual(
        applyCommand(changed, levktry, { type: "reset" }),
        createFarmstead(levktry),
    );
    assert.deepEqual(levktry.initialStock, createFarmstead(levktry).stock);
});

test("the local journal is bounded without affecting the clock or resource balances", () => {
    let state = createFarmstead(levktry);
    for (let week = 0; week < JOURNAL_WEEK_LIMIT + 3; week += 1)
        state = nextWeek(state);
    assert.equal(state.journal.length, JOURNAL_WEEK_LIMIT);
    assert.equal(state.elapsedDays, (JOURNAL_WEEK_LIMIT + 3) * DAYS_PER_WEEK);
    assert.equal(state.journal[0].week, JOURNAL_WEEK_LIMIT + 3);
});

const atSowingSeason = () => {
    let state = createFarmstead(levktry);
    for (let i = 0; i < 3; i++) state = nextWeek(state);
    return supplyFields(state);
};
const matureCrop = () => {
    let state = applyCommand(atSowingSeason(), levktry, {
        type: "start-sowing",
    });
    for (let i = 0; i < 6; i++) state = nextWeek(state);
    assert.equal(summary(state).phase, "ready");
    return state;
};

test("two-acre fields fit inside one-hectare cells and their count meets the food target", () => {
    const plan = getFieldPlan(levktry);
    assert.equal(levktry.tileSideMeters, 100);
    assert.equal(levktry.fields.length, 7);
    close(plan.areaHectares, 14 * HECTARES_PER_ACRE);
    assert.equal(
        levktry.fields.length,
        Math.ceil(plan.requiredAreaHectares / (2 * HECTARES_PER_ACRE)),
    );
    for (const field of levktry.fields) {
        close(field.areaHectares, 2 * HECTARES_PER_ACRE);
        assert.ok(field.areaHectares < levktry.tileSideMeters ** 2 / 10000);
        close(field.areaHectares * levktry.crop.sowingPersonDaysPerHectare, 5);
    }
    close(plan.annualNeedKg, 31 * 0.625 * DAYS_PER_WEEK * WEEKS_PER_YEAR);
    close(
        plan.targetKg,
        plan.annualNeedKg * levktry.grainPlanning.surplusMultiplier,
    );
    close(plan.requiredAreaHectares, 13 * HECTARES_PER_ACRE);
    assert.ok(plan.availableHarvestKg >= plan.targetKg);
    close(plan.expectedHarvestKg - plan.seedKg, plan.availableHarvestKg);
    close(
        plan.grossHarvestKg - plan.expectedFieldLossKg,
        plan.expectedHarvestKg,
    );
    for (const field of levktry.fields)
        assert.ok(
            levktry.tiles.some(
                (tile) =>
                    tile.id === field.tileId &&
                    tile.fieldId === field.id &&
                    tile.terrain === "field",
            ),
        );
});

test("season blocks early and late sowing and accepts the last biologically viable week", () => {
    const initial = createFarmstead(levktry);
    assert.match(fieldStartBlocker(initial, levktry, "sowing"), /4–13/);
    assert.throws(
        () => applyCommand(initial, levktry, { type: "start-sowing" }),
        /4–13/,
    );
    const last = { ...supplyFields(initial), elapsedDays: 7 * DAYS_PER_WEEK };
    assert.equal(fieldStartBlocker(last, levktry, "sowing"), null);
    assert.match(
        fieldStartBlocker(
            { ...last, elapsedDays: 8 * DAYS_PER_WEEK },
            levktry,
            "sowing",
        ),
        /не успеет/,
    );
    assert.match(
        fieldStartBlocker(
            { ...initial, elapsedDays: 13 * DAYS_PER_WEEK },
            levktry,
            "sowing",
        ),
        /4–13/,
    );
});

test("starting sowing spends nothing; processes pay seed as work completes and harvest reconciles losses", () => {
    const plan = getFieldPlan(levktry);
    const initial = atSowingSeason();
    let state = applyCommand(initial, levktry, { type: "start-sowing" });
    close(
        (initial.stock[grainId] - state.stock[grainId]) *
            getGoodMassKg(grainId),
        0,
    );
    assert.throws(
        () => applyCommand(state, levktry, { type: "start-sowing" }),
        /не завершён/,
    );
    state = nextWeek(state);
    assert.equal(summary(state).phase, "growing");
    close(state.journal[0].seedConsumedKg, plan.seedKg);
    for (let i = 0; i < 4; i++) state = nextWeek(state);
    assert.equal(summary(state).phase, "growing");
    state = nextWeek(state);
    assert.equal(summary(state).phase, "ready");
    state = applyCommand(state, levktry, { type: "start-harvest" });
    let received = 0;
    let lost = 0;
    // Independent quarter-choinix accounting for one fully fertile two-acre plot:
    // 235 kg in grace week, then 223.125 and 212.34375 kg after quantized losses.
    const expectedHarvestByWeek = [235, 223.125, 212.34375];
    for (let i = 0; i < 3; i++) {
        const before = structuredClone(state);
        const forecast = previewWeek(state, levktry);
        assert.deepEqual(state, before);
        state = nextWeek(state);
        const report = state.journal[0];
        assert.deepEqual(report, forecast);
        close(
            report.harvestedKg,
            expectedHarvestByWeek[i] * levktry.fields.length,
        );
        const consumed = report.lines.find(
            (line) => line.goodId === grainId,
        ).consumed;
        const spoiled =
            report.storageLosses.find((line) => line.goodId === grainId)
                ?.quantity ?? 0;
        const pending = (value) =>
            Object.values(value.inventories).reduce(
                (sum, cell) =>
                    sum +
                    (cell.naturalResources[`pending-material:${grainId}`] ?? 0),
                0,
            );
        close(
            (pending(state) -
                pending(before) +
                state.stock[grainId] -
                before.stock[grainId] +
                consumed +
                spoiled) *
                getGoodMassKg(grainId),
            report.harvestedKg,
        );
        assert.ok(report.harvestedKg > 0);
        if (i === 0) close(report.fieldLossKg, 0);
        else assert.ok(report.fieldLossKg > 0);
        received += report.harvestedKg;
        lost += report.fieldLossKg;
    }
    assert.equal(summary(state).phase, "harvested");
    close(received, 670.46875 * levktry.fields.length);
    close(lost, 34.53125 * levktry.fields.length);
    close(received + lost, plan.grossHarvestKg);
    close(summary(state).standingKg, 0);
    assert.ok(received - plan.seedKg >= plan.targetKg);
    assert.match(fieldStartBlocker(state, levktry, "sowing"), /один урожай/);
    assert.throws(
        () => applyCommand(state, levktry, { type: "start-harvest" }),
        /уже собран/,
    );
    const after = nextWeek(state);
    close(after.journal[0].harvestedKg, 0);
    assert.ok(after.stock[grainId] < state.stock[grainId]);
    while (state.elapsedDays < (WEEKS_PER_YEAR + 3) * DAYS_PER_WEEK)
        state = nextWeek(state);
    assert.equal(currentYear(state.elapsedDays), 2);
    assert.equal(fieldStartBlocker(state, levktry, "sowing"), null);
});

test("standing grain has one grace week, then loses five percent of the remaining grain every week", () => {
    let state = matureCrop();
    const gross = getFieldPlan(levktry).grossHarvestKg;
    state = nextWeek(state);
    close(summary(state).standingKg, gross);
    for (let i = 1; i <= 4; i++) {
        state = nextWeek(state);
        const progress = state.fields.plots
            .flatMap((plot) => plot.cohorts)
            .reduce((sum, cohort) => sum + (cohort.lossProgressKg ?? 0), 0);
        close(summary(state).standingKg - progress, gross * 0.95 ** i);
        for (const plot of state.fields.plots)
            close(
                plot.standingKg / 0.15625,
                Math.round(plot.standingKg / 0.15625),
            );
        close(summary(state).standingKg + summary(state).lostKg, gross);
        close(state.journal[0].harvestedKg, 0);
    }
    const before =
        summary(state).standingKg -
        state.fields.plots
            .flatMap((plot) => plot.cohorts)
            .reduce((sum, cohort) => sum + (cohort.lossProgressKg ?? 0), 0);
    state = nextWeek(state);
    close(
        summary(state).standingKg -
            state.fields.plots
                .flatMap((plot) => plot.cohorts)
                .reduce((sum, cohort) => sum + (cohort.lossProgressKg ?? 0), 0),
        before * 0.95,
    );
    close(state.journal[0].usedFieldPersonDays, 0);
});

test("unfinished spring crop fails outside the season and never resumes after winter", () => {
    let state = {
        ...supplyFields(createFarmstead(levktry)),
        elapsedDays: 7 * DAYS_PER_WEEK,
    };
    state = applyCommand(state, levktry, { type: "start-sowing" });
    while (state.elapsedDays < 14 * DAYS_PER_WEEK)
        state = nextWeek(state, withWorkforce(levktry, 0));
    assert.equal(summary(state).phase, "failed");
    close(summary(state).standingKg, 0);
    while (state.elapsedDays < (WEEKS_PER_YEAR + 3) * DAYS_PER_WEEK)
        state = nextWeek(state, withWorkforce(levktry, 0));
    assert.equal(summary(state).phase, "failed");
    // Supply new seed explicitly: the failed crop does not refund its seed.
    state = withFoodStock(
        { ...state },
        {
            ...state.stock,
            [grainId]:
                (getFieldPlan(levktry).seedKg * 1.2) / getGoodMassKg(grainId),
        },
    );
    state = supplyFields(state);
    assert.equal(fieldStartBlocker(state, levktry, "sowing"), null);
    state = applyCommand(state, levktry, { type: "start-sowing" });
    assert.equal(summary(state).lostKg, 0);
});

test("last viable sowing matures in week thirteen and can be harvested outside the growth window", () => {
    let state = {
        ...supplyFields(createFarmstead(levktry)),
        elapsedDays: 7 * DAYS_PER_WEEK,
    };
    state = applyCommand(state, levktry, { type: "start-sowing" });
    for (let i = 0; i < 6; i++) state = nextWeek(state);
    assert.equal(summary(state).phase, "ready");
    state = applyCommand(state, levktry, { type: "start-harvest" });
    for (let i = 0; i < 3; i++) state = nextWeek(state);
    assert.equal(summary(state).phase, "harvested");
    close(summary(state).harvestedKg, 670.46875 * levktry.fields.length);
});

test("no workers stall work, half labour extends phases, and missing seeds allow queued sowing", () => {
    const initial = atSowingSeason();
    assert.equal(
        fieldStartBlocker(
            withFoodStock({ ...initial }, { ...initial.stock, [grainId]: 0 }),
            levktry,
            "sowing",
        ),
        null,
    );
    let state = applyCommand(initial, levktry, { type: "start-sowing" });
    state = nextWeek(
        nextWeek(state, withWorkforce(levktry, 0)),
        withWorkforce(levktry, 0),
    );
    assert.equal(summary(state).phase, "sowing");
    close(summary(state).labourDonePersonDays, 0);
    state = nextWeek(state, withWorkforce(levktry, 3.5));
    assert.equal(summary(state).phase, "sowing");
    state = nextWeek(state, withWorkforce(levktry, 3.5));
    assert.equal(summary(state).phase, "sowing");
    assert.ok(state.journal[0].usedTravelPersonDays > 0);
    state = nextWeek(state, withWorkforce(levktry, 3.5));
    assert.equal(summary(state).phase, "growing");
    let slow = applyCommand(matureCrop(), levktry, { type: "start-harvest" });
    for (let i = 0; i < 3; i++)
        slow = nextWeek(slow, withWorkforce(levktry, 3.5));
    assert.equal(summary(slow).phase, "harvesting");
    while (summary(slow).phase !== "harvested")
        slow = nextWeek(slow, withWorkforce(levktry, 3.5));
    assert.ok(
        summary(slow).harvestedKg < getFieldPlan(levktry).expectedHarvestKg,
    );
});

test("one percent monthly food loss applies to all stored foods and is independent of time partition", () => {
    const store = getFoodStore(levktry);
    const stock = {
        [grainId]: 1000 / getGoodMassKg(grainId),
        "food-apples": 100,
    };
    const month = applyFoodStorageLoss(stock, store, store.daysPerMonth);
    close(month.stock[grainId] * getGoodMassKg(grainId), 990);
    close(month.stock["food-apples"], 99);
    let daily = stock;
    let progress = {};
    for (let day = 0; day < store.daysPerMonth; day++) {
        const result = applyFoodStorageLoss(daily, store, 1, progress);
        daily = result.stock;
        progress = result.progress;
    }
    close(daily[grainId], month.stock[grainId]);
    close(stock[grainId] * getGoodMassKg(grainId), 1000);
});

test("harvest stays in field cells even when the distant granary is full", () => {
    const plan = getFieldPlan(levktry);
    const store = getFoodStore(levktry);
    let state = applyCommand(matureCrop(), levktry, { type: "start-harvest" });
    const home = cellInventory(state.inventories, levktry.settlementTileId);
    const otherMass = storedFoodMassKg({ ...home.food, [grainId]: 0 }, store);
    state = projectFarmsteadState({
        ...state,
        diets: emptyDiets(state),
        inventories: setCellInventory(
            state.inventories,
            levktry.settlementTileId,
            {
                ...home,
                food: {
                    ...home.food,
                    [grainId]:
                        (store.capacityKg - otherMass) / getGoodMassKg(grainId),
                },
            },
        ),
    });
    const initialHomeGrain = cellInventory(
        state.inventories,
        levktry.settlementTileId,
    ).food[grainId];
    let received = 0;
    for (let i = 0; i < 3; i++) {
        state = nextWeek(state);
        received += state.journal[0].harvestedKg;
        assert.notEqual(summary(state).phase, "storage-blocked");
    }
    assert.equal(summary(state).phase, "harvested");
    close(
        cellInventory(state.inventories, levktry.settlementTileId).food[
            grainId
        ],
        initialHomeGrain * 0.99,
    );
    assert.ok(
        levktry.fields.every(
            (field) =>
                cellInventory(state.inventories, field.tileId).food[grainId] >
                0,
        ),
    );
    close(received + summary(state).lostKg, plan.grossHarvestKg);
    close(nextWeek(state).journal[0].harvestedKg, 0);
});
const grainSpentKg = (report) =>
    (report.lines.find((line) => line.goodId === grainId)?.consumed ?? 0) *
    getGoodMassKg(grainId);
const withoutOtherFood = (state) =>
    withFoodStock(
        { ...state },
        {
            ...state.stock,
            "food-peas": 0,
            "food-cabbage": 0,
            "food-apples": 0,
        },
    );

test("automatic grain consumption sums actual residents and respects their nutrient profiles and ceilings", () => {
    const initial = createFarmstead(levktry);
    const grainOnly = withoutOtherFood(initial);
    const baseline = previewWeek(grainOnly, levktry);
    const roundedWeekKg = 31 * DAYS_PER_WEEK * 0.625;
    close(grainSpentKg(baseline), roundedWeekKg);
    close(baseline.deficit.weightLbs, 0);
    assert.ok(Math.abs(grainSpentKg(baseline) - 200) > 1);
    const doubled = {
        ...levktry,
        residents: [
            ...levktry.residents,
            ...levktry.residents.map((resident) => ({
                ...resident,
                id: resident.id + ":copy",
            })),
        ],
        population: levktry.population.map((group) => ({
            ...group,
            count: group.count * 2,
        })),
    };
    const doubledReport = previewWeek(
        withoutOtherFood(createFarmstead(doubled)),
        doubled,
    );
    close(grainSpentKg(doubledReport), roundedWeekKg * 2);
    close(
        getFieldPlan(doubled).annualNeedKg,
        getFieldPlan(levktry).annualNeedKg * 2,
    );
    for (const nutrient of ["targetEnergy", "targetProtein"]) {
        const hungry = {
            ...levktry,
            population: levktry.population.map((group) => ({
                ...group,
                consumer: {
                    ...group.consumer,
                    [nutrient]: group.consumer[nutrient] * 10,
                },
            })),
        };
        const report = previewWeek(grainOnly, hungry);
        close(grainSpentKg(report), grainSpentKg(baseline));
        const key = nutrient === "targetEnergy" ? "energy" : "protein";
        assert.ok(report.deficit[key] > 0);
        close(
            getFieldPlan(hungry).annualNeedKg,
            getFieldPlan(levktry).annualNeedKg,
        );
    }
    const emptySettlement = {
        ...levktry,
        residents: [],
        population: levktry.population.map((group) => ({ ...group, count: 0 })),
    };
    close(
        grainSpentKg(
            previewWeek(createFarmstead(emptySettlement), emptySettlement),
        ),
        0,
    );
    close(getFieldPlan(emptySettlement).annualNeedKg, 0);
});

test("other food substitutes for grain and depletion increases grain within the same week", () => {
    const initial = createFarmstead(levktry);
    const supplied = previewWeek(initial, levktry);
    const depleted = previewWeek(withoutOtherFood(initial), levktry);
    assert.ok(grainSpentKg(supplied) <= grainSpentKg(depleted));
    const noOther = withoutOtherFood(initial);
    noOther.diets = noOther.diets.map((diet) => ({
        ...diet,
        ration: diet.ration.map((line) =>
            line.goodId === "food-peas"
                ? {
                      ...line,
                      dailyQuantity:
                          6 *
                          require("../tmp/commonjs/farmstead/src/resident-profile.js").residentConsumptionMultiplier(
                              levktry.residents.find(
                                  (resident) => resident.id === diet.residentId,
                              ),
                              levktry.population,
                          ),
                  }
                : line,
        ),
    }));
    const oneDayPeas = 6 * population.consumptionEquivalent;
    const withPeas = withFoodStock(
        { ...noOther },
        { ...noOther.stock, "food-peas": oneDayPeas },
    );
    const report = previewWeek(withPeas, levktry);
    close(grainSpentKg(depleted) - grainSpentKg(report), 31 * 3 * 0.15625);
    close(report.deficit.weightLbs, 0);
    assert.ok(report.deficit.taste > 0);
    const changed = setAllResidentRations(initial, levktry, {
        goodId: "food-peas",
        dailyQuantity: 0,
    });
    assert.ok(
        grainSpentKg(previewWeek(changed, levktry)) > grainSpentKg(supplied),
    );
});

test("grain shortages remain visible; manual issuance is explicit and automatic mode can be restored", () => {
    const initial = createFarmstead(levktry);
    const shortage = previewWeek(
        withFoodStock({ ...initial }, { ...initial.stock, [grainId]: 0 }),
        levktry,
    );
    close(grainSpentKg(shortage), 0);
    assert.ok(
        shortage.lines.find((line) => line.goodId === grainId).missing > 0,
    );
    assert.ok(shortage.deficit.energy > 0);
    const manual = setAllResidentRations(initial, levktry, {
        goodId: grainId,
        dailyQuantity: 0,
    });
    assert.ok(manual.diets.every((diet) => diet.grainMode === "manual"));
    close(grainSpentKg(previewWeek(manual, levktry)), 0);
    const restored = manual.diets.reduce(
        (next, diet) =>
            applyCommand(next, levktry, {
                type: "set-grain-mode",
                residentId: diet.residentId,
                mode: "automatic",
            }),
        manual,
    );
    close(
        grainSpentKg(previewWeek(restored, levktry)),
        grainSpentKg(previewWeek(initial, levktry)),
    );
});

test("sowing consumes only performed work and seed; each completed field records its own week", () => {
    const initial = atSowingSeason();
    let state = applyCommand(initial, levktry, { type: "start-sowing" });
    assert.deepEqual(state.stock, initial.stock);
    close(summary(state).sowingPersonDays, 0);
    assert.ok(state.fields.plots.every((plot) => plot.sownAtWeek === null));
    const forecast = previewWeek(state, withWorkforce(levktry, 5));
    const firstWork = forecast.usedFieldPersonDays;
    const firstSeed = firstWork * 52.5; // Existing barley sowing norm: kg per performed person-day.
    assert.ok(firstWork > 24 && firstWork < 25);
    assert.ok(forecast.usedTravelPersonDays > 0);
    close(forecast.seedConsumedKg, firstSeed);
    close(forecast.labourBudget.availablePersonDays, 5 * DAYS_PER_WEEK);
    const before = structuredClone(state);
    state = nextWeek(state, withWorkforce(levktry, 5));
    assert.deepEqual(before.stock, initial.stock);
    assert.deepEqual(state.journal[0], forecast);
    close(summary(state).sowingPersonDays, firstWork);
    const food =
        state.journal[0].lines.find((line) => line.goodId === grainId)
            .consumed * getGoodMassKg(grainId);
    const decay = state.journal[0].storageLosses.find(
        (line) => line.goodId === grainId,
    ).massKg;
    close(
        (before.stock[grainId] - state.stock[grainId]) * getGoodMassKg(grainId),
        food + decay + firstSeed,
    );
    assert.equal(
        state.fields.plots.filter((plot) => plot.sownAtWeek === 4).length,
        7,
    );
    assert.ok(state.fields.plots[4].sowing.completedPersonDays > 0);
    assert.equal(state.fields.plots[4].cohorts.length, 1);
    state = nextWeek(state, withWorkforce(levktry, 5));
    const plan = getFieldPlan(levktry);
    close(
        state.journal[0].usedFieldPersonDays,
        plan.sowingPersonDays - firstWork,
    );
    close(state.journal[0].seedConsumedKg, plan.seedKg - firstSeed);
    close(summary(state).sowingPersonDays, plan.sowingPersonDays);
    assert.equal(
        state.fields.plots.filter((plot) =>
            plot.cohorts.some((cohort) => cohort.sownAtWeek === 5),
        ).length,
        7,
    );
    for (let i = 0; i < 4; i++)
        state = nextWeek(state, withWorkforce(levktry, 5));
    assert.equal(
        state.fields.plots
            .flatMap((plot) => plot.cohorts)
            .filter((cohort) => cohort.phase === "ready").length,
        7,
    );
    assert.equal(
        state.fields.plots
            .flatMap((plot) => plot.cohorts)
            .filter((cohort) => cohort.phase === "growing").length,
        7,
    );
    state = nextWeek(state, withWorkforce(levktry, 5));
    assert.ok(state.fields.plots.every((plot) => plot.phase === "ready"));
});

test("zero workers spend no seed; grain scarcity limits work without overdrawing resources", () => {
    let state = applyCommand(atSowingSeason(), levktry, {
        type: "start-sowing",
    });
    state = nextWeek(state, withWorkforce(levktry, 0));
    close(state.journal[0].seedConsumedKg, 0);
    close(state.journal[0].usedFieldPersonDays, 0);
    assert.ok(state.fields.plots.every((plot) => plot.sownAtWeek === null));
    state = withFoodStock(
        {
            ...state,
            diets: emptyDiets(state),
        },
        { ...state.stock, [grainId]: 100 / getGoodMassKg(grainId) },
        levktry.fields[0].tileId,
    );
    state = nextWeek(state);
    const report = state.journal[0];
    const spoiled = report.storageLosses.find(
        (line) => line.goodId === grainId,
    ).massKg;
    close(report.seedConsumedKg, 91.875);
    close(report.usedFieldPersonDays, report.seedConsumedKg / 52.5);
    close(
        state.stock[grainId] * getGoodMassKg(grainId),
        100 - spoiled - 91.875,
    );
    close(summary(state).sownAreaHectares / HECTARES_PER_ACRE, 0.7);
});

test("work processes share a budget, consume inputs proportionally, and cannot spend labour twice", () => {
    const process = {
        id: "example",
        requiredPersonDays: 10,
        completedPersonDays: 0,
        requiredInput: 20,
        totalOutput: 5,
    };
    const budget = { availablePersonDays: 6, usedPersonDays: 0 };
    const first = performWork({
        process,
        budget,
        labourLimit: 4,
        availableInput: 100,
        outputCapacity: 5,
    });
    close(first.usedPersonDays, 4);
    close(first.consumedInput, 8);
    close(first.producedOutput, 2);
    const second = performWork({
        process: { ...process, id: "second" },
        budget: first.budget,
        labourLimit: 10,
        availableInput: 100,
        outputCapacity: 5,
    });
    close(second.usedPersonDays, 2);
    close(second.budget.usedPersonDays, 6);
    const third = performWork({
        process,
        budget: second.budget,
        labourLimit: 10,
        availableInput: 100,
        outputCapacity: 5,
    });
    close(third.usedPersonDays, 0);
    assert.equal(process.completedPersonDays, 0);
    assert.equal(budget.usedPersonDays, 0);
    const limited = performWork({
        process,
        budget,
        labourLimit: 10,
        availableInput: 2,
        outputCapacity: 5,
    });
    close(limited.usedPersonDays, 1);
    close(limited.consumedInput, 2);
    assert.throws(
        () =>
            performWork({
                process,
                budget: { availablePersonDays: 1, usedPersonDays: 2 },
                labourLimit: 1,
                availableInput: 1,
                outputCapacity: 1,
            }),
        /budget/,
    );
});

test("simultaneous sowing and harvesting share settlement labour", () => {
    let state = applyCommand(atSowingSeason(), levktry, {
        type: "start-sowing",
    });
    state = projectFarmsteadState({
        ...state,
        elapsedDays: 8 * DAYS_PER_WEEK,
        fields: {
            ...state.fields,
            harvestOrdered: true,
            plots: state.fields.plots.map((plot, index) =>
                index
                    ? plot
                    : {
                          ...plot,
                          phase: "ready",
                          sownAtWeek: 3,
                          matureAtWeek: 8,
                          standingKg:
                              levktry.fields[0].areaHectares *
                              levktry.crop.grossYieldKgPerHectare,
                          sowing: {
                              ...plot.sowing,
                              completedPersonDays:
                                  plot.sowing.requiredPersonDays,
                          },
                      },
            ),
        },
    });
    state = projectFarmsteadState({
        ...state,
        inventories: setCellInventory(
            state.inventories,
            levktry.fields[0].tileId,
            {
                ...cellInventory(state.inventories, levktry.fields[0].tileId),
                naturalResources: {
                    ...cellInventory(
                        state.inventories,
                        levktry.fields[0].tileId,
                    ).naturalResources,
                    "standing-barley-kg": state.fields.plots[0].standingKg,
                },
            },
        ),
    });
    const plot = state.fields.plots[0];
    const { cohorts, sowingOpen, ...cohort } = plot;
    state = projectFarmsteadState({
        ...state,
        fields: {
            ...state.fields,
            plots: state.fields.plots.map((entry, index) =>
                index
                    ? entry
                    : {
                          ...plot,
                          sowingOpen: false,
                          cohorts: [
                              {
                                  ...cohort,
                                  id: "mature",
                                  biomass: {
                                      seedKg: 0,
                                      grainKg: plot.standingKg,
                                      strawKg: 0,
                                  },
                              },
                          ],
                      },
            ),
        },
    });
    const before = summary(state);
    state = nextWeek(state, withWorkforce(levktry, 10));
    const report = state.journal[0];
    const after = summary(state);
    const sowingWork = after.sowingPersonDays - before.sowingPersonDays;
    const harvestWork =
        after.harvestingPersonDays - before.harvestingPersonDays;
    assert.ok(sowingWork > 0 && harvestWork > 0);
    close(sowingWork + harvestWork, report.usedFieldPersonDays);
    close(report.seedConsumedKg, sowingWork * 52.5);
    assert.ok(report.usedFieldPersonDays <= 50 + 1e-8);
});

const {
    foodInventoryForecast,
} = require("../tmp/commonjs/farmstead/src/inventory-forecast.js");

test("food inventory accounts for food, seeds, spoilage, harvest and remaining stock for every product", () => {
    let state = applyCommand(atSowingSeason(), levktry, {
        type: "start-sowing",
    });
    const forecast = previewWeek(state, withWorkforce(levktry, 10));
    const inventory = foodInventoryForecast({
        scenario: levktry,
        state,
        forecast,
    });
    assert.equal(inventory.length, 5);
    for (const line of inventory) {
        close(line.expense, line.food + line.seeds + line.spoilage);
        close(line.stored - line.expense + line.incoming, line.remaining);
    }
    const grain = inventory.find((line) => line.goodId === grainId);
    close(grain.seeds, getFieldPlan(levktry).seedKg);
    assert.ok(grain.expense > grain.food + getFieldPlan(levktry).seedKg);
    const water = inventory.find((line) => line.goodId === "resource-water");
    assert.equal(water.unit, "кг");
    close(
        water.food,
        (30 * population.consumptionEquivalent * DAYS_PER_WEEK) / 12,
    );
    close(water.stored, state.stock["resource-water"] / 12);
    const initial = createFarmstead(levktry);
    const first = foodInventoryForecast({
        scenario: levktry,
        state: initial,
        forecast: previewWeek(initial, levktry),
    });
    assert.ok(
        first
            .filter((line) => line.unit === "кг")
            .every((line) => line.food > 0),
    );
    const missingState = withFoodStock(
        { ...initial },
        { ...initial.stock, [grainId]: 0 },
    );
    const missing = foodInventoryForecast({
        scenario: levktry,
        state: missingState,
        forecast: previewWeek(missingState, levktry),
    }).find((line) => line.goodId === grainId);
    assert.ok(missing.missingFood > 0);
    close(missing.expense, 0);
    const harvestState = applyCommand(matureCrop(), levktry, {
        type: "start-harvest",
    });
    const harvest = foodInventoryForecast({
        scenario: levktry,
        state: harvestState,
        forecast: previewWeek(harvestState, levktry),
    }).find((line) => line.goodId === grainId);
    assert.ok(harvest.incoming > 0);
    close(
        harvest.stored - harvest.expense + harvest.incoming,
        harvest.remaining,
    );
});

test("all food in the granary decays, water is separate, and capacity includes every stored food", () => {
    const initial = createFarmstead(levktry);
    const store = getFoodStore(levktry);
    const products = [grainId, "food-peas", "food-cabbage", "food-apples"];
    const stock = Object.fromEntries(
        products.map((id) => [
            id,
            id === grainId ? 1000 / getGoodMassKg(grainId) : 1000,
        ]),
    );
    stock["resource-water"] = 1000;
    const result = applyFoodStorageLoss(
        stock,
        getFoodStore(levktry, stock),
        store.daysPerMonth,
    );
    for (const id of products) close(result.stock[id], stock[id] * 0.99);
    assert.equal(result.stock["resource-water"], 1000);
    close(
        storedFoodMassKg(stock, getFoodStore(levktry, stock)),
        products.reduce((sum, id) => sum + stock[id] * getGoodMassKg(id), 0),
    );
    const forecast = previewWeek(initial, levktry);
    for (const id of products)
        assert.ok(
            forecast.storageLosses.find((loss) => loss.goodId === id).quantity >
                0,
        );
    assert.ok(
        !forecast.storageLosses.some(
            (loss) => loss.goodId === "resource-water",
        ),
    );
    assert.deepEqual(nextWeek(initial).stock, forecast.stock);
    const extraFood = {
        ...levktry,
        initialStock: {
            ...levktry.initialStock,
            [grainId]: store.capacityKg / getGoodMassKg(grainId),
        },
    };
    assert.throws(
        () => createFarmstead(extraFood),
        /food exceeds granary capacity/,
    );
    // Food not present in the original scenario is also stored and spoiled.
    const added = withFoodStock(
        { ...initial },
        { ...initial.stock, "food-palladian-barley-round": 100 },
    );
    const addedForecast = previewWeek(added, levktry);
    assert.ok(
        addedForecast.storageLossProgress["food-palladian-barley-round"] > 0,
    );
});

const {
    createSettlerScenario,
} = require("../tmp/commonjs/farmstead/src/scenarios/settlers.js");
const {
    estimateConstruction,
    claimConstructionSpace,
} = require("../tmp/commonjs/farmstead/src/construction.js");
const {
    weeklyGrainRequirementKg,
} = require("../tmp/commonjs/farmstead/src/grain-ration.js");

const warmSeasonScenario = (scenario) => ({
    ...scenario,
    initialElapsedDays: (scenario.cropSeason.firstWeek - 1) * DAYS_PER_WEEK,
});

test("new starts have half-year food plus a full sowing of target fields, caravan and no buildings", () => {
    const positions = new Set();
    const familyCounts = new Set();
    for (let index = 0; index < 80; index++) {
        const seed = index * 47298139;
        const scenario = createSettlerScenario(seed);
        assert.deepEqual(scenario, createSettlerScenario(seed));
        assert.ok(
            scenario.households.length >= 1 && scenario.households.length <= 5,
        );
        familyCounts.add(scenario.households.length);
        positions.add(scenario.settlementTileId);
        assert.equal(scenario.sites.length, 1);
        assert.equal(createFarmstead(scenario).sites.length, 1);
        assert.equal(timberKg(createFarmstead(scenario).materials), 0);
        assert.deepEqual(scenario.fields, []);
        assert.ok(
            scenario.tiles.every(
                (tile) => !tile.fieldId && tile.terrain !== "field",
            ),
        );
        const state = createFarmstead(scenario);
        const startDays =
            (scenario.sites.find((site) => site.capabilities.housingSeason)
                .capabilities.housingSeason.firstWeek -
                1) *
            DAYS_PER_WEEK;
        assert.equal(state.elapsedDays, startDays);
        assert.equal(
            previewWeek(state, scenario).week,
            scenario.sites.find((site) => site.capabilities.housingSeason)
                .capabilities.housingSeason.firstWeek,
        );
        const next = applyCommand(state, scenario, { type: "advance-week" });
        assert.equal(next.elapsedDays, startDays + DAYS_PER_WEEK);
        assert.equal(
            applyCommand(next, scenario, { type: "reset" }).elapsedDays,
            startDays,
        );
        assert.deepEqual(state.fields.plots, []);
        assert.throws(
            () => applyCommand(state, scenario, { type: "start-sowing" }),
            /Полей нет/,
        );
        const forecast = previewWeek(state, scenario);
        assert.equal(forecast.usedFieldPersonDays, 0);
        assert.equal(forecast.seedConsumedKg, 0);
        const grainKg = scenario.initialStock[grainId] * getGoodMassKg(grainId);
        const foodKg =
            (weeklyGrainRequirementKg(
                scenario.population,
                grainId,
                scenario.residents,
            ) *
                WEEKS_PER_YEAR) /
            2;
        const seedKg =
            getFieldPlan(scenario).requiredAreaHectares *
            scenario.crop.seedKgPerHectare;
        assert.ok(seedKg > 0);
        close(grainKg, Math.ceil((foodKg + seedKg) / 10) * 10);
        close(grainKg / 10, Math.round(grainKg / 10));
        assert.ok(grainKg + 1e-8 >= foodKg + seedKg);
        assert.ok(grainKg - foodKg - seedKg < 10 + 1e-8);
        assert.ok(getFoodStore(scenario).capacityKg >= grainKg);
        assert.deepEqual(Object.keys(scenario.initialStock), [grainId]);
        const camp = scenario.tiles.find(
            (tile) => tile.id === scenario.settlementTileId,
        );
        const distances = (terrain) =>
            scenario.tiles
                .filter((tile) => tile.terrain === terrain)
                .map((tile) => Math.hypot(tile.x - camp.x, tile.y - camp.y));
        close(Math.min(...distances("forest")), 1);
        close(Math.min(...distances("river")), 3);
        close(Math.min(...distances("hills")), 2);
        for (const group of scenario.population) {
            assert.equal(
                group.count,
                scenario.households.reduce(
                    (sum, family) => sum + family.members[group.id],
                    0,
                ),
            );
        }
        const plan = getFieldPlan(scenario);
        close(
            plan.requiredAreaHectares / HECTARES_PER_ACRE,
            Math.round(plan.requiredAreaHectares / HECTARES_PER_ACRE),
        );
        assert.equal(plan.availableHarvestKg, 0);
        assert.ok(plan.requiredAreaHectares > 0);
    }
    assert.equal(familyCounts.size, 5);
    assert.ok(positions.size > 20);
});

const settlerOrder = (
    state,
    scenario,
    blueprintId,
    tileId = scenario.settlementTileId,
) =>
    applyCommand(state, scenario, {
        type: "start-construction",
        tileId,
        blueprintId,
    });

const {
    TIMBER_ID,
    TIMBER_KG_PER_PERSON_DAY,
    timberKg,
} = require("../tmp/commonjs/farmstead/src/materials.js");
// These legacy fixtures explicitly request production into free stock.
// Runtime selection now defaults to demand-only production.
const chooseForest = (state, scenario) => {
    const selected = applyCommand(state, scenario, {
        type: "select-logging-site",
        tileId: scenario.tiles.find((tile) => tile.terrain === "forest").id,
    });
    return applyCommand(selected, scenario, {
        type: "set-work-priority",
        jobId: `logging:${selected.logging.tileId}`,
        priority: workPriorities.normal,
    });
};

test("construction requires actual timber, stops when it runs out and resumes without repeating consumption", () => {
    const scenario = createSettlerScenario(398971269);
    const estimate = estimateConstruction("wooden-granary");
    let state = settlerOrder(
        exhaustForests(createFarmstead(scenario)),
        scenario,
        "wooden-granary",
    );
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        0,
    );
    assert.equal(timberKg(state.materials), 0);
    assert.equal(
        state.construction.projects[0].assembly.completedPersonDays,
        0,
    );
    const initial = structuredClone(state);
    const forecast = previewWeek(state, scenario);
    assert.deepEqual(state, initial);
    assert.equal(forecast.usedConstructionPersonDays, 0);
    assert.equal(forecast.consumedTimberKg, 0);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(
        state.construction.projects[0].assembly.completedPersonDays,
        0,
    );
    const suppliedKg =
        Math.floor(
            ((estimate.woodKg / estimate.assemblyPersonDays) * 2.5) / 0.5,
        ) * 0.5;
    state = withMaterials({ ...state }, { [TIMBER_ID]: suppliedKg });
    state = applyCommand(state, scenario, { type: "advance-week" });
    const spentWood = state.journal[0].consumedTimberKg;
    const spentWork = state.journal[0].usedConstructionPersonDays;
    assert.ok(spentWork > 0 && spentWork <= 2.5);
    close(spentWood / 0.5, Math.round(spentWood / 0.5));
    close(
        state.construction.projects[0].consumedResources[TIMBER_ID] ?? 0,
        spentWood,
    );
    close(timberKg(state.materials), suppliedKg - spentWood);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(state.journal[0].usedConstructionPersonDays, 0);
    close(
        state.construction.projects[0].assembly.completedPersonDays,
        spentWork,
    );
    state = withMaterials(
        { ...state },
        { [TIMBER_ID]: estimate.woodKg - spentWood + 17 },
    );
    const materials = structuredClone(state.materials);
    state = applyCommand(state, withWorkforce(scenario, 0), {
        type: "advance-week",
    });
    for (const id of Object.keys(materials).filter(
        (id) => id !== "spoiled-food",
    ))
        close(state.materials[id] ?? 0, materials[id] ?? 0);
    assert.equal(state.journal[0].consumedTimberKg, 0);
    const beforeCapacity = getFoodStore(
        scenario,
        state.stock,
        state.sites,
    ).capacityKg;
    for (
        let turn = 0;
        turn < 100 &&
        state.sites.filter((site) => site.kind !== "caravan").length === 0;
        turn++
    ) {
        const forecast = previewWeek(state, scenario);
        const beforeKg = timberKg(state.materials);
        state = applyCommand(state, scenario, { type: "advance-week" });
        assert.deepEqual(state.journal[0], forecast);
        close(timberKg(state.materials), beforeKg - forecast.consumedTimberKg);
        assert.ok(
            forecast.labourBudget.usedPersonDays <=
                forecast.labourBudget.availablePersonDays + 1e-8,
        );
    }
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        1,
    );
    assert.equal(
        state.sites.find((site) => site.kind !== "caravan").kind,
        "granary",
    );
    close(
        getFoodStore(scenario, state.stock, state.sites).capacityKg,
        beforeCapacity + 12000,
    );
    close(
        state.construction.projects[0].consumedResources[TIMBER_ID] ?? 0,
        estimate.woodKg,
    );
    close(
        state.construction.projects[0].assembly.completedPersonDays,
        estimate.assemblyPersonDays,
    );
    close(timberKg(state.materials), 17);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        1,
    );
    assert.equal(state.journal[0].usedConstructionPersonDays, 0);
    assert.equal(state.journal[0].consumedTimberKg, 0);
    close(timberKg(state.materials), 17);
});
test("field work and construction cannot spend the same labour, and invalid sites are rejected", () => {
    const start = warmSeasonScenario(createSettlerScenario(398971269));
    const fieldTile = start.tiles.find(
        (tile) =>
            tile.terrain === "meadow" && tile.id !== start.settlementTileId,
    );
    const scenario = {
        ...start,
        fields: [
            {
                id: "test-field",
                tileId: fieldTile.id,
                areaHectares: 2 * HECTARES_PER_ACRE,
            },
        ],
        tiles: start.tiles.map((tile) =>
            tile.id === fieldTile.id
                ? { ...tile, fieldId: "test-field" }
                : tile,
        ),
    };
    let state = settlerOrder(
        createFarmstead(scenario),
        scenario,
        "wooden-house",
    );
    state = withMaterials(
        { ...state },
        { [TIMBER_ID]: estimateConstruction("wooden-house").woodKg },
    );
    state = supplyFields(state, scenario);
    state = chooseForest(state, scenario);
    const river = scenario.tiles.find((tile) => tile.terrain === "river");
    assert.throws(
        () => settlerOrder(state, scenario, "wooden-granary", river.id),
        /на лугу/,
    );
    const forest = scenario.tiles.find((tile) => tile.terrain === "forest");
    assert.throws(
        () => settlerOrder(state, scenario, "wooden-granary", forest.id),
        /на лугу/,
    );
    const field = scenario.fields[0];
    assert.doesNotThrow(() =>
        settlerOrder(state, scenario, "wooden-granary", field.tileId),
    );
    state = applyCommand(state, scenario, { type: "start-sowing" });
    const report = previewWeek(state, scenario);
    assert.ok(report.usedFieldPersonDays > 0);
    assert.ok(report.usedLoggingPersonDays > 0);
    assert.ok(report.usedConstructionPersonDays > 0);
    close(
        report.usedFieldPersonDays +
            report.usedLoggingPersonDays +
            report.usedConstructionPersonDays +
            report.usedTravelPersonDays,
        report.labourBudget.usedPersonDays,
    );
    assert.ok(
        report.labourBudget.usedPersonDays <=
            report.labourBudget.availablePersonDays + 1e-8,
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    for (
        let turn = 0;
        turn < 100 &&
        !state.sites.some(
            (site) =>
                site.capabilities.housingCapacity !== undefined &&
                !site.capabilities.housingSeason,
        );
        turn++
    )
        state = applyCommand(state, scenario, { type: "advance-week" });
    const house = state.sites.find(
        (site) =>
            site.capabilities.housingCapacity !== undefined &&
            !site.capabilities.housingSeason,
    );
    assert.equal(house.kind, "house");
    assert.equal(house.capabilities.housingCapacity, 10);
});

test("caravan shelter is seasonal and permanent housing is limited by beds rather than family membership", () => {
    const {
        getHousingStatus,
    } = require("../tmp/commonjs/farmstead/src/housing.js");
    const scenario = warmSeasonScenario(createSettlerScenario(398971269));
    const state = createFarmstead(scenario);
    const residents = summarizePopulation(scenario.population).residents;
    assert.deepEqual(getHousingStatus(scenario, state), {
        permanentResidents: 0,
        seasonalResidents: residents,
        unshelteredResidents: 0,
    });
    const winter = {
        ...state,
        elapsedDays:
            scenario.sites.find((site) => site.capabilities.housingSeason)
                .capabilities.housingSeason.lastWeek * DAYS_PER_WEEK,
    };
    assert.deepEqual(getHousingStatus(scenario, winter), {
        permanentResidents: 0,
        seasonalResidents: 0,
        unshelteredResidents: residents,
    });
    const family = scenario.households[0];
    const familySize = Object.values(family.members).reduce(
        (sum, count) => sum + count,
        0,
    );
    winter.sites = [
        {
            id: "house",
            kind: "house",
            name: "House",
            tileId: scenario.settlementTileId,
            capabilities: { housingCapacity: familySize },
        },
    ];
    assert.deepEqual(getHousingStatus(scenario, winter), {
        permanentResidents: familySize,
        seasonalResidents: 0,
        unshelteredResidents: residents - familySize,
    });
});

test("logging produces shared timber only for performed work and does not affect food capacity", () => {
    const scenario = createSettlerScenario(398971269);
    let state = createFarmstead(scenario);
    assert.equal(timberKg(state.materials), 0);
    assert.equal(previewWeek(state, scenario).producedTimberKg, 0);
    assert.throws(
        () =>
            applyCommand(state, scenario, {
                type: "set-logging-active",
                active: true,
            }),
        /выберите лес/,
    );
    assert.throws(
        () =>
            applyCommand(state, scenario, {
                type: "select-logging-site",
                tileId: scenario.settlementTileId,
            }),
        /лесную клетку/,
    );
    state = chooseForest(state, scenario);
    const untouched = structuredClone(state);
    const forecast = previewWeek(state, scenario);
    assert.deepEqual(state, untouched);
    assert.ok(forecast.usedLoggingPersonDays > 0);
    assert.ok(
        forecast.usedLoggingPersonDays + forecast.usedTravelPersonDays <=
            forecast.labourBudget.availablePersonDays,
    );
    assert.ok(forecast.usedTravelPersonDays > 0);
    close(
        forecast.producedTimberKg,
        forecast.usedLoggingPersonDays * TIMBER_KG_PER_PERSON_DAY,
    );
    const capacity = getFoodStore(
        scenario,
        state.stock,
        state.sites,
    ).capacityKg;
    let actualWork = 0;
    for (let week = 1; week <= 3; week++) {
        state = applyCommand(state, scenario, { type: "advance-week" });
        actualWork += state.journal[0].usedLoggingPersonDays;
        close(timberKg(state.materials), actualWork * TIMBER_KG_PER_PERSON_DAY);
        assert.equal(state.journal[0].consumedTimberKg, 0);
        close(
            getFoodStore(scenario, state.stock, state.sites).capacityKg,
            capacity,
        );
    }
    state = applyCommand(state, scenario, {
        type: "set-logging-active",
        active: false,
    });
    const wood = timberKg(state.materials);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(state.journal[0].usedLoggingPersonDays, 0);
    close(timberKg(state.materials), wood);
    assert.equal(
        timberKg(applyCommand(state, scenario, { type: "reset" }).materials),
        0,
    );
});

test("timber can be harvested into stock first and then used to build a complete home", () => {
    const scenario = createSettlerScenario(398971269);
    const estimate = estimateConstruction("wooden-house");
    const workers = summarizePopulation(scenario.population).workforce;
    let state = chooseForest(createFarmstead(scenario), scenario);
    let producedKg = 0;
    for (
        let turn = 0;
        turn < 100 && timberKg(state.materials) < estimate.woodKg;
        turn++
    ) {
        state = applyCommand(state, scenario, { type: "advance-week" });
        producedKg += state.journal[0].producedTimberKg;
    }
    assert.ok(timberKg(state.materials) >= estimate.woodKg);
    close(timberKg(state.materials), producedKg);
    state = applyCommand(state, scenario, {
        type: "set-logging-active",
        active: false,
    });
    const foodOnly = structuredClone(state);
    state = settlerOrder(state, scenario, "wooden-house");
    state = applyCommand(state, scenario, {
        type: "order-haul",
        request: {
            fromTileId: state.logging.tileId,
            toTileId: scenario.settlementTileId,
            goodId: TIMBER_ID,
            quantity: estimate.woodKg,
        },
    });
    for (const id of Object.keys(foodOnly.materials).filter(
        (id) => id !== "spoiled-food",
    ))
        close(state.materials[id] ?? 0, foodOnly.materials[id] ?? 0);
    const turnWithoutBuilding = previewWeek(foodOnly, scenario);
    const turnWithBuilding = previewWeek(state, scenario);
    assert.deepEqual(turnWithBuilding.stock, turnWithoutBuilding.stock);
    assert.deepEqual(
        turnWithBuilding.storageLosses,
        turnWithoutBuilding.storageLosses,
    );
    let consumedKg = 0;
    for (
        let turn = 0;
        turn < 100 &&
        state.sites.filter((site) => site.kind !== "caravan").length === 0;
        turn++
    ) {
        state = applyCommand(state, scenario, { type: "advance-week" });
        consumedKg += state.journal[0].consumedTimberKg;
    }
    assert.equal(
        state.sites.find((site) => site.kind !== "caravan").kind,
        "house",
    );
    close(consumedKg, estimate.woodKg);
    close(timberKg(state.materials) + consumedKg, producedKg);
    close(
        state.construction.projects[0].consumedResources[TIMBER_ID] ?? 0,
        consumedKg,
    );
});

test("two queued buildings cannot spend the same timber or labour", () => {
    const scenario = createSettlerScenario(398971269);
    let state = settlerOrder(
        exhaustForests(createFarmstead(scenario)),
        scenario,
        "wooden-house",
    );
    const otherTile = scenario.tiles.find(
        (tile) =>
            tile.terrain === "meadow" && tile.id !== scenario.settlementTileId,
    );
    state = settlerOrder(state, scenario, "wooden-granary", otherTile.id);
    state = withMaterials({ ...state }, { [TIMBER_ID]: 100 });
    const forecast = previewWeek(state, scenario);
    const consumed = forecast.consumedTimberKg;
    assert.ok(consumed > 0 && consumed <= 100);
    close(consumed / 0.5, Math.round(consumed / 0.5));
    state = applyCommand(state, scenario, { type: "advance-week" });
    // Equal-priority jobs share the material. Each recipe keeps its own labour norm.
    close(
        state.construction.projects.reduce(
            (sum, project) => sum + (project.consumedResources[TIMBER_ID] ?? 0),
            0,
        ),
        consumed,
    );
    // A peer may receive material without assembling it yet: the remaining
    // 16 kg can be delivered, but do not make a minimum construction portion.
    assert.ok(
        state.construction.projects.some(
            (project) => (project.consumedResources[TIMBER_ID] ?? 0) > 0,
        ),
    );
    assert.ok(forecast.hauledKg > 0);
    close(
        cellInventory(state.inventories, otherTile.id).materials[TIMBER_ID],
        forecast.hauledKg,
    );
    close(
        forecast.usedConstructionPersonDays,
        state.construction.projects.reduce((sum, project) => {
            const estimate = estimateConstruction(project.blueprintId);
            return (
                sum +
                ((project.consumedResources[TIMBER_ID] ?? 0) /
                    estimate.woodKg) *
                    estimate.assemblyPersonDays
            );
        }, 0),
    );
    close(timberKg(state.materials), 100 - consumed);
    const stalled = previewWeek(state, scenario);
    assert.equal(stalled.consumedTimberKg, 0);
    assert.equal(stalled.usedConstructionPersonDays, 0);
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        0,
    );
});

test("logging unlocks delivery and construction in the same shared queue without manual quotas", () => {
    const scenario = createSettlerScenario(398971269);
    const state = settlerOrder(
        chooseForest(createFarmstead(scenario), scenario),
        scenario,
        "wooden-house",
    );
    const report = previewWeek(state, scenario);
    assert.ok(report.usedLoggingPersonDays > 0);
    assert.ok(report.usedHaulingPersonDays > 0);
    assert.ok(report.usedConstructionPersonDays > 0);
    close(
        report.workAllocations.reduce(
            (sum, entry) =>
                sum + entry.personDays + (entry.travelPersonDays ?? 0),
            0,
        ),
        report.labourBudget.usedPersonDays,
    );
    assert.ok(
        report.labourBudget.usedPersonDays <=
            report.labourBudget.availablePersonDays,
    );
    assert.ok(
        report.labourBudget.availablePersonDays -
            report.labourBudget.usedPersonDays <
            0.25,
    );
    close(
        timberKg(report.materials),
        report.producedTimberKg - report.consumedTimberKg,
    );
    assert.ok(report.hauledKg >= report.consumedTimberKg - 1e-8);
});

const {
    createHaulOrder,
    advanceHauling,
    haulingDistance,
} = require("../tmp/commonjs/farmstead/src/hauling.js");
const {
    cellFoodStore,
} = require("../tmp/commonjs/farmstead/src/local-food-storage.js");

test("remote food and water are unavailable for meals until physically delivered to the camp", () => {
    const scenario = createSettlerScenario(398971269);
    const remote = scenario.tiles.find((tile) => tile.terrain === "forest").id;
    let state = withFoodStock(
        createFarmstead(scenario),
        { [grainId]: 1000, "resource-water": 1000 },
        remote,
    );
    const unavailable = previewWeek(state, scenario);
    assert.equal(
        unavailable.lines.find((line) => line.goodId === grainId).consumed,
        0,
    );
    assert.ok(unavailable.deficit.energy > 0);
    assert.ok(unavailable.deficit.water > 0);
    for (const goodId of [grainId, "resource-water"])
        state = applyCommand(state, scenario, {
            type: "order-haul",
            request: {
                fromTileId: remote,
                toTileId: scenario.settlementTileId,
                goodId,
                quantity: goodId === grainId ? wholeGrain(100) : 100,
            },
        });
    const before = structuredClone(state);
    const forecast = previewWeek(state, scenario);
    assert.deepEqual(state, before);
    assert.ok(forecast.usedHaulingPersonDays > 0);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.deepEqual(state.journal[0], forecast);
    const delivered = cellInventory(
        state.inventories,
        scenario.settlementTileId,
    ).food;
    close(delivered[grainId], wholeGrain(100));
    close(delivered["resource-water"], 100);
    close(state.stock["resource-water"], 1000);
    assert.equal(
        state.journal[0].lines.find((line) => line.goodId === grainId).consumed,
        0,
    );
    const following = previewWeek(state, scenario);
    assert.ok(
        following.lines.find((line) => line.goodId === grainId).consumed > 0,
    );
    assert.ok(
        following.lines.find((line) => line.goodId === "resource-water")
            .consumed > 0,
    );
});

test("hauling pauses without workers and moves only available quantities without duplicating stock", () => {
    const scenario = createSettlerScenario(398971269);
    const source = scenario.tiles.find((tile) => tile.terrain === "forest").id;
    let state = withMaterials(
        createFarmstead(scenario),
        { [TIMBER_ID]: 100 },
        source,
    );
    state = applyCommand(state, scenario, {
        type: "order-haul",
        request: {
            fromTileId: source,
            toTileId: scenario.settlementTileId,
            goodId: TIMBER_ID,
            quantity: 1000,
        },
    });
    const idle = previewWeek(state, withWorkforce(scenario, 0));
    assert.equal(idle.hauledKg, 0);
    assert.equal(idle.usedHaulingPersonDays, 0);
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].hauledKg, 100);
    close(timberKg(cellInventory(state.inventories, source).materials), 0);
    close(
        timberKg(
            cellInventory(state.inventories, scenario.settlementTileId)
                .materials,
        ),
        100,
    );
    close(timberKg(state.materials), 100);
    assert.ok(
        state.hauling.orders[0].work.completedPersonDays <
            state.hauling.orders[0].work.requiredPersonDays,
    );
    const empty = previewWeek(state, scenario);
    assert.equal(empty.hauledKg, 0);
    assert.equal(empty.usedHaulingPersonDays, 0);
});

test("hauling workload depends on mass and dry-land route, and unsupported crossings fail explicitly", () => {
    const scenario = createSettlerScenario(398971269);
    const camp = scenario.tiles.find(
        (tile) => tile.id === scenario.settlementTileId,
    );
    const near = `${camp.x - 1}:${camp.y}`;
    const far = `${camp.x - 2}:${camp.y}`;
    const request = {
        fromTileId: near,
        toTileId: camp.id,
        goodId: TIMBER_ID,
        quantity: 20,
    };
    const one = createHaulOrder(request, scenario, 1);
    const two = createHaulOrder({ ...request, quantity: 40 }, scenario, 2);
    const longer = createHaulOrder(
        { ...request, fromTileId: far },
        scenario,
        3,
    );
    close(two.work.requiredPersonDays, 2 * one.work.requiredPersonDays);
    assert.ok(longer.work.requiredPersonDays > one.work.requiredPersonDays);
    close(one.distanceMeters, scenario.tileSideMeters);
    const across = `${camp.x + 4}:${camp.y}`;
    assert.throws(
        () => haulingDistance(scenario, camp.id, across),
        /Нет сухопутного пути/,
    );
    assert.throws(
        () => haulingDistance(scenario, camp.id, camp.id),
        /разные клетки/,
    );
    assert.throws(
        () => createHaulOrder({ ...request, quantity: 0 }, scenario, 4),
        /положительным/,
    );
});

test("granary capacity and spoilage apply locally and a full destination blocks food delivery", () => {
    const scenario = createSettlerScenario(398971269);
    const source = scenario.tiles.find((tile) => tile.terrain === "forest").id;
    const destination = scenario.tiles.find(
        (tile) =>
            tile.terrain === "meadow" && tile.id !== scenario.settlementTileId,
    ).id;
    const granary = {
        ...levktry.sites.find((site) => site.kind === "granary"),
        id: "local-granary",
        tileId: destination,
    };
    const capacity = cellFoodStore(scenario, [granary], destination, {
        [grainId]: 0,
    }).capacityKg;
    const campCapacity = cellFoodStore(
        scenario,
        [...scenario.sites, granary],
        scenario.settlementTileId,
        scenario.initialStock,
    ).capacityKg;
    close(
        campCapacity,
        scenario.sites.find((site) => site.capabilities.foodStorage)
            .capabilities.foodStorage.capacityKg,
    );
    let inventories = createFarmstead(scenario).inventories;
    inventories = setCellInventory(inventories, source, {
        food: { [grainId]: wholeGrain(1000) },
        materials: {},
        naturalResources: {},
    });
    inventories = setCellInventory(inventories, destination, {
        food: { [grainId]: capacity / getGoodMassKg(grainId) },
        materials: {},
        naturalResources: {},
    });
    const order = createHaulOrder(
        {
            fromTileId: source,
            toTileId: destination,
            goodId: grainId,
            quantity: wholeGrain(100),
        },
        scenario,
        1,
    );
    const blocked = advanceHauling({
        scenario,
        sites: [granary],
        inventories,
        budget: { availablePersonDays: 5, usedPersonDays: 0 },
        hauling: { orders: [order] },
        labourLimit: 5,
    });
    assert.equal(blocked.movedKg, 0);
    assert.equal(blocked.budget.usedPersonDays, 0);
    assert.deepEqual(blocked.inventories, inventories);
    const special = {
        ...granary,
        capabilities: {
            ...granary.capabilities,
            foodStorage: {
                ...granary.capabilities.foodStorage,
                monthlyLossRate: 0.02,
            },
        },
    };
    close(
        cellFoodStore(scenario, [special], destination, { [grainId]: 100 })
            .monthlyLossRate,
        0.02,
    );
    close(
        cellFoodStore(
            scenario,
            [special],
            scenario.settlementTileId,
            scenario.initialStock,
        ).monthlyLossRate,
        0.01,
    );
});

const {
    planSettlementJobs,
} = require("../tmp/commonjs/farmstead/src/work-planning.js");
const exhaustForests = (state) =>
    projectFarmsteadState({
        ...state,
        inventories: Object.fromEntries(
            Object.entries(state.inventories).map(([id, cell]) => [
                id,
                {
                    ...cell,
                    naturalResources: {
                        ...cell.naturalResources,
                        harvestableTimberCubicMeters: 0,
                    },
                },
            ]),
        ),
    });
const {
    remainingHaulQuantity,
} = require("../tmp/commonjs/farmstead/src/hauling.js");
const activeAutoHauls = (hauling) =>
    hauling.orders.filter(
        (order) =>
            order.constructionId &&
            !order.cancelled &&
            remainingHaulQuantity(order) > 1e-8,
    );
const replanDeliveries = (state, scenario) =>
    planSettlementJobs({ ...state, scenario, fieldLabour: new Map() }).hauling;
const deliveryLocations = (scenario) => {
    const camp = scenario.tiles.find(
        (tile) => tile.id === scenario.settlementTileId,
    );
    return {
        near: `${camp.x - 1}:${camp.y}`,
        far: `${camp.x - 2}:${camp.y}`,
        third: `${camp.x - 3}:${camp.y}`,
        otherSite: `${camp.x + 1}:${camp.y}`,
        across: `${camp.x + 4}:${camp.y}`,
    };
};

test("construction orders only its material deficit from the nearest reachable cells, without duplicate jobs", () => {
    const scenario = createSettlerScenario(398971269);
    const locations = deliveryLocations(scenario);
    const need = estimateConstruction("wooden-house").woodKg;
    let state = withMaterials(
        createFarmstead(scenario),
        { [TIMBER_ID]: 20 },
        scenario.settlementTileId,
    );
    state = withMaterials(state, { [TIMBER_ID]: 100 }, locations.near);
    state = withMaterials(state, { [TIMBER_ID]: need }, locations.far);
    state = withMaterials(state, { [TIMBER_ID]: need }, locations.across);
    const initial = structuredClone(state);
    state = settlerOrder(state, scenario, "wooden-house");
    const tasks = activeAutoHauls(state.hauling);
    assert.equal(tasks.length, 2);
    assert.equal(tasks[0].fromTileId, locations.near);
    assert.equal(tasks[1].fromTileId, locations.far);
    close(
        tasks.reduce((sum, task) => sum + remainingHaulQuantity(task), 0),
        need - 20,
    );
    assert.ok(
        tasks.every(
            (task) => task.constructionId === state.construction.projects[0].id,
        ),
    );
    assert.deepEqual(
        state.inventories,
        claimConstructionSpace(
            initial.inventories,
            scenario.settlementTileId,
            "wooden-house",
        ),
    );
    for (let pass = 0; pass < 4; pass++)
        assert.deepEqual(replanDeliveries(state, scenario), state.hauling);
    const forecast = previewWeek(state, withWorkforce(scenario, 0));
    assert.equal(forecast.usedHaulingPersonDays, 0);
    assert.equal(forecast.hauledKg, 0);
});

test("construction deliveries account for manual cargo promises and cannot promise one source to two sites", () => {
    const scenario = createSettlerScenario(398971269);
    const locations = deliveryLocations(scenario);
    const need = estimateConstruction("wooden-house").woodKg;
    let state = withMaterials(
        exhaustForests(createFarmstead(scenario)),
        { [TIMBER_ID]: need + 50 },
        locations.near,
    );
    state = applyCommand(state, scenario, {
        type: "order-haul",
        request: {
            fromTileId: locations.near,
            toTileId: scenario.settlementTileId,
            goodId: TIMBER_ID,
            quantity: 100,
        },
    });
    state = settlerOrder(state, scenario, "wooden-house");
    state = settlerOrder(
        state,
        scenario,
        "wooden-granary",
        locations.otherSite,
    );
    const tasks = activeAutoHauls(state.hauling);
    const first = state.construction.projects[0].id;
    const second = state.construction.projects[1].id;
    close(
        tasks
            .filter((task) => task.constructionId === first)
            .reduce((sum, task) => sum + remainingHaulQuantity(task), 0),
        need - 100,
    );
    close(
        tasks
            .filter((task) => task.constructionId === second)
            .reduce((sum, task) => sum + remainingHaulQuantity(task), 0),
        50,
    );
    close(
        state.hauling.orders
            .filter((task) => !task.cancelled)
            .reduce((sum, task) => sum + remainingHaulQuantity(task), 0),
        need + 50,
    );
    assert.equal(state.hauling.orders[0].constructionId, undefined);
    assert.deepEqual(replanDeliveries(state, scenario), state.hauling);
    let onSiteOnly = withMaterials(
        exhaustForests(createFarmstead(scenario)),
        { [TIMBER_ID]: need },
        scenario.settlementTileId,
    );
    onSiteOnly = settlerOrder(onSiteOnly, scenario, "wooden-house");
    onSiteOnly = settlerOrder(
        onSiteOnly,
        scenario,
        "wooden-granary",
        locations.otherSite,
    );
    assert.equal(activeAutoHauls(onSiteOnly.hauling).length, 0);
});

test("automatic deliveries retain partial work, replan depleted sources and cancel work for completed sites", () => {
    const scenario = createSettlerScenario(398971269);
    const locations = deliveryLocations(scenario);
    let state = withMaterials(
        exhaustForests(createFarmstead(scenario)),
        { [TIMBER_ID]: 100 },
        locations.near,
    );
    state = withMaterials(state, { [TIMBER_ID]: 200 }, locations.far);
    state = settlerOrder(state, scenario, "wooden-house");
    state = withPartialHaul(state, scenario);
    const partial = state.hauling.orders[0];
    assert.ok(partial.work.completedPersonDays > 0);
    assert.ok(remainingHaulQuantity(partial) > 0);
    assert.deepEqual(replanDeliveries(state, scenario), state.hauling);
    const pending = remainingHaulQuantity(partial);
    state = withMaterials(state, { [TIMBER_ID]: 0 }, locations.near);
    state = withMaterials(state, { [TIMBER_ID]: pending }, locations.third);
    const redirected = replanDeliveries(state, scenario);
    const cancelled = redirected.orders.find((task) => task.id === partial.id);
    assert.equal(cancelled.cancelled, true);
    close(cancelled.work.completedPersonDays, partial.work.completedPersonDays);
    assert.ok(
        activeAutoHauls(redirected).some(
            (task) => task.fromTileId === locations.third,
        ),
    );
    state = projectFarmsteadState({ ...state, hauling: redirected });
    state = withMaterials(
        state,
        { [TIMBER_ID]: estimateConstruction("wooden-house").woodKg },
        scenario.settlementTileId,
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    for (
        let turn = 0;
        turn < 5 &&
        state.sites.filter((site) => site.kind !== "caravan").length === 0;
        turn++
    )
        state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(
        state.sites.find((site) => site.kind !== "caravan").kind,
        "house",
    );
    assert.equal(activeAutoHauls(state.hauling).length, 0);
    assert.equal(previewWeek(state, scenario).hauledKg, 0);
});

test("a new construction site is supplied and completed from logging without manual hauling orders", () => {
    const scenario = createSettlerScenario(398971269);
    const locations = deliveryLocations(scenario);
    const workers = summarizePopulation(scenario.population).workforce;
    let state = createFarmstead(scenario);
    state = applyCommand(state, scenario, {
        type: "select-logging-site",
        tileId: locations.near,
    });
    state = settlerOrder(state, scenario, "wooden-house");
    assert.ok(state.hauling.orders.length > 0);
    let produced = 0;
    let consumed = 0;
    for (
        let turn = 0;
        turn < 80 &&
        state.sites.filter((site) => site.kind !== "caravan").length === 0;
        turn++
    ) {
        const untouched = structuredClone(state);
        const forecast = previewWeek(state, scenario);
        assert.deepEqual(state, untouched);
        state = applyCommand(state, scenario, { type: "advance-week" });
        assert.deepEqual(state.journal[0], forecast);
        produced += forecast.producedTimberKg;
        consumed += forecast.consumedTimberKg;
        close(timberKg(state.materials), produced - consumed);
        close(
            forecast.usedLoggingPersonDays +
                forecast.usedHaulingPersonDays +
                forecast.usedConstructionPersonDays +
                forecast.usedTravelPersonDays,
            forecast.labourBudget.usedPersonDays,
        );
        assert.ok(
            forecast.labourBudget.usedPersonDays <=
                forecast.labourBudget.availablePersonDays + 1e-8,
        );
    }
    assert.equal(
        state.sites.find((site) => site.kind !== "caravan").kind,
        "house",
    );
    close(consumed, estimateConstruction("wooden-house").woodKg);
    assert.ok(state.hauling.orders.length > 0);
    assert.ok(
        state.hauling.orders.every(
            (task) => task.constructionId === state.construction.projects[0].id,
        ),
    );
    assert.equal(activeAutoHauls(state.hauling).length, 0);
});

test("automatic construction supply waits when timber is absent or across an impassable river", () => {
    const scenario = createSettlerScenario(398971269);
    let state = withMaterials(
        exhaustForests(createFarmstead(scenario)),
        { [TIMBER_ID]: 1000 },
        deliveryLocations(scenario).across,
    );
    state = settlerOrder(state, scenario, "wooden-house");
    assert.equal(activeAutoHauls(state.hauling).length, 0);
    const forecast = previewWeek(state, scenario);
    assert.equal(forecast.hauledKg, 0);
    assert.equal(forecast.usedConstructionPersonDays, 0);
    assert.equal(forecast.consumedTimberKg, 0);
});

const { runWorkQueue } = require("../tmp/commonjs/farmstead/src/work-queue.js");
const queueTask = (id, blockedReason = null) => ({
    id,
    entityId: id,
    kind: "construction",
    name: id,
    blockedReason,
    priority: 2,
    status: blockedReason ? "blocked" : "ready",
    parentId: null,
    dependencies: [],
    dependencyMode: "all",
    requestedOutput: null,
    producedOutput: 0,
    usedPersonDays: 0,
});

test("round-robin persists its position so a small settlement cannot starve later jobs", () => {
    const sequence = [];
    let order = [];
    const tasks = () => [queueTask("a"), queueTask("b"), queueTask("c")];
    for (let week = 0; week < 6; week++) {
        const result = runWorkQueue({
            order,
            budget: { availablePersonDays: 0.5, usedPersonDays: 0 },
            tasks,
            execute: ({ task, budget, labourLimit }) => {
                sequence.push(task.id);
                close(labourLimit, 0.5);
                return {
                    ...budget,
                    usedPersonDays: budget.usedPersonDays + labourLimit,
                };
            },
        });
        order = result.order;
        close(result.budget.usedPersonDays, 0.5);
    }
    assert.deepEqual(sequence, ["a", "b", "c", "a", "b", "c"]);
});

test("blocked and zero-progress jobs do not hold labour or prevent other work", () => {
    const executed = [];
    const result = runWorkQueue({
        order: [],
        budget: { availablePersonDays: 3, usedPersonDays: 0 },
        tasks: () => [
            queueTask("blocked", "No materials"),
            queueTask("no-progress"),
            queueTask("ready"),
        ],
        execute: ({ task, budget, labourLimit }) => {
            executed.push(task.id);
            return task.id === "ready"
                ? {
                      ...budget,
                      usedPersonDays: budget.usedPersonDays + labourLimit,
                  }
                : budget;
        },
    });
    assert.ok(!executed.includes("blocked"));
    assert.ok(executed.includes("no-progress"));
    close(result.budget.usedPersonDays, 3);
    assert.deepEqual(
        result.allocations.map((entry) => entry.task.id),
        ["ready"],
    );
    const blocked = runWorkQueue({
        order: [],
        budget: { availablePersonDays: 3, usedPersonDays: 0 },
        tasks: () => [queueTask("blocked", "No materials")],
        execute: () => assert.fail("Blocked job executed"),
    });
    close(blocked.budget.usedPersonDays, 0);
    assert.equal(blocked.pending.length, 1);
});

test("the queue rejects work exceeding its allocation", () => {
    assert.throws(
        () =>
            runWorkQueue({
                order: [],
                budget: { availablePersonDays: 5, usedPersonDays: 0 },
                tasks: () => [queueTask("overspend")],
                execute: ({ budget }) => ({ ...budget, usedPersonDays: 2 }),
            }),
        /exceeded/,
    );
});

test("all manual workforce quota commands are rejected instead of silently changing scheduling", () => {
    const scenario = createSettlerScenario(398971269);
    const state = createFarmstead(scenario);
    for (const stage of ["field", "logging", "hauling", "construction"])
        assert.throws(
            () =>
                applyCommand(state, scenario, {
                    type: `set-${stage}-workers`,
                    workers: 1,
                }),
            /Unsupported/,
        );
    assert.equal("fieldWorkers" in state, false);
    for (const stage of ["logging", "hauling", "construction"])
        assert.equal("workers" in state[stage], false);
});

test("weekly crop biology runs once while many jobs compete for labour", () => {
    let state = chooseForest(matureCrop(), levktry);
    state = nextWeek(state);
    const before = summary(state).standingKg;
    const report = previewWeek(state, levktry);
    assert.ok(report.usedLoggingPersonDays > 1);
    close(report.fieldLossKg, 35.15625 * levktry.fields.length);
    state = nextWeek(state);
    close(
        summary(state).standingKg -
            state.fields.plots
                .flatMap((plot) => plot.cohorts)
                .reduce((sum, cohort) => sum + (cohort.lossProgressKg ?? 0), 0),
        before * 0.95,
    );
    close(
        summary(state).standingKg + summary(state).lostKg,
        getFieldPlan(levktry).grossHarvestKg,
    );
});

const {
    harvestableTimberCubicMeters,
    initialNaturalResources,
} = require("../tmp/commonjs/farmstead/src/forest-resources.js");
const TIMBER_KG_PER_RAW_CUBIC_METER = 250; // Expected output for the fixture cell quality (50%).
const forestVolume = (state, tileId) =>
    harvestableTimberCubicMeters(
        cellInventory(state.inventories, tileId).naturalResources,
    );
const withForestVolume = (state, tileId, volume) =>
    projectFarmsteadState({
        ...state,
        inventories: setCellInventory(state.inventories, tileId, {
            ...cellInventory(state.inventories, tileId),
            naturalResources: {
                ...cellInventory(state.inventories, tileId).naturalResources,
                harvestableTimberCubicMeters: volume,
            },
        }),
    });
test("each forest cell starts with finite suitable raw timber proportional to cell area, separate from building stock", () => {
    const scenario = createSettlerScenario(398971269);
    const state = createFarmstead(scenario);
    for (const tile of scenario.tiles)
        close(forestVolume(state, tile.id), tile.terrain === "forest" ? 80 : 0);
    close(timberKg(state.materials), 0);
    const forest = scenario.tiles.find((tile) => tile.terrain === "forest");
    close(
        harvestableTimberCubicMeters(initialNaturalResources(forest, 200)),
        320,
    );
    close(
        forestVolume(state, forest.id) * TIMBER_KG_PER_RAW_CUBIC_METER,
        20000,
    );
    assert.deepEqual(createFarmstead(scenario), state);
});

test("logging consumes only local raw timber in proportion to actual labour and preserves preview purity", () => {
    const scenario = withWorkforce(createSettlerScenario(398971269), 1);
    let state = chooseForest(createFarmstead(scenario), scenario);
    const source = state.logging.tileId;
    const other = scenario.tiles.find(
        (tile) => tile.terrain === "forest" && tile.id !== source,
    ).id;
    const before = structuredClone(state);
    const forecast = previewWeek(state, scenario);
    assert.deepEqual(state, before);
    assert.ok(forecast.usedLoggingPersonDays < 5);
    assert.ok(forecast.usedTravelPersonDays > 0);
    close(
        forecast.producedTimberKg,
        forecast.usedLoggingPersonDays * TIMBER_KG_PER_PERSON_DAY,
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.deepEqual(state.journal[0], forecast);
    close(
        (forestVolume(before, source) - forestVolume(state, source)) *
            TIMBER_KG_PER_RAW_CUBIC_METER,
        forecast.producedTimberKg,
    );
    close(
        timberKg(cellInventory(state.inventories, source).materials),
        forecast.producedTimberKg,
    );
    close(forestVolume(state, other), forestVolume(before, other));
    close(timberKg(cellInventory(state.inventories, other).materials), 0);
});

test("an exhausted logging site produces nothing, frees labour for hauling and construction, and never refills itself", () => {
    const scenario = createSettlerScenario(398971269);
    let state = chooseForest(
        exhaustForests(createFarmstead(scenario)),
        scenario,
    );
    const source = state.logging.tileId;
    const outputKg = TIMBER_KG_PER_PERSON_DAY / 2;
    state = withForestVolume(
        state,
        source,
        outputKg / TIMBER_KG_PER_RAW_CUBIC_METER,
    );
    state = settlerOrder(state, scenario, "wooden-house");
    state = applyCommand(state, scenario, { type: "advance-week" });
    const report = state.journal[0];
    close(report.producedTimberKg, outputKg);
    close(report.usedLoggingPersonDays, 0.5);
    close(forestVolume(state, source), 0);
    assert.ok(report.usedHaulingPersonDays > 0);
    close(report.usedConstructionPersonDays, 0);
    assert.ok(
        report.labourBudget.usedPersonDays <
            report.labourBudget.availablePersonDays,
    );
    close(report.consumedTimberKg, 0);
    close(timberKg(report.materials), outputKg);
    assert.equal(
        state.territory.tiles.find((tile) => tile.id === source).terrain,
        "meadow",
    );
    assert.equal(state.logging.tileId, null);
    assert.ok(
        !report.pendingWork.some(
            (task) => task.kind === "production" && task.entityId === source,
        ),
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].producedTimberKg, 0);
    close(state.journal[0].labourBudget.usedPersonDays, 0);
    close(forestVolume(state, source), 0);
    const next = scenario.tiles.find(
        (tile) => tile.terrain === "forest" && tile.id !== source,
    ).id;
    state = withForestVolume(state, next, 80);
    state = applyCommand(state, scenario, {
        type: "select-logging-site",
        tileId: next,
    });
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.ok(state.journal[0].producedTimberKg > 0);
    assert.ok(forestVolume(state, next) < 80);
    close(forestVolume(state, source), 0);
});

test("queued, paused and unavailable logging labour do not consume standing resources; reset restores the forest", () => {
    const scenario = createSettlerScenario(398971269);
    let state = chooseForest(createFarmstead(scenario), scenario);
    const source = state.logging.tileId;
    close(forestVolume(state, source), 80);
    state = applyCommand(state, withWorkforce(scenario, 0), {
        type: "advance-week",
    });
    close(forestVolume(state, source), 80);
    state = applyCommand(state, scenario, {
        type: "set-logging-active",
        active: false,
    });
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(forestVolume(state, source), 80);
    state = applyCommand(state, scenario, {
        type: "set-logging-active",
        active: true,
    });
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.ok(forestVolume(state, source) < 80);
    state = applyCommand(state, scenario, { type: "reset" });
    close(forestVolume(state, source), 80);
    close(timberKg(state.materials), 0);
    assert.throws(
        () => withForestVolume(state, source, -1),
        /Invalid cell stock/,
    );
});

test("higher priorities run first and completed dependencies unlock downstream jobs in the same budget", () => {
    let jobs = [
        {
            ...queueTask("consumer"),
            priority: 3,
            dependencies: [{ jobId: "producer", condition: "completed" }],
        },
        { ...queueTask("low"), priority: 1 },
        { ...queueTask("producer"), priority: 3 },
    ];
    const sequence = [];
    const result = runWorkQueue({
        order: [],
        budget: { availablePersonDays: 3, usedPersonDays: 0 },
        tasks: () => jobs,
        execute: ({ task, budget, labourLimit }) => {
            sequence.push(task.id);
            jobs = jobs.map((job) =>
                job.id === task.id
                    ? { ...job, status: "completed", producedOutput: 1 }
                    : job,
            );
            return {
                ...budget,
                usedPersonDays: budget.usedPersonDays + labourLimit,
            };
        },
    });
    assert.deepEqual(sequence, ["producer", "consumer", "low"]);
    close(result.budget.usedPersonDays, 3);
});

test("invalid dependency graphs fail explicitly", () => {
    for (const jobs of [
        [
            {
                ...queueTask("a"),
                dependencies: [{ jobId: "missing", condition: "completed" }],
            },
        ],
        [
            {
                ...queueTask("a"),
                dependencies: [{ jobId: "b", condition: "completed" }],
            },
            {
                ...queueTask("b"),
                dependencies: [{ jobId: "a", condition: "completed" }],
            },
        ],
    ])
        assert.throws(
            () =>
                runWorkQueue({
                    order: [],
                    budget: { availablePersonDays: 1, usedPersonDays: 0 },
                    tasks: () => jobs,
                    execute: () => assert.fail("Invalid graph executed"),
                }),
            /dependency/,
        );
});

test("ordering construction creates persistent extraction and delivery jobs and completes without manual logging or hauling", () => {
    const scenario = createSettlerScenario(398971269);
    let state = settlerOrder(
        createFarmstead(scenario),
        scenario,
        "wooden-house",
    );
    assert.equal(state.logging.tileId, null);
    const root = state.work.jobs.find((job) => job.kind === "construction");
    const extraction = state.work.jobs.find((job) => job.kind === "production");
    const delivery = state.work.jobs.find((job) => job.kind === "hauling");
    assert.equal(extraction.parentId, root.id);
    assert.equal(delivery.parentId, root.id);
    assert.ok(
        delivery.dependencies.some(
            (dependency) => dependency.jobId === extraction.id,
        ),
    );
    assert.ok(
        root.dependencies.some(
            (dependency) => dependency.jobId === delivery.id,
        ),
    );
    const original = structuredClone(state);
    for (let pass = 0; pass < 3; pass++) {
        const plan = planSettlementJobs({
            ...state,
            scenario,
            fieldLabour: new Map(),
        });
        assert.deepEqual(plan.work, state.work);
        assert.deepEqual(plan.hauling, state.hauling);
    }
    let produced = 0,
        used = 0;
    for (
        let turn = 0;
        turn < 100 &&
        !state.sites.filter((site) => site.kind !== "caravan").length;
        turn++
    ) {
        const untouched = structuredClone(state);
        const forecast = previewWeek(state, scenario);
        assert.deepEqual(state, untouched);
        state = applyCommand(state, scenario, { type: "advance-week" });
        assert.deepEqual(state.journal[0], forecast);
        produced += forecast.producedTimberKg;
        used += forecast.labourBudget.usedPersonDays;
        close(
            forecast.workAllocations.reduce(
                (sum, entry) =>
                    sum + entry.personDays + (entry.travelPersonDays ?? 0),
                0,
            ),
            forecast.labourBudget.usedPersonDays,
        );
    }
    assert.equal(
        state.sites.find((site) => site.kind !== "caravan").kind,
        "house",
    );
    close(produced, estimateConstruction("wooden-house").woodKg);
    close(timberKg(state.materials), 0);
    close(
        state.work.jobs.reduce(
            (sum, job) =>
                sum + job.usedPersonDays + (job.travelPersonDays ?? 0),
            0,
        ),
        used,
    );
    close(
        Object.keys(original.inventories).reduce(
            (sum, id) =>
                sum + forestVolume(original, id) - forestVolume(state, id),
            0,
        ) * TIMBER_KG_PER_RAW_CUBIC_METER,
        produced,
    );
    assert.equal(
        state.work.jobs.find((job) => job.id === root.id).status,
        "completed",
    );
    assert.ok(
        state.work.jobs
            .filter((job) => job.parentId === root.id)
            .every((job) => ["completed", "cancelled"].includes(job.status)),
    );
    close(previewWeek(state, scenario).producedTimberKg, 0);
});

test("construction priority propagates to dependencies and reallocates scarce shared materials", () => {
    const scenario = createSettlerScenario(398971269);
    const locations = deliveryLocations(scenario);
    let state = withMaterials(
        exhaustForests(createFarmstead(scenario)),
        { [TIMBER_ID]: 100 },
        locations.near,
    );
    state = settlerOrder(state, scenario, "wooden-house");
    state = settlerOrder(
        state,
        scenario,
        "wooden-granary",
        locations.otherSite,
    );
    const builds = state.work.jobs.filter((job) => job.kind === "construction");
    state = applyCommand(state, scenario, {
        type: "set-work-priority",
        jobId: builds[1].id,
        priority: 3,
    });
    const report = previewWeek(state, scenario);
    assert.ok(
        report.workAllocations
            .filter((entry) => entry.task.kind === "construction")
            .every((entry) => entry.task.id === builds[1].id),
    );
    const cost = estimateConstruction("wooden-granary");
    const consumed = report.consumedTimberKg;
    assert.ok(consumed > 0 && consumed <= 100);
    close(consumed / 0.5, Math.round(consumed / 0.5));
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.construction.projects[0].consumedResources[TIMBER_ID] ?? 0, 0);
    close(
        state.construction.projects[1].consumedResources[TIMBER_ID] ?? 0,
        consumed,
    );
    close(timberKg(state.materials), 100 - consumed);
    assert.ok(
        state.work.jobs
            .filter((job) => job.parentId === builds[1].id)
            .every((job) => job.priority === 3),
    );
    const child = state.work.jobs.find((job) => job.parentId === builds[0].id);
    if (child && !["completed", "cancelled"].includes(child.status))
        assert.throws(
            () =>
                applyCommand(state, scenario, {
                    type: "set-work-priority",
                    jobId: child.id,
                    priority: 1,
                }),
            /inherits/,
        );
    assert.throws(
        () =>
            applyCommand(state, scenario, {
                type: "set-work-priority",
                jobId: builds[0].id,
                priority: 100,
            }),
        /Invalid/,
    );
});

test("automatic extraction inherits high priority and preempts unrelated low-priority work", () => {
    const scenario = createSettlerScenario(398971269);
    let state = chooseForest(createFarmstead(scenario), scenario);
    const manual = state.work.jobs.find((job) => job.kind === "production");
    state = applyCommand(state, scenario, {
        type: "set-work-priority",
        jobId: manual.id,
        priority: 1,
    });
    state = settlerOrder(state, scenario, "wooden-house");
    const root = state.work.jobs.find((job) => job.kind === "construction");
    state = applyCommand(state, scenario, {
        type: "set-work-priority",
        jobId: root.id,
        priority: 3,
    });
    assert.ok(
        state.work.jobs
            .filter((job) => job.parentId === root.id)
            .every((job) => job.priority === 3),
    );
    const report = previewWeek(state, scenario);
    assert.ok(report.usedLoggingPersonDays > 0);
    assert.ok(
        report.workAllocations.every((entry) => entry.task.priority === 3),
    );
    close(
        report.workAllocations.find((entry) => entry.task.id === manual.id)
            ?.personDays ?? 0,
        0,
    );
});

test("automatic supply splits extraction across forests and never promises more raw timber than exists", () => {
    const scenario = createSettlerScenario(398971269);
    const near = deliveryLocations(scenario).near;
    const far = deliveryLocations(scenario).far;
    let state = withForestVolume(
        exhaustForests(createFarmstead(scenario)),
        near,
        0.01,
    );
    state = withForestVolume(state, far, 0.02);
    state = settlerOrder(state, scenario, "wooden-house");
    const producers = state.work.jobs.filter(
        (job) => job.kind === "production",
    );
    assert.equal(producers.length, 2);
    close(
        producers.reduce((sum, job) => sum + job.requestedOutput, 0),
        7.5,
    );
    const report = previewWeek(state, scenario);
    close(report.producedTimberKg, 7.5);
    close(report.consumedTimberKg, 0);
    close(timberKg(report.materials), 7.5);
    assert.ok(
        report.labourBudget.usedPersonDays <
            report.labourBudget.availablePersonDays,
    );
    assert.ok(
        report.pendingWork.some(
            (job) => job.kind === "construction" && job.blockedReason,
        ),
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(forestVolume(state, near), 0);
    close(forestVolume(state, far), 0);
    close(previewWeek(state, scenario).producedTimberKg, 0);
});

test("future extraction is replanned when its forest disappears without losing completed work or duplicating promises", () => {
    const scenario = createSettlerScenario(398971269);
    let state = settlerOrder(
        createFarmstead(scenario),
        scenario,
        "wooden-house",
    );
    state = applyCommand(state, withWorkforce(scenario, 0.1), {
        type: "advance-week",
    });
    const producer = state.work.jobs.find(
        (job) => job.kind === "production" && job.usedPersonDays > 0,
    );
    assert.ok(producer.producedOutput > 0);
    state = withForestVolume(state, producer.entityId, 0);
    const plan = planSettlementJobs({
        ...state,
        scenario,
        fieldLabour: new Map(),
    });
    const cancelled = plan.work.jobs.find((job) => job.id === producer.id);
    assert.equal(cancelled.status, "cancelled");
    close(cancelled.producedOutput, producer.producedOutput);
    close(cancelled.usedPersonDays, producer.usedPersonDays);
    assert.ok(
        plan.work.jobs.some(
            (job) =>
                job.kind === "production" &&
                job.status === "ready" &&
                job.entityId !== producer.entityId,
        ),
    );
    const remaining =
        state.construction.projects[0].assembly.requiredInput -
        (state.construction.projects[0].consumedResources[TIMBER_ID] ?? 0);
    close(
        activeAutoHauls(plan.hauling).reduce(
            (sum, order) => sum + remainingHaulQuantity(order),
            0,
        ),
        remaining,
    );
});

test("new on-site materials cancel unnecessary extraction and delivery without refunding completed work", () => {
    const scenario = createSettlerScenario(398971269);
    let state = settlerOrder(
        createFarmstead(scenario),
        scenario,
        "wooden-house",
    );
    state = applyCommand(state, withWorkforce(scenario, 0.1), {
        type: "advance-week",
    });
    const producer = state.work.jobs.find(
        (job) => job.kind === "production" && job.usedPersonDays > 0,
    );
    const pendingHaul = state.hauling.orders.find(
        (order) => order.producerJobId === producer.id,
    );
    const remaining =
        state.construction.projects[0].assembly.requiredInput -
        (state.construction.projects[0].consumedResources[TIMBER_ID] ?? 0);
    state = withMaterials(
        state,
        { [TIMBER_ID]: remaining },
        scenario.settlementTileId,
    );
    const beforeVolume = forestVolume(state, producer.entityId);
    for (
        let week = 0;
        week < 10 &&
        !state.sites.filter((site) => site.kind !== "caravan").length;
        week++
    )
        state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(
        state.sites.find((site) => site.kind !== "caravan").kind,
        "house",
    );
    assert.equal(
        state.work.jobs.find((job) => job.id === producer.id).status,
        "cancelled",
    );
    close(
        state.work.jobs.find((job) => job.id === producer.id).usedPersonDays,
        producer.usedPersonDays,
    );
    close(
        state.work.jobs.find((job) => job.id === producer.id).producedOutput,
        producer.producedOutput,
    );
    assert.equal(
        state.hauling.orders.find((order) => order.id === pendingHaul.id)
            .cancelled,
        true,
    );
    close(forestVolume(state, producer.entityId), beforeVolume);
    close(previewWeek(state, scenario).producedTimberKg, 0);
    assert.ok(
        state.work.jobs
            .filter((job) => job.parentId)
            .every((job) => ["completed", "cancelled"].includes(job.status)),
    );
});

const demandForest = (
    state,
    scenario,
    tileId = deliveryLocations(scenario).near,
) => applyCommand(state, scenario, { type: "select-logging-site", tileId });
const reserveStock = (state, scenario, tileId, quantity, goodId = TIMBER_ID) =>
    applyCommand(state, scenario, {
        type: "set-stock-reservation",
        request: { tileId, goodId, quantity },
    });
const localTimber = (state, tileId) =>
    timberKg(cellInventory(state.inventories, tileId).materials);

test("new logging defaults to on-demand and leaves the forest and labour untouched without consumers or reservations", () => {
    const scenario = createSettlerScenario(398971269);
    let state = demandForest(createFarmstead(scenario), scenario);
    const job = state.work.jobs.find((entry) => entry.kind === "production");
    assert.equal(job.priority, workPriorities.onDemand);
    for (let turn = 0; turn < 3; turn++) {
        const report = previewWeek(state, scenario);
        close(report.producedTimberKg, 0);
        close(report.usedLoggingPersonDays, 0);
        assert.match(
            report.work.jobs.find((entry) => entry.id === job.id).blockedReason,
            /потребност/,
        );
        state = applyCommand(state, scenario, { type: "advance-week" });
    }
    close(forestVolume(state, job.entityId), 80);
    close(timberKg(state.materials), 0);
});

test("on-demand priority runs after normal and before low, and blocked demand does not hold labour", () => {
    let jobs = [
        { ...queueTask("low"), priority: workPriorities.low },
        { ...queueTask("demand"), priority: workPriorities.onDemand },
        { ...queueTask("normal"), priority: workPriorities.normal },
    ];
    const sequence = [];
    runWorkQueue({
        order: [],
        budget: { availablePersonDays: 3, usedPersonDays: 0 },
        tasks: () => jobs,
        execute: ({ task, budget, labourLimit }) => {
            sequence.push(task.id);
            jobs = jobs.map((job) =>
                job.id === task.id ? { ...job, status: "completed" } : job,
            );
            return {
                ...budget,
                usedPersonDays: budget.usedPersonDays + labourLimit,
            };
        },
    });
    assert.deepEqual(sequence, ["normal", "demand", "low"]);
});

test("a demand-only logging job supplies a consumer and stops exactly when construction no longer needs timber", () => {
    const scenario = createSettlerScenario(398971269);
    let state = settlerOrder(
        demandForest(createFarmstead(scenario), scenario),
        scenario,
        "wooden-house",
    );
    const provider = state.work.jobs.find(
        (job) => job.kind === "production" && job.parentId === null,
    );
    assert.ok(
        state.hauling.orders.some(
            (order) => order.producerJobId === provider.id,
        ),
    );
    let produced = 0;
    for (
        let turn = 0;
        turn < 100 &&
        !state.sites.filter((site) => site.kind !== "caravan").length;
        turn++
    ) {
        state = applyCommand(state, scenario, { type: "advance-week" });
        produced += state.journal[0].producedTimberKg;
    }
    assert.equal(
        state.sites.find((site) => site.kind !== "caravan").kind,
        "house",
    );
    close(produced, estimateConstruction("wooden-house").woodKg);
    assert.ok(
        state.work.jobs.find((job) => job.id === provider.id).usedPersonDays >
            0,
    );
    close(timberKg(state.materials), 0);
    close(previewWeek(state, scenario).producedTimberKg, 0);
});

test("warehouse reservation uses existing stock first, produces only its deficit and stops after delivery", () => {
    const scenario = createSettlerScenario(398971269);
    const source = deliveryLocations(scenario).near;
    let state = demandForest(
        withMaterials(createFarmstead(scenario), { [TIMBER_ID]: 40 }, source),
        scenario,
    );
    state = reserveStock(state, scenario, scenario.settlementTileId, 100);
    const before = structuredClone(state);
    const report = previewWeek(state, scenario);
    assert.deepEqual(state, before);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.deepEqual(state.journal[0], report);
    close(report.producedTimberKg, 60);
    close(localTimber(state, scenario.settlementTileId), 100);
    close(previewWeek(state, scenario).producedTimberKg, 0);
    assert.ok(
        report.workAllocations.every(
            (entry) => entry.task.priority === workPriorities.onDemand,
        ),
    );
});

test("consumer demand and warehouse reservation are additive without double-promising a shared demand-only producer", () => {
    const scenario = createSettlerScenario(398971269);
    let state = demandForest(createFarmstead(scenario), scenario);
    state = reserveStock(state, scenario, scenario.settlementTileId, 200);
    state = settlerOrder(state, scenario, "wooden-house");
    let produced = 0;
    for (
        let turn = 0;
        turn < 100 &&
        (!state.sites.filter((site) => site.kind !== "caravan").length ||
            localTimber(state, scenario.settlementTileId) < 200 - 1e-8);
        turn++
    ) {
        state = applyCommand(state, scenario, { type: "advance-week" });
        produced += state.journal[0].producedTimberKg;
    }
    assert.equal(
        state.sites.find((site) => site.kind !== "caravan").kind,
        "house",
    );
    close(localTimber(state, scenario.settlementTileId), 200);
    close(produced, estimateConstruction("wooden-house").woodKg + 200);
    close(previewWeek(state, scenario).producedTimberKg, 0);
});

test("one demand-only producer fills multiple warehouse goals and resumes only for a new shortfall", () => {
    const scenario = createSettlerScenario(398971269);
    const other = deliveryLocations(scenario).otherSite;
    let state = demandForest(createFarmstead(scenario), scenario);
    state = reserveStock(state, scenario, scenario.settlementTileId, 100);
    state = reserveStock(state, scenario, other, 150);
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(localTimber(state, scenario.settlementTileId), 100);
    close(localTimber(state, other), 150);
    close(state.journal[0].producedTimberKg, 250);
    close(previewWeek(state, scenario).producedTimberKg, 0);
    state = withMaterials(
        state,
        { [TIMBER_ID]: 70 },
        scenario.settlementTileId,
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].producedTimberKg, 30);
    close(localTimber(state, scenario.settlementTileId), 100);
});

test("deleting or reducing a reservation cancels surplus future work while preserving already produced stock", () => {
    const scenario = createSettlerScenario(398971269);
    let state = reserveStock(
        createFarmstead(scenario),
        scenario,
        scenario.settlementTileId,
        100,
    );
    state = applyCommand(state, withWorkforce(scenario, 0.1), {
        type: "advance-week",
    });
    const produced = timberKg(state.materials);
    assert.ok(produced > 0);
    state = reserveStock(state, scenario, scenario.settlementTileId, 5);
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].producedTimberKg, 0);
    close(localTimber(state, scenario.settlementTileId), 5);
    close(timberKg(state.materials), produced);
    state = reserveStock(state, scenario, scenario.settlementTileId, 0);
    assert.equal(state.reservations.length, 0);
    close(previewWeek(state, scenario).producedTimberKg, 0);
});

test("reservations can produce timber locally without transport and cannot consume an exhausted forest", () => {
    const scenario = createSettlerScenario(398971269);
    const tile = deliveryLocations(scenario).near;
    let state = reserveStock(createFarmstead(scenario), scenario, tile, 25);
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(localTimber(state, tile), 25);
    close(state.journal[0].producedTimberKg, 25);
    close(state.journal[0].hauledKg, 0);
    close(previewWeek(state, scenario).producedTimberKg, 0);
    state = reserveStock(
        exhaustForests(createFarmstead(scenario)),
        scenario,
        scenario.settlementTileId,
        100,
    );
    const blocked = previewWeek(state, scenario);
    close(blocked.producedTimberKg, 0);
    close(blocked.labourBudget.usedPersonDays, 0);
});

test("food warehouse targets account for manual deliveries and replenish only from available physical food", () => {
    const scenario = createSettlerScenario(398971269);
    const source = deliveryLocations(scenario).near;
    let state = withFoodStock(
        createFarmstead(scenario),
        { [grainId]: 500 },
        source,
    );
    state = applyCommand(state, scenario, {
        type: "order-haul",
        request: {
            fromTileId: source,
            toTileId: scenario.settlementTileId,
            goodId: grainId,
            quantity: wholeGrain(20),
        },
    });
    state = reserveStock(
        state,
        scenario,
        scenario.settlementTileId,
        wholeGrain(100),
        grainId,
    );
    const reserved = state.hauling.orders.filter(
        (order) => order.stockReservationId && !order.cancelled,
    );
    close(
        reserved.reduce((sum, order) => sum + remainingHaulQuantity(order), 0),
        wholeGrain(100) - wholeGrain(20),
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(
        cellInventory(state.inventories, scenario.settlementTileId).food[
            grainId
        ],
        wholeGrain(100),
    );
    close(state.journal[0].producedTimberKg, 0);
    assert.throws(
        () => reserveStock(state, scenario, scenario.settlementTileId, -1),
        /Invalid stock reservation/,
    );
});

test("demand replenishment receives actual labour before low-priority hauling and releases it after the target is met", () => {
    const scenario = withWorkforce(createSettlerScenario(398971269), 0.2);
    const source = deliveryLocations(scenario).far;
    let state = withFoodStock(
        createFarmstead(scenario),
        { [grainId]: 500 },
        source,
    );
    state = demandForest(state, scenario);
    state = applyCommand(state, scenario, {
        type: "order-haul",
        request: {
            fromTileId: source,
            toTileId: scenario.settlementTileId,
            goodId: grainId,
            quantity: wholeGrain(100),
        },
    });
    const low = state.work.jobs.find((job) => job.kind === "hauling");
    state = applyCommand(state, scenario, {
        type: "set-work-priority",
        jobId: low.id,
        priority: workPriorities.low,
    });
    state = reserveStock(state, scenario, scenario.settlementTileId, 20);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.ok(state.journal[0].producedTimberKg > 0);
    const allocations = state.journal[0].workAllocations;
    const productionIndex = allocations.findIndex(
        (entry) => entry.task.kind === "production",
    );
    const lowIndex = allocations.findIndex((entry) => entry.task.id === low.id);
    assert.ok(productionIndex >= 0);
    assert.ok(lowIndex < 0 || productionIndex < lowIndex);
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(localTimber(state, scenario.settlementTileId), 20);
    assert.ok(
        [...allocations, ...state.journal[0].workAllocations].some(
            (entry) => entry.task.id === low.id && entry.personDays > 0,
        ),
    );
});

test("the seed reserve is an actual warehouse target and deleting it persists until reset", () => {
    let state = createFarmstead(levktry);
    const reservation = state.reservations.find(
        (entry) => entry.goodId === grainId,
    );
    close(
        reservation.quantity * getGoodMassKg(grainId),
        getFieldPlan(levktry).seedKg,
    );
    state = reserveStock(state, levktry, reservation.tileId, 0, grainId);
    state = nextWeek(state);
    assert.equal(state.reservations.length, 0);
    state = applyCommand(state, levktry, { type: "reset" });
    assert.equal(state.reservations.length, 1);
    assert.throws(
        () =>
            reserveStock(
                state,
                levktry,
                levktry.tiles.find((tile) => tile.terrain === "river").id,
                100,
            ),
        /dry-land/,
    );
});

test("a warehouse goal is a replenishment target, not a lock preventing a low-priority consumer from using stock", () => {
    const scenario = createSettlerScenario(398971269);
    const camp = scenario.settlementTileId;
    const other = deliveryLocations(scenario).otherSite;
    let state = demandForest(
        withMaterials(createFarmstead(scenario), { [TIMBER_ID]: 100 }, camp),
        scenario,
    );
    state = reserveStock(state, scenario, camp, 100);
    state = applyCommand(state, scenario, {
        type: "order-haul",
        request: {
            fromTileId: camp,
            toTileId: other,
            goodId: TIMBER_ID,
            quantity: 20,
        },
    });
    const order = state.hauling.orders.find(
        (entry) => !entry.stockReservationId && !entry.constructionId,
    );
    state = applyCommand(state, scenario, {
        type: "set-work-priority",
        jobId: `haul:${order.id}`,
        priority: workPriorities.low,
    });
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].producedTimberKg, 20);
    close(localTimber(state, camp), 100);
    close(localTimber(state, other), 20);
});

test("several homes in one cell add bed capacity and further buildings remain available after completion", () => {
    const scenario = withWorkforce(createSettlerScenario(398971269), 50);
    const camp = scenario.settlementTileId;
    const need =
        estimateConstruction("wooden-house").woodKg *
        scenario.households.length;
    let state = withMaterials(
        createFarmstead(scenario),
        { [TIMBER_ID]: need },
        camp,
    );
    for (const household of scenario.households)
        state = settlerOrder(state, scenario, "wooden-house", camp);
    assert.equal(
        state.construction.projects.length,
        scenario.households.length,
    );
    assert.equal(
        new Set(state.construction.projects.map((project) => project.name))
            .size,
        scenario.households.length,
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        scenario.households.length,
    );
    assert.ok(state.sites.every((site) => site.tileId === camp));
    close(state.journal[0].consumedTimberKg, need);
    const {
        getHousingStatus,
    } = require("../tmp/commonjs/farmstead/src/housing.js");
    assert.equal(
        getHousingStatus(scenario, state).permanentResidents,
        summarizePopulation(scenario.population).residents,
    );
    state = settlerOrder(state, scenario, "wooden-granary", camp);
    state = settlerOrder(state, scenario, "wooden-granary", camp);
    assert.equal(
        state.construction.projects.filter(
            (project) => project.completedAtWeek === null,
        ).length,
        2,
    );
});

test("two granaries in one cell add their capacities while shared food spoils only once", () => {
    const scenario = createSettlerScenario(398971269);
    const camp = scenario.settlementTileId;
    const estimate = estimateConstruction("wooden-granary");
    let state = withMaterials(
        createFarmstead(scenario),
        { [TIMBER_ID]: 2 * estimate.woodKg },
        camp,
    );
    const before = cellFoodStore(
        scenario,
        state.sites,
        camp,
        state.stock,
    ).capacityKg;
    state = settlerOrder(state, scenario, "wooden-granary", camp);
    state = settlerOrder(state, scenario, "wooden-granary", camp);
    let consumed = 0;
    for (
        let turn = 0;
        turn < 10 &&
        state.sites.filter((site) => site.kind !== "caravan").length < 2;
        turn++
    ) {
        state = applyCommand(state, scenario, { type: "advance-week" });
        consumed += state.journal[0].consumedTimberKg;
        assert.ok(
            state.journal[0].labourBudget.usedPersonDays <=
                state.journal[0].labourBudget.availablePersonDays + 1e-8,
        );
    }
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        2,
    );
    close(consumed, 2 * estimate.woodKg);
    close(localTimber(state, camp), 0);
    const store = cellFoodStore(scenario, state.sites, camp, {
        [grainId]: 1000,
    });
    close(store.capacityKg, before + 24000);
    close(
        applyFoodStorageLoss(
            { [grainId]: 1000 / getGoodMassKg(grainId) },
            store,
            store.daysPerMonth,
        ).stock[grainId] * getGoodMassKg(grainId),
        990,
    );
});

test("projects sharing a cell allocate scarce on-site timber by priority and never consume it twice", () => {
    const scenario = createSettlerScenario(398971269);
    const camp = scenario.settlementTileId;
    let state = withMaterials(
        exhaustForests(createFarmstead(scenario)),
        { [TIMBER_ID]: 100 },
        camp,
    );
    state = settlerOrder(state, scenario, "wooden-granary", camp);
    state = settlerOrder(state, scenario, "wooden-granary", camp);
    const projects = state.construction.projects;
    state = applyCommand(state, scenario, {
        type: "set-work-priority",
        jobId: `build:${projects[1].id}`,
        priority: workPriorities.high,
    });
    state = applyCommand(state, scenario, { type: "advance-week" });
    const cost = estimateConstruction("wooden-granary");
    const consumed = state.journal[0].consumedTimberKg;
    assert.ok(consumed > 0 && consumed <= 100);
    close(consumed / 0.5, Math.round(consumed / 0.5));
    close(state.construction.projects[0].consumedResources[TIMBER_ID] ?? 0, 0);
    close(
        state.construction.projects[1].consumedResources[TIMBER_ID] ?? 0,
        consumed,
    );
    close(localTimber(state, camp), 100 - consumed);
    close(state.journal[0].producedTimberKg, 0);
});

test("automatic deliveries to two projects in the same cell promise and move only their combined material need", () => {
    const scenario = createSettlerScenario(398971269);
    const camp = scenario.settlementTileId;
    const source = deliveryLocations(scenario).near;
    const need = 2 * estimateConstruction("wooden-granary").woodKg;
    let state = withMaterials(
        exhaustForests(createFarmstead(scenario)),
        { [TIMBER_ID]: need + 25 },
        source,
    );
    state = settlerOrder(state, scenario, "wooden-granary", camp);
    state = settlerOrder(state, scenario, "wooden-granary", camp);
    close(
        activeAutoHauls(state.hauling).reduce(
            (sum, order) => sum + remainingHaulQuantity(order),
            0,
        ),
        need,
    );
    let moved = 0;
    for (
        let turn = 0;
        turn < 10 &&
        state.sites.filter((site) => site.kind !== "caravan").length < 2;
        turn++
    ) {
        state = applyCommand(state, scenario, { type: "advance-week" });
        moved += state.journal[0].hauledKg;
        close(state.journal[0].producedTimberKg, 0);
    }
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        2,
    );
    close(moved, need);
    close(localTimber(state, source), 25);
    assert.equal(activeAutoHauls(state.hauling).length, 0);
});

test("two same-cell building orders complete from automatic extraction without manual logging or transfers", () => {
    const scenario = createSettlerScenario(398971269);
    const camp = scenario.settlementTileId;
    let state = settlerOrder(
        createFarmstead(scenario),
        scenario,
        "wooden-granary",
        camp,
    );
    state = settlerOrder(state, scenario, "wooden-granary", camp);
    const snapshot = structuredClone(state);
    const first = previewWeek(state, scenario);
    assert.deepEqual(state, snapshot);
    let produced = 0,
        consumed = 0;
    for (
        let turn = 0;
        turn < 100 &&
        state.sites.filter((site) => site.kind !== "caravan").length < 2;
        turn++
    ) {
        state = applyCommand(state, scenario, { type: "advance-week" });
        if (turn === 0) assert.deepEqual(state.journal[0], first);
        produced += state.journal[0].producedTimberKg;
        consumed += state.journal[0].consumedTimberKg;
    }
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        2,
    );
    assert.ok(state.sites.every((site) => site.tileId === camp));
    assert.equal(
        new Set(
            state.sites
                .filter((site) => site.kind !== "caravan")
                .map((site) => site.name),
        ).size,
        2,
    );
    close(produced, 2 * estimateConstruction("wooden-granary").woodKg);
    close(consumed, produced);
    close(previewWeek(state, scenario).producedTimberKg, 0);
});

const {
    scenarioWithTerritory,
} = require("../tmp/commonjs/farmstead/src/territory-state.js");
const currentTile = (state, id) =>
    state.territory.tiles.find((tile) => tile.id === id);
const createField = (state, scenario, tileId) =>
    applyCommand(state, scenario, {
        type: "start-construction",
        blueprintId: "field-acre",
        tileId,
    });
const abandonField = (state, scenario, tileId) =>
    applyCommand(state, scenario, { type: "return-meadow", tileId });

test("actual forest exhaustion changes only that cell to meadow, preserves timber and never mutates the source scenario", () => {
    const scenario = createSettlerScenario(398971269);
    const source = deliveryLocations(scenario).near;
    const original = structuredClone(scenario);
    let state = demandForest(
        withForestVolume(createFarmstead(scenario), source, 0.08),
        scenario,
        source,
    );
    state = reserveStock(state, scenario, source, 20);
    const snapshot = structuredClone(state);
    const forecast = previewWeek(state, scenario);
    assert.deepEqual(state, snapshot);
    assert.equal(currentTile(state, source).terrain, "forest");
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.deepEqual(state.journal[0], forecast);
    assert.equal(currentTile(state, source).terrain, "meadow");
    close(forestVolume(state, source), 0);
    close(localTimber(state, source), 20);
    assert.equal(state.logging.tileId, null);
    assert.ok(
        state.journal[0].events.some(
            (event) =>
                event.kind === "message" &&
                event.message.includes("стала лугом"),
        ),
    );
    assert.deepEqual(scenario, original);
    assert.throws(() => demandForest(state, scenario, source), /лесную клетку/);
    state = createField(state, scenario, source);
    assert.equal(
        state.construction.projects.filter(
            (project) => project.blueprintId === "field-acre",
        ).length,
        1,
    );
    state = applyCommand(state, scenario, { type: "reset" });
    assert.equal(currentTile(state, source).terrain, "forest");
    close(forestVolume(state, source), 80);
    assert.equal(state.construction.projects.length, 0);
});

test("partial cutting retains forest terrain", () => {
    const scenario = withWorkforce(createSettlerScenario(398971269), 0.1);
    let state = chooseForest(createFarmstead(scenario), scenario);
    const source = state.logging.tileId;
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(currentTile(state, source).terrain, "forest");
    assert.ok(
        forestVolume(state, source) > 0 && forestVolume(state, source) < 80,
    );
});

test("ordering a field reserves its whole footprint immediately while labour only prepares it", () => {
    const scenario = createSettlerScenario(398971269);
    const tile = deliveryLocations(scenario).otherSite;
    let state = createField(createFarmstead(scenario), scenario, tile);
    close(state.construction.projects[0].assembly.requiredPersonDays, 2.5);
    close(
        cellInventory(state.inventories, tile).naturalResources[
            BUILDABLE_SPACE_ID
        ],
        10000 - acreSquareMeters,
    );
    close(
        cellInventory(state.inventories, tile).naturalResources[FIELD_SPACE_ID],
        acreSquareMeters,
    );
    close(
        state.construction.projects[0].graph.resources[
            PREPARED_FIELD_SPACE_ID
        ] ?? 0,
        0,
    );
    const snapshot = structuredClone(state);
    close(
        previewWeek(state, withWorkforce(scenario, 0))
            .usedConstructionPersonDays,
        0,
    );
    assert.deepEqual(state, snapshot);
    state = applyCommand(state, withWorkforce(scenario, 0.25), {
        type: "advance-week",
    });
    const firstWork = state.journal[0].usedConstructionPersonDays;
    assert.ok(firstWork > 0 && firstWork < 1.25);
    assert.ok(state.journal[0].usedTravelPersonDays > 0);
    close(
        state.construction.projects[0].graph.resources[PREPARED_FIELD_SPACE_ID],
        (acreSquareMeters * firstWork) / 2.5,
    );
    close(
        cellInventory(state.inventories, tile).naturalResources[
            BUILDABLE_SPACE_ID
        ],
        10000 - acreSquareMeters,
    );
    close(
        cellInventory(state.inventories, tile).naturalResources[FIELD_SPACE_ID],
        acreSquareMeters,
    );
    assert.equal(state.territory.fields.length, 0);
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].usedConstructionPersonDays, 2.5 - firstWork);
    close(state.journal[0].seedConsumedKg, 0);
    close(
        state.construction.projects[0].graph.resources[PREPARED_FIELD_SPACE_ID],
        acreSquareMeters,
    );
    close(state.territory.fields[0].areaHectares / HECTARES_PER_ACRE, 1);
    close(
        cellInventory(state.inventories, tile).naturalResources[
            BUILDABLE_SPACE_ID
        ],
        10000 - acreSquareMeters,
    );
    close(
        cellInventory(state.inventories, tile).naturalResources[FIELD_SPACE_ID],
        acreSquareMeters,
    );
    assert.equal(
        state.work.jobs.find((job) => job.kind === "construction").status,
        "completed",
    );
});

test("insufficient actual building space rejects a field before ordering or spending labour", () => {
    const scenario = createSettlerScenario(398971269);
    const tile = deliveryLocations(scenario).otherSite;
    let state = createFarmstead(scenario);
    const cell = cellInventory(state.inventories, tile);
    state = projectFarmsteadState({
        ...state,
        inventories: setCellInventory(state.inventories, tile, {
            ...cell,
            naturalResources: {
                ...cell.naturalResources,
                [BUILDABLE_SPACE_ID]: acreSquareMeters / 2,
            },
        }),
    });
    const before = structuredClone(state);
    assert.throws(() => createField(state, scenario, tile), /площади/);
    assert.deepEqual(state, before);
    assert.equal(state.construction.projects.length, 0);
    state = projectFarmsteadState({
        ...state,
        inventories: setCellInventory(state.inventories, tile, {
            ...cell,
            naturalResources: {
                ...cell.naturalResources,
                [BUILDABLE_SPACE_ID]: acreSquareMeters,
            },
        }),
    });
    state = createField(state, scenario, tile);
    close(
        cellInventory(state.inventories, tile).naturalResources[
            BUILDABLE_SPACE_ID
        ],
        0,
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].usedConstructionPersonDays, 2.5);
    assert.equal(state.territory.fields.length, 1);
    close(
        cellInventory(state.inventories, tile).naturalResources[
            BUILDABLE_SPACE_ID
        ],
        0,
    );
});

test("field construction and logging compete by priority for one labour budget", () => {
    const scenario = withWorkforce(createSettlerScenario(398971269), 0.25);
    let state = chooseForest(
        createField(
            createFarmstead(scenario),
            scenario,
            deliveryLocations(scenario).otherSite,
        ),
        scenario,
    );
    const build = state.work.jobs.find((job) => job.kind === "construction");
    state = applyCommand(state, scenario, {
        type: "set-work-priority",
        jobId: build.id,
        priority: workPriorities.high,
    });
    let totalConstruction = 0;
    for (
        let turn = 0;
        turn < 5 && state.territory.fields.length === 0;
        turn++
    ) {
        state = applyCommand(state, scenario, { type: "advance-week" });
        totalConstruction += state.journal[0].usedConstructionPersonDays;
        assert.ok(state.journal[0].labourBudget.usedPersonDays <= 1.25 + 1e-8);
        if (state.territory.fields.length === 0)
            close(state.journal[0].usedLoggingPersonDays, 0);
    }
    assert.equal(state.territory.fields.length, 1);
    close(totalConstruction, 2.5);
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].usedConstructionPersonDays, 0);
    assert.ok(state.journal[0].usedLoggingPersonDays > 0);
    assert.ok(state.journal[0].usedLoggingPersonDays < 1.25);
});

test("cancelling a partial field uses construction cancellation, releases its actual footprint and preserves spent labour", () => {
    const scenario = createSettlerScenario(398971269);
    const tile = deliveryLocations(scenario).otherSite;
    let state = createField(createFarmstead(scenario), scenario, tile);
    state = applyCommand(state, withWorkforce(scenario, 0.2), {
        type: "advance-week",
    });
    const project = state.construction.projects[0];
    assert.ok(
        project.assembly.completedPersonDays > 0 &&
            project.assembly.completedPersonDays < 1,
    );
    close(
        project.assembly.completedPersonDays,
        state.journal[0].usedConstructionPersonDays,
    );
    const before = structuredClone(state);
    state = abandonField(state, scenario, tile);
    close(
        cellInventory(state.inventories, tile).naturalResources[FIELD_SPACE_ID],
        0,
    );
    close(
        cellInventory(state.inventories, tile).naturalResources[
            BUILDABLE_SPACE_ID
        ],
        10000,
    );
    assert.deepEqual(
        state.inventories[tile].food,
        before.inventories[tile].food,
    );
    assert.deepEqual(
        state.inventories[tile].materials,
        before.inventories[tile].materials,
    );
    assert.equal(state.construction.projects[0].cancelled, true);
    close(
        state.construction.projects[0].assembly.completedPersonDays,
        project.assembly.completedPersonDays,
    );
    assert.equal(
        state.work.jobs.find((job) => job.id === `build:${project.id}`).status,
        "cancelled",
    );
    state = createField(state, scenario, tile);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(state.territory.fields.length, 1);
    assert.equal(
        state.territory.fields[0].id,
        state.construction.projects[1].id,
    );
});

test("a new field joins the crop cycle and can be reverted during sowing without losing any cell stocks", () => {
    const scenario = warmSeasonScenario(createSettlerScenario(398971269));
    const tile = deliveryLocations(scenario).otherSite;
    let state = createField(createFarmstead(scenario), scenario, tile);
    state = applyCommand(state, scenario, { type: "advance-week" });
    const field = state.territory.fields[0];
    state = withFoodStock(
        state,
        { [grainId]: 300 / getGoodMassKg(grainId) },
        tile,
    );
    state = applyCommand(state, scenario, { type: "start-sowing" });
    state = applyCommand(state, withWorkforce(scenario, 0.2), {
        type: "advance-week",
    });
    assert.ok(state.fields.plots[0].sowing.completedPersonDays > 0);
    const active = state.work.jobs.find(
        (job) => job.kind === "field" && job.entityId === field.id,
    );
    const before = structuredClone(state);
    state = abandonField(state, scenario, tile);
    assert.equal(state.elapsedDays, before.elapsedDays);
    assert.deepEqual(
        cellInventory(state.inventories, tile).food,
        cellInventory(before.inventories, tile).food,
    );
    assert.deepEqual(
        cellInventory(state.inventories, tile).materials,
        cellInventory(before.inventories, tile).materials,
    );
    close(
        cellInventory(state.inventories, tile).naturalResources[FIELD_SPACE_ID],
        0,
    );
    close(
        cellInventory(state.inventories, tile).naturalResources[
            BUILDABLE_SPACE_ID
        ],
        10000,
    );
    assert.equal(currentTile(state, tile).terrain, "meadow");
    assert.equal("fieldId" in currentTile(state, tile), false);
    assert.equal(state.territory.fields.length, 0);
    assert.equal(state.fields.plots.length, 0);
    assert.equal(
        state.work.jobs.find((job) => job.id === active.id).status,
        "cancelled",
    );
    assert.ok(!state.work.order.includes(active.id));
    assert.ok(
        !state.reservations.some(
            (reservation) => reservation.purpose === "sowing",
        ),
    );
    state = settlerOrder(state, scenario, "wooden-granary", tile);
    assert.equal(state.construction.projects[0].tileId, tile);
});

test("adding a second field does not reset the first crop and the new field can be sown in its own week", () => {
    const scenario = warmSeasonScenario(createSettlerScenario(398971269));
    const first = deliveryLocations(scenario).otherSite;
    const camp = scenario.tiles.find(
        (tile) => tile.id === scenario.settlementTileId,
    );
    const second = `${camp.x + 1}:${camp.y - 1}`;
    let state = applyCommand(
        createField(createFarmstead(scenario), scenario, first),
        scenario,
        { type: "advance-week" },
    );
    state = withFoodStock(
        state,
        { [grainId]: 300 / getGoodMassKg(grainId) },
        first,
    );
    state = applyCommand(state, scenario, { type: "start-sowing" });
    state = applyCommand(state, scenario, { type: "advance-week" });
    const planted = structuredClone(state.fields.plots[0]);
    state = createField(state, scenario, second);
    state = applyCommand(state, scenario, { type: "advance-week" });
    state = withFoodStock(
        state,
        { [grainId]: 300 / getGoodMassKg(grainId) },
        second,
    );
    assert.equal(fieldStartBlocker(state, scenario, "sowing"), null);
    state = applyCommand(state, scenario, { type: "start-sowing" });
    assert.equal(state.fields.plots[0].sownAtWeek, planted.sownAtWeek);
    assert.equal(state.fields.plots[0].phase, "growing");
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.ok(state.fields.plots[1].sownAtWeek > planted.sownAtWeek);
    close(
        state.fields.plots[0].sowing.completedPersonDays,
        planted.sowing.completedPersonDays,
    );
    close(
        getFieldPlan(scenarioWithTerritory(scenario, state.territory))
            .areaHectares / HECTARES_PER_ACRE,
        2,
    );
});

test("returning a ready field to meadow discards only its standing crop and cancels its harvesting jobs", () => {
    let state = applyCommand(matureCrop(), levktry, { type: "start-harvest" });
    const field = state.territory.fields[0];
    const before = structuredClone(state);
    const removed = state.fields.plots.find(
        (plot) => plot.fieldId === field.id,
    );
    const job = state.work.jobs.find(
        (entry) =>
            entry.kind === "field" &&
            entry.entityId === field.id &&
            entry.status !== "completed",
    );
    state = abandonField(state, levktry, field.tileId);
    assertFieldSpaceReleased(before, state, field.tileId);
    assert.deepEqual(
        state.fields.plots,
        before.fields.plots.filter((plot) => plot.fieldId !== field.id),
    );
    close(
        summary(before).standingKg - summary(state).standingKg,
        removed.standingKg,
    );
    assert.equal(
        state.work.jobs.find((entry) => entry.id === job.id).status,
        "cancelled",
    );
    assert.equal(state.territory.fields.length, levktry.fields.length - 1);
    assert.equal(levktry.fields.length, before.territory.fields.length);
});

test("field modules coexist with buildings and promised footprints prevent overbooking", () => {
    const scenario = createSettlerScenario(398971269);
    let state = createFarmstead(scenario);
    for (const terrain of ["forest", "river", "hills"])
        assert.throws(
            () =>
                createField(
                    state,
                    scenario,
                    scenario.tiles.find((tile) => tile.terrain === terrain).id,
                ),
            /на лугу/,
        );
    const tile = deliveryLocations(scenario).otherSite;
    state = createField(state, scenario, tile);
    state = createField(state, scenario, tile);
    assert.throws(() => createField(state, scenario, tile), /площади/);
    state = settlerOrder(state, scenario, "wooden-granary", tile);
    assert.equal(state.construction.projects.length, 3);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(
        state.territory.fields.filter((field) => field.tileId === tile).length,
        2,
    );
    state = abandonField(state, scenario, tile);
    assert.equal(
        state.construction.projects.find(
            (project) => project.blueprintId === "wooden-granary",
        ).cancelled,
        false,
    );
    close(
        cellInventory(state.inventories, tile).naturalResources[
            BUILDABLE_SPACE_ID
        ],
        10000 - 14,
    );
});

test("removing a field preserves manually overridden warehouse goals instead of deleting user reservations", () => {
    const scenario = createSettlerScenario(398971269);
    const tile = deliveryLocations(scenario).otherSite;
    let state = applyCommand(
        createField(createFarmstead(scenario), scenario, tile),
        scenario,
        { type: "advance-week" },
    );
    state = reserveStock(
        state,
        scenario,
        scenario.settlementTileId,
        wholeGrain(500),
        grainId,
    );
    state = abandonField(state, scenario, tile);
    const reservation = state.reservations.find(
        (entry) =>
            entry.tileId === scenario.settlementTileId &&
            entry.goodId === grainId,
    );
    close(reservation.quantity, wholeGrain(500));
    assert.equal(reservation.purpose, undefined);
});

const seedOrders = (state) =>
    state.hauling.orders.filter(
        (order) =>
            order.consumerJobId &&
            !order.cancelled &&
            remainingHaulQuantity(order) > 1e-8,
    );
const seedFieldFixture = (
    scenario,
    tile = deliveryLocations(scenario).otherSite,
) => {
    // Fixture preparation, before the supply scenario: a crew starts at the building site.
    // The actual test starts with the existing field and the original roster at camp.
    let state = createField(
        createFarmstead(warmSeasonScenario(scenario)),
        scenario,
        tile,
    );
    const initialMobility = state.mobility;
    state = {
        ...state,
        mobility: {
            actors: state.mobility.actors.map((actor) => ({
                ...actor,
                position: {
                    kind: "place",
                    spaceId: "farmstead",
                    placeId: tile,
                },
            })),
        },
    };
    state = applyCommand(state, scenario, { type: "advance-week" });
    state = { ...state, mobility: initialMobility };
    state = withFoodStock(
        { ...state, diets: emptyDiets(state) },
        { [grainId]: 10000 },
        scenario.settlementTileId,
    );
    return {
        state,
        tile,
        field: state.territory.fields.find((entry) => entry.tileId === tile),
    };
};

test("sowing on an empty field creates an inherited-priority delivery and completes with no manual grain transfer", () => {
    const scenario = createSettlerScenario(398971269);
    let { state, tile, field } = seedFieldFixture(scenario);
    const before = structuredClone(state);
    state = applyCommand(state, scenario, { type: "start-sowing" });
    assert.deepEqual(state.inventories, before.inventories);
    close(state.fields.plots[0].sowing.completedPersonDays, 0);
    const sowing = state.work.jobs.find(
        (job) => job.kind === "field" && job.entityId === field.id,
    );
    const orders = seedOrders(state);
    assert.equal(orders.length, 1);
    assert.equal(orders[0].consumerJobId, sowing.id);
    assert.equal(orders[0].fromTileId, scenario.settlementTileId);
    assert.equal(orders[0].toTileId, tile);
    close(remainingHaulQuantity(orders[0]) * getGoodMassKg(grainId), 131.25);
    const delivery = state.work.jobs.find(
        (job) => job.entityId === orders[0].id && job.kind === "hauling",
    );
    assert.equal(delivery.parentId, sowing.id);
    assert.equal(delivery.priority, sowing.priority);
    assert.ok(
        sowing.dependencies.some(
            (dependency) => dependency.jobId === delivery.id,
        ),
    );
    const snapshot = structuredClone(state);
    for (let pass = 0; pass < 3; pass++) {
        const plan = planSettlementJobs({
            ...state,
            scenario,
            fieldLabour: new Map(),
        });
        assert.deepEqual(plan.hauling, state.hauling);
        assert.deepEqual(plan.work, state.work);
    }
    const forecast = previewWeek(state, scenario);
    assert.deepEqual(state, snapshot);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.deepEqual(state.journal[0], forecast);
    assert.equal(state.fields.plots[0].phase, "growing");
    assert.equal(state.fields.plots[0].sownAtWeek, state.journal[0].week);
    close(state.journal[0].seedConsumedKg, 131.25);
    close(state.journal[0].hauledKg, 131.25);
    assert.ok(state.journal[0].usedHaulingPersonDays > 0);
    close(state.journal[0].usedFieldPersonDays, 2.5);
    close(
        state.journal[0].labourBudget.usedPersonDays,
        state.journal[0].usedFieldPersonDays +
            state.journal[0].usedHaulingPersonDays +
            state.journal[0].usedTravelPersonDays,
    );
    close(cellInventory(state.inventories, tile).food[grainId] ?? 0, 0);
    const spoiled = state.journal[0].storageLosses
        .filter((loss) => loss.goodId === grainId)
        .reduce((sum, loss) => sum + loss.massKg, 0);
    close(
        (snapshot.stock[grainId] - state.stock[grainId]) *
            getGoodMassKg(grainId),
        131.25 + spoiled,
    );
    assert.equal(seedOrders(state).length, 0);
});

test("automatic seed delivery orders only the local shortfall and replaces storage spoilage instead of over-supplying", () => {
    const scenario = createSettlerScenario(398971269);
    let { state, tile } = seedFieldFixture(scenario);
    state = projectFarmsteadState({
        ...state,
        inventories: changeResource(
            state.inventories,
            tile,
            grainId,
            100 / getGoodMassKg(grainId),
        ),
    });
    state = applyCommand(state, scenario, { type: "start-sowing" });
    close(
        seedOrders(state).reduce(
            (sum, order) => sum + remainingHaulQuantity(order),
            0,
        ) * getGoodMassKg(grainId),
        31.25,
    );
    const local = cellInventory(state.inventories, tile).food;
    const store = cellFoodStore(
        scenarioWithTerritory(scenario, state.territory),
        state.sites,
        tile,
        local,
    );
    const availableAfterLoss =
        applyFoodStorageLoss(local, store, DAYS_PER_WEEK).stock[grainId] *
        getGoodMassKg(grainId);
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].seedConsumedKg, 131.25);
    close(state.journal[0].hauledKg, 131.25 - availableAfterLoss);
    assert.equal(state.fields.plots[0].phase, "growing");
    close(cellInventory(state.inventories, tile).food[grainId] ?? 0, 0);
});

test("two sowing consumers allocate scarce grain by priority without overdrawing one source", () => {
    const scenario = warmSeasonScenario(createSettlerScenario(398971269));
    const camp = scenario.tiles.find(
        (tile) => tile.id === scenario.settlementTileId,
    );
    const tiles = [
        deliveryLocations(scenario).otherSite,
        `${camp.x + 1}:${camp.y - 1}`,
    ];
    let state = createFarmstead(scenario);
    for (const tile of tiles) state = createField(state, scenario, tile);
    state = applyCommand(state, scenario, { type: "advance-week" });
    state = withFoodStock(
        { ...state, diets: emptyDiets(state) },
        { [grainId]: 100 / getGoodMassKg(grainId) },
        scenario.settlementTileId,
    );
    state = applyCommand(state, scenario, { type: "start-sowing" });
    const fields = state.territory.fields;
    const high = state.work.jobs.find(
        (job) => job.kind === "field" && job.entityId === fields[1].id,
    );
    state = applyCommand(state, scenario, {
        type: "set-work-priority",
        jobId: high.id,
        priority: workPriorities.high,
    });
    assert.ok(
        seedOrders(state).every((order) => order.consumerJobId === high.id),
    );
    close(
        seedOrders(state).reduce(
            (sum, order) => sum + remainingHaulQuantity(order),
            0,
        ) * getGoodMassKg(grainId),
        100,
    );
    assert.ok(
        state.work.jobs
            .filter((job) => job.parentId === high.id)
            .every((job) => job.priority === workPriorities.high),
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.fields.plots[0].sowing.completedPersonDays, 0);
    assert.ok(state.fields.plots[1].sowing.completedPersonDays > 0);
    assert.equal(state.fields.plots[1].phase, "sowing");
    const spoiled = state.journal[0].storageLosses.find(
        (loss) => loss.goodId === grainId,
    ).massKg;
    close(state.journal[0].seedConsumedKg, 91.875);
    close(
        state.stock[grainId] * getGoodMassKg(grainId),
        100 - spoiled - 91.875,
    );
    assert.ok(
        state.journal[0].labourBudget.usedPersonDays <
            state.journal[0].labourBudget.availablePersonDays,
    );
});

test("empty seed sources leave sowing queued and it resumes automatically when grain becomes available", () => {
    const scenario = createSettlerScenario(398971269);
    let { state, tile } = seedFieldFixture(scenario);
    state = withFoodStock(state, {});
    state = applyCommand(state, scenario, { type: "start-sowing" });
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].seedConsumedKg, 0);
    close(state.journal[0].usedFieldPersonDays, 0);
    close(state.journal[0].usedHaulingPersonDays, 0);
    assert.equal(state.fields.plots[0].phase, "sowing");
    assert.match(
        state.work.jobs.find((job) => job.kind === "field").blockedReason,
        /доставку/,
    );
    state = projectFarmsteadState({
        ...state,
        inventories: changeResource(
            state.inventories,
            scenario.settlementTileId,
            grainId,
            wholeGrain(10000),
        ),
    });
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(state.fields.plots[0].phase, "growing");
    close(state.journal[0].seedConsumedKg, 131.25);
    close(cellInventory(state.inventories, tile).food[grainId] ?? 0, 0);
});

test("seed supply honours existing manual delivery promises and does not duplicate the same incoming grain", () => {
    const scenario = createSettlerScenario(398971269);
    let { state, tile } = seedFieldFixture(scenario);
    state = applyCommand(state, scenario, {
        type: "order-haul",
        request: {
            fromTileId: scenario.settlementTileId,
            toTileId: tile,
            goodId: grainId,
            quantity: wholeGrain(500),
        },
    });
    state = applyCommand(state, scenario, { type: "start-sowing" });
    close(
        seedOrders(state).reduce(
            (sum, order) => sum + remainingHaulQuantity(order),
            wholeGrain(500),
        ) * getGoodMassKg(grainId),
        131.25,
    );
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].hauledKg, 131.25);
    close(state.journal[0].seedConsumedKg, 131.25);
});

test("partial seed hauling is replanned from another source without losing delivered stock or past labour", () => {
    const scenario = createSettlerScenario(398971269);
    let { state, tile } = seedFieldFixture(scenario);
    state = applyCommand(state, scenario, { type: "start-sowing" });
    state = withPartialHaul(state, scenario);
    const order = state.hauling.orders.find((entry) => entry.consumerJobId);
    assert.ok(
        order.work.completedPersonDays > 0 && remainingHaulQuantity(order) > 0,
    );
    const delivered = cellInventory(state.inventories, tile).food[grainId];
    const source = deliveryLocations(scenario).near;
    let inventories = changeResource(
        state.inventories,
        scenario.settlementTileId,
        grainId,
        -(
            cellInventory(state.inventories, scenario.settlementTileId).food[
                grainId
            ] ?? 0
        ),
    );
    inventories = changeResource(
        inventories,
        source,
        grainId,
        wholeGrain(10000),
    );
    state = projectFarmsteadState({ ...state, inventories });
    const plan = planSettlementJobs({
        ...state,
        scenario,
        fieldLabour: new Map(),
    });
    const cancelled = plan.hauling.orders.find(
        (entry) => entry.id === order.id,
    );
    assert.equal(cancelled.cancelled, true);
    close(cancelled.work.completedPersonDays, order.work.completedPersonDays);
    close(cellInventory(state.inventories, tile).food[grainId], delivered);
    const pending = plan.hauling.orders.filter(
        (entry) =>
            entry.consumerJobId === order.consumerJobId &&
            !entry.cancelled &&
            remainingHaulQuantity(entry) > 1e-8,
    );
    assert.ok(pending.every((entry) => entry.fromTileId === source));
    close(
        pending.reduce((sum, entry) => sum + remainingHaulQuantity(entry), 0) +
            delivered,
        131.25 / getGoodMassKg(grainId),
    );
    state = projectFarmsteadState({
        ...state,
        work: plan.work,
        hauling: plan.hauling,
    });
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(state.fields.plots[0].phase, "growing");
});

test("removing a field cancels its partial seed deliveries without refunding delivered grain", () => {
    const scenario = createSettlerScenario(398971269);
    let { state, tile } = seedFieldFixture(scenario);
    state = applyCommand(state, scenario, { type: "start-sowing" });
    state = withPartialHaul(state, scenario);
    const order = state.hauling.orders.find((entry) => entry.consumerJobId);
    const before = structuredClone(state);
    state = abandonField(state, scenario, tile);
    assertFieldSpaceReleased(before, state, tile);
    assert.equal(
        state.hauling.orders.find((entry) => entry.id === order.id).cancelled,
        true,
    );
    close(
        state.hauling.orders.find((entry) => entry.id === order.id).work
            .completedPersonDays,
        order.work.completedPersonDays,
    );
    assert.equal(
        state.work.jobs.find((job) => job.id === `haul:${order.id}`).status,
        "cancelled",
    );
    assert.ok(!state.work.order.includes(`haul:${order.id}`));
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].hauledKg, 0);
    close(state.journal[0].seedConsumedKg, 0);
});

test("season failure cancels pending seed delivery before any labour or grain can be spent on it", () => {
    const scenario = createSettlerScenario(398971269);
    let { state } = seedFieldFixture(scenario);
    state = applyCommand(state, scenario, { type: "start-sowing" });
    const order = state.hauling.orders.find((entry) => entry.consumerJobId);
    state = projectFarmsteadState({
        ...state,
        elapsedDays: 13 * DAYS_PER_WEEK,
    });
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(state.fields.plots[0].phase, "failed");
    assert.equal(
        state.hauling.orders.find((entry) => entry.id === order.id).cancelled,
        true,
    );
    close(state.journal[0].usedFieldPersonDays, 0);
    close(state.journal[0].usedHaulingPersonDays, 0);
    close(state.journal[0].seedConsumedKg, 0);
});

test("seed delivery does not cross an impassable river or spend labour without a reachable source", () => {
    const scenario = warmSeasonScenario(createSettlerScenario(398971269));
    const camp = scenario.tiles.find(
        (tile) => tile.id === scenario.settlementTileId,
    );
    let { state } = seedFieldFixture(scenario, `${camp.x + 4}:${camp.y}`);
    state = applyCommand(state, scenario, { type: "start-sowing" });
    assert.equal(seedOrders(state).length, 0);
    state = applyCommand(state, scenario, { type: "advance-week" });
    close(state.journal[0].seedConsumedKg, 0);
    close(state.journal[0].usedFieldPersonDays, 0);
    close(state.journal[0].usedHaulingPersonDays, 0);
});

test("settler infants are split into thirds without changing family sizes or the seeded map", () => {
    const cases = [
        {
            seed: 1,
            infants: 17,
            children: 4,
            teenagers: 4,
            sizes: [14, 18],
            camp: "9:10",
        },
        {
            seed: 42,
            infants: 12,
            children: 2,
            teenagers: 2,
            sizes: [9, 12],
            camp: "9:11",
        },
        {
            seed: 398971269,
            infants: 16,
            children: 2,
            teenagers: 4,
            sizes: [13, 7, 9],
            camp: "7:13",
        },
    ];
    for (const original of cases) {
        const scenario = createSettlerScenario(original.seed);
        const counts = Object.fromEntries(
            scenario.population.map((group) => [group.id, group.count]),
        );
        const split = [
            counts.infants,
            counts.children - original.children,
            counts.teenagers - original.teenagers,
        ];
        assert.equal(
            split.reduce((sum, count) => sum + count, 0),
            original.infants,
        );
        assert.ok(Math.max(...split) - Math.min(...split) <= 1);
        assert.deepEqual(
            scenario.households.map((family) =>
                Object.values(family.members).reduce(
                    (sum, count) => sum + count,
                    0,
                ),
            ),
            original.sizes,
        );
        assert.equal(scenario.settlementTileId, original.camp);
    }
});

const cancelBuilding = (
    state,
    scenario,
    projectId = state.construction.projects[0].id,
) => applyCommand(state, scenario, { type: "cancel-construction", projectId });

test("cancelling a queued building cancels its automatic extraction and delivery immediately and stays cancelled", () => {
    const scenario = createSettlerScenario(398971269);
    let state = settlerOrder(
        createFarmstead(scenario),
        scenario,
        "wooden-house",
    );
    const project = state.construction.projects[0];
    assert.ok(
        state.work.jobs.some(
            (job) =>
                job.kind === "production" &&
                job.parentId === `build:${project.id}`,
        ),
    );
    assert.ok(
        state.hauling.orders.some(
            (order) => order.constructionId === project.id,
        ),
    );
    const before = structuredClone(state);
    state = cancelBuilding(state, scenario);
    assert.deepEqual(
        state.inventories,
        claimConstructionSpace(
            before.inventories,
            project.tileId,
            project.blueprintId,
            true,
        ),
    );
    assert.equal(state.construction.projects[0].cancelled, true);
    assert.equal(
        state.work.jobs.find((job) => job.id === `build:${project.id}`).status,
        "cancelled",
    );
    assert.ok(state.hauling.orders.every((order) => order.cancelled));
    assert.ok(state.work.jobs.every((job) => job.status === "cancelled"));
    assert.deepEqual(state.work.order, []);
    assert.deepEqual(cancelBuilding(state, scenario), state);
    const report = previewWeek(state, scenario);
    close(report.usedConstructionPersonDays, 0);
    close(report.usedLoggingPersonDays, 0);
    close(report.usedHaulingPersonDays, 0);
    state = applyCommand(state, scenario, { type: "advance-week" });
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        0,
    );
    assert.ok(state.work.jobs.every((job) => job.status === "cancelled"));
    const replacement = settlerOrder(state, scenario, "wooden-house");
    assert.equal(
        replacement.construction.projects[1].blueprintId,
        project.blueprintId,
    );
    assert.notEqual(replacement.construction.projects[1].id, project.id);
});

test("cancelling partial assembly preserves spent materials and labour, frees the site and does not refund resources", () => {
    const scenario = createSettlerScenario(398971269);
    let state = settlerOrder(
        withMaterials(createFarmstead(scenario), {
            [TIMBER_ID]: estimateConstruction("wooden-house").woodKg,
        }),
        scenario,
        "wooden-house",
    );
    state = applyCommand(state, withWorkforce(scenario, 0.1), {
        type: "advance-week",
    });
    const project = state.construction.projects[0];
    assert.ok(project.assembly.completedPersonDays > 0);
    assert.ok((project.consumedResources[TIMBER_ID] ?? 0) > 0);
    const before = structuredClone(state);
    state = cancelBuilding(state, scenario);
    assert.deepEqual(
        state.inventories,
        claimConstructionSpace(
            before.inventories,
            project.tileId,
            project.blueprintId,
            true,
        ),
    );
    assert.deepEqual(state.construction.projects[0], {
        ...project,
        cancelled: true,
    });
    close(
        state.work.jobs.find((job) => job.id === `build:${project.id}`)
            .usedPersonDays,
        before.work.jobs.find((job) => job.id === `build:${project.id}`)
            .usedPersonDays,
    );
    const next = applyCommand(state, scenario, { type: "advance-week" });
    assert.deepEqual(next.construction.projects, state.construction.projects);
    close(next.journal[0].consumedTimberKg, 0);
    assert.equal(
        next.sites.filter((site) => site.kind !== "caravan").length,
        0,
    );
    const field = createField(state, scenario, scenario.settlementTileId);
    assert.equal(
        field.construction.projects.filter(
            (project) => project.blueprintId === "field-acre",
        ).length,
        1,
    );
});

test("cancelling a partially delivered building keeps delivered timber and hauling history in their cells", () => {
    const scenario = createSettlerScenario(398971269);
    const source = deliveryLocations(scenario).near;
    let state = settlerOrder(
        withMaterials(
            exhaustForests(createFarmstead(scenario)),
            { [TIMBER_ID]: 100 },
            source,
        ),
        scenario,
        "wooden-house",
    );
    state = withPartialHaul(state, scenario);
    const order = state.hauling.orders[0];
    assert.ok(
        order.work.completedPersonDays > 0 && remainingHaulQuantity(order) > 0,
    );
    assert.ok(
        timberKg(
            cellInventory(state.inventories, scenario.settlementTileId)
                .materials,
        ) > 0,
    );
    const before = structuredClone(state);
    state = cancelBuilding(state, scenario);
    assert.deepEqual(
        state.inventories,
        claimConstructionSpace(
            before.inventories,
            scenario.settlementTileId,
            "wooden-house",
            true,
        ),
    );
    assert.deepEqual(
        state.hauling.orders.find((entry) => entry.id === order.id),
        { ...order, cancelled: true },
    );
    close(
        state.work.jobs.find((job) => job.id === `haul:${order.id}`)
            .usedPersonDays,
        before.work.jobs.find((job) => job.id === `haul:${order.id}`)
            .usedPersonDays,
    );
    close(previewWeek(state, scenario).hauledKg, 0);
});

test("cancelling one building preserves sibling supply and shared demand logging until the final consumer is cancelled", () => {
    const scenario = createSettlerScenario(398971269);
    const source = deliveryLocations(scenario).near;
    let state = demandForest(createFarmstead(scenario), scenario, source);
    state = settlerOrder(state, scenario, "wooden-granary");
    state = settlerOrder(state, scenario, "wooden-granary");
    const [first, second] = state.construction.projects;
    state = cancelBuilding(state, scenario, first.id);
    assert.ok(
        state.hauling.orders
            .filter((order) => order.constructionId === first.id)
            .every((order) => order.cancelled),
    );
    assert.ok(
        state.hauling.orders.some(
            (order) => order.constructionId === second.id && !order.cancelled,
        ),
    );
    assert.notEqual(
        state.work.jobs.find((job) => job.id === `build:${second.id}`).status,
        "cancelled",
    );
    assert.notEqual(
        state.work.jobs.find((job) => job.id === `logging:${source}`).status,
        "cancelled",
    );
    assert.ok(previewWeek(state, scenario).producedTimberKg > 0);
    state = cancelBuilding(state, scenario, second.id);
    const forecast = previewWeek(state, scenario);
    close(forecast.producedTimberKg, 0);
    close(forecast.hauledKg, 0);
    close(forecast.usedConstructionPersonDays, 0);
});

test("construction cancellation rejects missing projects and completed buildings without changing state", () => {
    const scenario = createSettlerScenario(398971269);
    let state = settlerOrder(
        createFarmstead(scenario),
        scenario,
        "wooden-house",
    );
    const snapshot = structuredClone(state);
    assert.throws(
        () => cancelBuilding(state, scenario, "missing"),
        /не найдена/,
    );
    assert.deepEqual(state, snapshot);
    state = projectFarmsteadState({
        ...state,
        construction: {
            projects: state.construction.projects.map((project) => ({
                ...project,
                completedAtWeek: 4,
            })),
        },
    });
    const completed = structuredClone(state);
    assert.throws(() => cancelBuilding(state, scenario), /нельзя отменить/);
    assert.deepEqual(state, completed);
});

test("repeated route queries reuse map traversal and a changed map invalidates it", () => {
    const {
        findHaulingDistance,
    } = require("../tmp/commonjs/farmstead/src/hauling.js");
    const original = createSettlerScenario(398971269);
    let reads = 0;
    const scenario = {
        ...original,
        tiles: original.tiles.map((tile) => ({
            ...tile,
            get terrain() {
                reads++;
                return tile.terrain;
            },
        })),
    };
    const source = deliveryLocations(scenario).near;
    const first = findHaulingDistance(
        scenario,
        source,
        scenario.settlementTileId,
    );
    assert.ok(first > 0);
    reads = 0;
    for (let pass = 0; pass < 100; pass++)
        assert.equal(
            findHaulingDistance(scenario, source, scenario.settlementTileId),
            first,
        );
    assert.ok(
        reads < scenario.tiles.length,
        `Repeated queries inspected terrain ${reads} times`,
    );
    const changed = {
        ...scenario,
        tiles: scenario.tiles.map((tile) =>
            tile.id === source ? { ...tile, terrain: "river" } : tile,
        ),
    };
    assert.equal(
        findHaulingDistance(changed, source, scenario.settlementTileId),
        null,
    );
    assert.equal(
        findHaulingDistance(
            { ...scenario, tileSideMeters: scenario.tileSideMeters * 2 },
            source,
            scenario.settlementTileId,
        ),
        first * 2,
    );
});
