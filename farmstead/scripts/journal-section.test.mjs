import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const require = createRequire(import.meta.url);
const base = "../tmp/commonjs/farmstead/src/";
const { createSettlerScenario } = require(base + "scenarios/settlers.js");
const { createFarmstead, applyCommand, previewWeek } = require(
    base + "simulation.js",
);
const { scenarioWithTerritory } = require(base + "territory-state.js");
const { journalExpenses } = require(base + "journal-expenses.js");
const { resourceMassKg, changeResource } = require(base + "cell-inventory.js");
const { advanceProduction } = require(base + "production.js");
const { TIMBER_ID } = require(base + "materials.js");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const close = (actual, expected) =>
    assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
const scenario = createSettlerScenario(5);
const step = (state) => applyCommand(state, scenario, { type: "advance-week" });
function sowing() {
    let state = applyCommand(createFarmstead(scenario), scenario, {
        type: "start-construction",
        tileId: scenario.settlementTileId,
        blueprintId: "field-acre",
    });
    state = step(state);
    const built = state.journal[0];
    state = applyCommand(state, scenario, { type: "start-sowing" });
    return { state, built, report: previewWeek(state, scenario) };
}
function water() {
    const initial = createFarmstead(scenario);
    const reserve = (tileId) =>
        applyCommand(initial, scenario, {
            type: "set-stock-reservation",
            request: { tileId, goodId: "resource-water", quantity: 1200 },
        });
    const demand = previewWeek(reserve(scenario.settlementTileId), scenario);
    const bank = demand.work.jobs.find(
        (job) => job.outputGoodId === "resource-water",
    ).entityId;
    const state = reserve(bank);
    return { state, bank, report: previewWeek(state, scenario) };
}
async function ui(tab = "События") {
    const bundle = await build({
        stdin: {
            contents:
                'export {JournalView} from "./components/journal-view"; export {JournalEventContent} from "./components/journal-event"; export {reportPeriodLabel} from "./components/calendar-label";',
            loader: "tsx",
            resolveDir: fileURLToPath(new URL("../", import.meta.url)),
        },
        plugins: [
            {
                name: "initial-journal-tab",
                setup(builder) {
                    builder.onLoad(
                        { filter: /journal-view\.tsx$/ },
                        (args) => ({
                            contents: readFileSync(args.path, "utf8").replace(
                                'useState("События")',
                                `useState(${JSON.stringify(tab)})`,
                            ),
                            loader: "tsx",
                        }),
                    );
                },
            },
        ],
        bundle: true,
        platform: "node",
        format: "cjs",
        write: false,
        jsx: "automatic",
        external: ["react", "react-dom/server", "@wohex/domain-data/*"],
    });
    const module = { exports: {} };
    new Function("require", "module", "exports", bundle.outputFiles[0].text)(
        require,
        module,
        module.exports,
    );
    return module.exports;
}
const eventsUI = await ui(),
    expensesUI = await ui("Расходы");
function render(exports, state, report) {
    return renderToStaticMarkup(
        React.createElement(exports.JournalView, {
            state: { ...state, journal: [report] },
            scenario: scenarioWithTerritory(scenario, state.territory),
            forecast: report,
            onCommand() {
                throw new Error("Rendering must not issue commands");
            },
        }),
    );
}
test("journal expenses explain grain withdrawal through meals, storage and actual sowing", () => {
    const { state, report } = sowing();
    const grain = journalExpenses(report).find(
        (row) => row.resourceId === scenario.crop.goodId,
    );
    close(
        grain.entries.find((entry) => entry.purpose === "field").quantity *
            resourceMassKg(grain.resourceId),
        131.25,
    );
    const expense = grain.entries.reduce(
        (sum, entry) => sum + entry.quantity,
        0,
    );
    close(
        state.stock[grain.resourceId] - report.stock[grain.resourceId],
        expense,
    );
    assert.match(
        render(expensesUI, state, report),
        /Полевые работы:.*4 медимна 18 хойников/,
    );
});
test("journal records construction inputs of every material through process flows", () => {
    let state = createFarmstead(scenario);
    state = {
        ...state,
        inventories: changeResource(
            state.inventories,
            scenario.settlementTileId,
            TIMBER_ID,
            5000,
        ),
    };
    state = applyCommand(state, scenario, {
        type: "start-construction",
        tileId: scenario.settlementTileId,
        blueprintId: "wooden-house",
    });
    const report = previewWeek(state, scenario);
    const wood = journalExpenses(report).find(
        (row) => row.resourceId === TIMBER_ID,
    );
    assert.ok(wood);
    close(
        wood.entries.find((entry) => entry.purpose === "construction").quantity,
        report.consumedTimberKg,
    );
    assert.ok(wood.remaining < 5000);
    assert.match(render(expensesUI, state, report), /Строительство:/);
});
test("water extraction records its output and quarter-day of work without delivery", () => {
    const { state, report, bank } = water();
    const event = report.events.find(
        (entry) => entry.kind === "work" && entry.workKind === "production",
    );
    assert.equal(event.tileId, bank);
    close(event.personDays, 0.25);
    const output = event.movements.find(
        (entry) =>
            entry.direction === "output" &&
            entry.resourceId === "resource-water",
    );
    close(output.quantity * resourceMassKg(output.resourceId), 100);
    assert.equal(report.hauledKg, 0);
    const html = render(eventsUI, state, report);
    assert.match(html, /0,25 трудодня/);
    assert.match(html, /Вода/);
    assert.match(html, /3 метрета 4 хоя/);
});
test("flow observation leaves production results and input inventory unchanged", () => {
    const { state, bank } = water();
    const input = {
        goodId: "resource-water",
        tileId: bank,
        scenario,
        inventories: state.inventories,
        budget: { availablePersonDays: 1, usedPersonDays: 0 },
        labourLimit: 0.25,
        outputLimit: 1200,
    };
    const before = structuredClone(input.inventories);
    const movements = [];
    const plain = advanceProduction(input);
    const observed = advanceProduction({
        ...input,
        onFlow: (entry) => movements.push(entry),
    });
    assert.deepEqual(observed, plain);
    assert.deepEqual(input.inventories, before);
    assert.ok(movements.some((entry) => entry.direction === "output"));
});
test("journal uses calendar year and week rather than absolute week numbering", () => {
    let state = createFarmstead(scenario);
    for (let i = 0; i < 18; i++) state = step(state);
    const report = previewWeek(state, scenario);
    assert.equal(report.week, 22);
    assert.equal(
        eventsUI.reportPeriodLabel(report),
        "год 2, неделя 4 · 5 дней",
    );
    const html = render(eventsUI, state, report);
    assert.match(html, /год 2, неделя 4/);
    assert.doesNotMatch(html, /Неделя 22/);
});
test("completed construction shows map coordinates and sowing uses exact trade portions", () => {
    const { state, built, report } = sowing();
    const tile = scenario.tiles.find(
        (tile) => tile.id === scenario.settlementTileId,
    );
    const html = render(eventsUI, state, built);
    assert.ok(html.includes(`Клетка ${tile.x + 1}:${tile.y + 1}`));
    assert.ok(!html.includes(`Клетка ${tile.id}`));
    assert.match(html, /Поле · 1 акр №1/);
    assert.match(render(eventsUI, state, report), /4 медимна 18 хойников/);
});
test("expenses include spoilage of food not present in the ration", () => {
    const goodId = "food-peas";
    let state = createFarmstead(scenario);
    state = {
        ...state,
        inventories: changeResource(
            state.inventories,
            scenario.settlementTileId,
            goodId,
            100,
        ),
    };
    const report = previewWeek(state, scenario);
    const row = journalExpenses(report).find(
        (entry) => entry.resourceId === goodId,
    );
    assert.ok(
        row.entries.some(
            (entry) => entry.purpose === "storage" && entry.quantity > 0,
        ),
    );
    assert.ok(!row.entries.some((entry) => entry.purpose === "food"));
});
test("delivery is recorded as a location change and does not become colony consumption", () => {
    const { bank } = water();
    const state = applyCommand(createFarmstead(scenario), scenario, {
        type: "order-haul",
        request: {
            fromTileId: scenario.settlementTileId,
            toTileId: bank,
            goodId: scenario.crop.goodId,
            quantity: 20 / resourceMassKg(scenario.crop.goodId),
        },
    });
    const report = previewWeek(state, scenario);
    const delivery = report.events.find(
        (entry) => entry.kind === "work" && entry.workKind === "hauling",
    );
    assert.ok(
        delivery.movements.some(
            (entry) =>
                entry.direction === "input" &&
                entry.tileId === scenario.settlementTileId,
        ),
    );
    assert.ok(
        delivery.movements.some(
            (entry) => entry.direction === "output" && entry.tileId === bank,
        ),
    );
    const row = journalExpenses(report).find(
        (entry) => entry.resourceId === scenario.crop.goodId,
    );
    assert.ok(
        row.entries.every((entry) =>
            ["food", "storage"].includes(entry.purpose),
        ),
    );
});

test("timber production records raw forest consumption and both material outputs", () => {
    const tileId = scenario.tiles.find((tile) => tile.terrain === "forest").id;
    let state = applyCommand(createFarmstead(scenario), scenario, {
        type: "select-logging-site",
        tileId,
    });
    state = applyCommand(state, scenario, {
        type: "set-stock-reservation",
        request: { tileId, goodId: TIMBER_ID, quantity: 20 },
    });
    const report = previewWeek(state, scenario);
    const event = report.events.find(
        (entry) => entry.kind === "work" && entry.workKind === "production",
    );
    assert.ok(event.movements.some((entry) => entry.direction === "input"));
    assert.ok(
        event.movements.some(
            (entry) =>
                entry.direction === "output" && entry.resourceId === TIMBER_ID,
        ),
    );
    assert.ok(
        event.movements.some(
            (entry) =>
                entry.direction === "output" &&
                entry.resourceId === "wood-offcuts",
        ),
    );
    const input = event.movements.find((entry) => entry.direction === "input");
    const expense = journalExpenses(report).find(
        (row) => row.resourceId === input.resourceId,
    );
    close(
        expense.entries.find((entry) => entry.purpose === "production")
            .quantity,
        input.quantity,
    );
    const after = report.inventories[tileId].naturalResources[input.resourceId];
    close(
        expense.remaining,
        Object.values(report.inventories).reduce(
            (sum, cell) => sum + (cell.naturalResources[input.resourceId] ?? 0),
            0,
        ),
    );
    assert.ok(
        after < state.inventories[tileId].naturalResources[input.resourceId],
    );
    assert.match(render(eventsUI, state, report), /Древесина на корню/);
});
