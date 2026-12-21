import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { createCaravanScenario } from "./fixtures/caravan-scenario.mjs";
const require = createRequire(import.meta.url);
const b = "../tmp/commonjs/farmstead/src/";
const { createFarmstead, applyCommand, previewWeek } = require(
    b + "simulation.js",
);
const {
    cellInventory,
    setCellInventory,
    changeResource,
    resourceMassKg,
} = require(b + "cell-inventory.js");
const { physicalEntity, STANDING_GRAIN_ID, SOWN_SEED_ID } = require(
    b + "physical-entities.js",
);
const { transformCell } = require(b + "process-runtime.js");
const { journalExpenses } = require(b + "journal-expenses.js");
const { InventoryObservation } = require(b + "inventory-observation.js");
const { productionRecipe, productionProcessForTile } = require(
    b + "production.js",
);
const {
    createProject,
    advanceProject,
    projectDemand,
    quantityLoss,
} = require("@wohex/domain-data/economy");
const { getBuildingBlueprint } = require(b + "construction-blueprints.js");
const { TIMBER_ID, EARTH_ID, PLANK_ID, pendingMaterialId } = require(
    b + "materials.js",
);
const React = require("react"),
    { renderToStaticMarkup } = require("react-dom/server");
const bundle = buildSync({
    stdin: {
        loader: "tsx",
        resolveDir: fileURLToPath(new URL("../", import.meta.url)),
        contents: `
export {JournalView} from "./components/journal-view";
export {ConsumedResources} from "./components/consumed-resources";
export {WorkJobCard} from "./components/work-job-card";
export {formatMass,formatPersonDays} from "./components/format";
export {calendarWeekLabel} from "./components/calendar-label";
`,
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    write: false,
    external: ["react", "react-dom/server", "@wohex/domain-data/*"],
});
const uiModule = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
    require,
    uiModule,
    uiModule.exports,
);
const ui = uiModule.exports;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const scenario = createCaravanScenario(5);
const advance = (state) =>
    applyCommand(state, scenario, { type: "advance-week" });
function field() {
    let state = applyCommand(createFarmstead(scenario), scenario, {
        type: "start-construction",
        tileId: scenario.settlementTileId,
        blueprintId: "field-acre",
    });
    state = advance(state);
    state = applyCommand(state, scenario, { type: "start-sowing" });
    return advance(state);
}
test("production and project demand caches follow immutable definitions, not inventory or observation", () => {
    const recipe = productionRecipe(TIMBER_ID),
        tile = scenario.tiles.find((t) => t.terrain === "forest");
    const process = productionProcessForTile(recipe, tile);
    assert.equal(productionProcessForTile(recipe, tile), process);
    const changed = {
        ...tile,
        quality: {
            ...tile.quality,
            forest: { ...tile.quality.forest, timberRecoveryShare: 0.25 },
        },
    };
    assert.notEqual(productionProcessForTile(recipe, changed), process);
    const project = createProject(getBuildingBlueprint("wooden-house").project),
        demand = projectDemand(project);
    assert.equal(projectDemand(project), demand);
    const next = advanceProject({
        project,
        budget: { availablePersonDays: 1, usedPersonDays: 0 },
        labourLimit: 1,
        available: new Map([[TIMBER_ID, 5000]]),
    });
    assert.notEqual(projectDemand(next.project), demand);
    assert.ok(
        projectDemand(next.project).get(TIMBER_ID).quantity <
            demand.get(TIMBER_ID).quantity,
    );
});
test("pending food decays at its cell storage rate while incomplete building material stays intact", () => {
    let state = createFarmstead(scenario),
        id = scenario.crop.goodId,
        cell = cellInventory(state.inventories, scenario.settlementTileId);
    state = {
        ...state,
        inventories: setCellInventory(
            state.inventories,
            scenario.settlementTileId,
            {
                ...cell,
                naturalResources: {
                    ...cell.naturalResources,
                    [SOWN_SEED_ID]: 0.1,
                },
            },
        ),
    };
    state = {
        ...state,
        inventories: transformCell({
            id: "incomplete-food",
            tileId: scenario.settlementTileId,
            inventories: state.inventories,
            inputs: [{ entity: physicalEntity(SOWN_SEED_ID), quantity: 0.1 }],
            outputs: [
                {
                    entity: physicalEntity(id),
                    quantity: 0.1 / resourceMassKg(id),
                },
            ],
        }),
    };
    cell = cellInventory(state.inventories, scenario.settlementTileId);
    state = {
        ...state,
        inventories: setCellInventory(
            state.inventories,
            scenario.settlementTileId,
            {
                ...cell,
                naturalResources: {
                    ...cell.naturalResources,
                    [pendingMaterialId(TIMBER_ID)]: 0.25,
                },
            },
        ),
    };
    for (let i = 0; i < 24; i++) state = advance(state);
    const after = cellInventory(state.inventories, scenario.settlementTileId);
    close(
        after.naturalResources[pendingMaterialId(id)] * resourceMassKg(id),
        0.1 * 0.99 ** 8,
    );
    close(after.naturalResources[pendingMaterialId(TIMBER_ID)], 0.25);
    assert.ok(
        journalExpenses(state.journal[0]).some(
            (row) =>
                row.resourceId === pendingMaterialId(id) &&
                row.entries.some((e) => e.purpose === "storage"),
        ),
    );
});
test("mature grain, spoilage and partial harvest use quarters and retain uncharged decay progress", () => {
    const first = quantityLoss({
        available: 352.5,
        progress: 0,
        fraction: 0.05,
        step: 0.15625,
    });
    close(first.quantity, 17.5);
    close(first.progress, 0.125);
    let state = field();
    while (state.elapsedDays < 11 * 5) state = advance(state);
    state = advance(state);
    close(state.journal[0].fieldLossKg, 17.5);
    close(state.fields.plots[0].standingKg, 335);
    state = applyCommand(state, scenario, { type: "start-harvest" });
    for (let i = 0; i < 3; i++) {
        state = advance(state);
        const r = state.journal[0];
        close(r.harvestedKg / 0.15625, Math.round(r.harvestedKg / 0.15625));
        close(r.fieldLossKg / 0.15625, Math.round(r.fieldLossKg / 0.15625));
        close(
            state.fields.plots[0].standingKg / 0.15625,
            Math.round(state.fields.plots[0].standingKg / 0.15625),
        );
    }
});
test("passive loss and instantaneous disposal have inventory transactions without labour jobs", () => {
    let state = field();
    while (state.elapsedDays < 12 * 5) state = advance(state);
    let r = state.journal[0];
    assert.ok(
        r.events.some(
            (e) =>
                e.kind === "process" &&
                e.movements.some(
                    (m) =>
                        m.resourceId === STANDING_GRAIN_ID &&
                        m.direction === "input",
                ),
        ),
    );
    const grain = journalExpenses(r).find(
        (row) => row.resourceId === STANDING_GRAIN_ID,
    );
    close(grain.entries.find((e) => e.purpose === "field").quantity, 17.5);
    state = {
        ...state,
        inventories: changeResource(
            state.inventories,
            scenario.settlementTileId,
            EARTH_ID,
            100 / resourceMassKg(EARTH_ID),
        ),
    };
    state = applyCommand(state, scenario, {
        type: "dispose-earth",
        tileId: scenario.settlementTileId,
    });
    const forecast = previewWeek(state, scenario);
    state = advance(state);
    assert.deepEqual(state.journal[0], forecast);
    const earth = journalExpenses(forecast).find(
        (row) => row.resourceId === EARTH_ID,
    );
    close(
        earth.entries.find((e) => e.purpose === "disposal").quantity *
            resourceMassKg(EARTH_ID),
        100,
    );
});
test("construction records soil and boards as well as timber; field has no fake wood expense", () => {
    let state = createFarmstead(scenario);
    state = {
        ...state,
        inventories: changeResource(
            state.inventories,
            scenario.settlementTileId,
            TIMBER_ID,
            1000,
        ),
    };
    state = applyCommand(state, scenario, {
        type: "start-construction",
        tileId: scenario.settlementTileId,
        blueprintId: "semi-dugout",
    });
    state = advance(state);
    const quantities = state.construction.projects[0].consumedResources;
    assert.ok(
        quantities[TIMBER_ID] > 0 &&
            quantities[EARTH_ID] > 0 &&
            quantities[PLANK_ID] > 0,
    );
    const html = renderToStaticMarkup(
        React.createElement(ui.ConsumedResources, { quantities }),
    );
    assert.match(html, /грунт/);
    assert.match(html, /Доска/);
    assert.equal(
        renderToStaticMarkup(
            React.createElement(ui.ConsumedResources, { quantities: {} }),
        ),
        "",
    );
});
test("calendar and numeric boundaries agree across small labour values and equal physical masses", () => {
    assert.equal(ui.calendarWeekLabel(22), "год 2, неделя 4");
    assert.equal(
        ui.formatMass(131.25000000000003),
        ui.formatMass(131.24999999999997),
    );
    assert.equal(ui.formatPersonDays(0.25), "0,25");
    const job = {
        id: "test",
        name: "Работа",
        kind: "production",
        priority: 2,
        status: "ready",
        parentId: null,
        blockedReason: null,
        dependencies: [],
        dependencyMode: "all",
        producedOutput: 0,
        requestedOutput: null,
        usedPersonDays: 0.25,
        entityId: "test",
    };
    const html = renderToStaticMarkup(
        React.createElement(ui.WorkJobCard, {
            row: { job, current: job, personDays: 0.25, dependencies: [] },
            history: false,
            onCommand() {},
        }),
    );
    assert.match(html, /0,25/);
    assert.doesNotMatch(html, /0,3/);
});
test("journal entries share a reading surface rather than receiving separate paper cards", () => {
    const state = field(),
        report = state.journal[0];
    const html = renderToStaticMarkup(
        React.createElement(ui.JournalView, {
            scenario,
            state,
            forecast: report,
            onCommand() {},
        }),
    );
    assert.match(html, /journal-reading-surface/);
    assert.equal((html.match(/class="kit-paper/g) ?? []).length, 2);
});
test("inventory observation is local, leaves old snapshots intact and disconnects at completion", () => {
    const state = createFarmstead(scenario),
        before = structuredClone(state.inventories),
        trace = new InventoryObservation(state.inventories);
    const next = changeResource(
        trace.inventories,
        scenario.settlementTileId,
        TIMBER_ID,
        30,
    );
    assert.deepEqual(state.inventories, before);
    assert.equal(trace.since(0).length, 1);
    trace.close();
    changeResource(next, scenario.settlementTileId, TIMBER_ID, 30);
    assert.equal(trace.since(0).length, 1);
});
test("all resource entrypoints reject the same forbidden grain fraction before changing stock", () => {
    const state = createFarmstead(scenario),
        bad = 0.078125 / resourceMassKg(scenario.crop.goodId);
    assert.throws(
        () =>
            applyCommand(state, scenario, {
                type: "set-stock-reservation",
                request: {
                    tileId: scenario.settlementTileId,
                    goodId: scenario.crop.goodId,
                    quantity: bad,
                },
            }),
        /whole portions/,
    );
    const to = scenario.tiles.find(
        (t) => t.terrain === "meadow" && t.id !== scenario.settlementTileId,
    ).id;
    assert.throws(
        () =>
            applyCommand(state, scenario, {
                type: "order-haul",
                request: {
                    fromTileId: scenario.settlementTileId,
                    toTileId: to,
                    goodId: scenario.crop.goodId,
                    quantity: bad,
                },
            }),
        /whole portions/,
    );
    assert.throws(
        () =>
            transformCell({
                id: "bad-withdrawal",
                tileId: scenario.settlementTileId,
                inventories: state.inventories,
                inputs: [
                    {
                        entity: physicalEntity(scenario.crop.goodId),
                        quantity: bad,
                    },
                ],
                outputs: [
                    {
                        entity: physicalEntity(SOWN_SEED_ID),
                        quantity: 0.078125,
                    },
                ],
            }),
        /whole portions/,
    );
});
