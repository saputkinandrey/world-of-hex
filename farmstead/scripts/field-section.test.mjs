import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
const require = createRequire(import.meta.url);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const base = "../tmp/commonjs/farmstead/src/";
const { createSettlerScenario } = require(base + "scenarios/settlers.js");
const { createFarmstead, applyCommand, previewWeek } = require(
    base + "simulation.js",
);
const { scenarioWithTerritory } = require(base + "territory-state.js");
const { fieldRows } = require(base + "field-view-model.js");
const { resourceIndex } = require(base + "resource-index.js");
async function ui(tab = "Поля") {
    const bundle = await build({
        stdin: {
            loader: "tsx",
            resolveDir: fileURLToPath(new URL("../", import.meta.url)),
            contents: `
        export {FarmingView} from "./components/farming-view";
        export {FieldCard} from "./components/field-card";
        export {CellInspector} from "./components/cell-inspector";
        export {calendarWeekLabel} from "./components/calendar-label";
        export {barleyFertilityProfile} from "./src/crop-biology";
        export {pageRanges} from "./components/measured-list";
        export {pageContainingItem} from "./components/list-page";
    `,
        },
        plugins: [
            {
                name: "initial-view-fixture",
                setup(builder) {
                    builder.onLoad(
                        { filter: /farming-view\.tsx$/ },
                        (args) => ({
                            contents: readFileSync(args.path, "utf8").replace(
                                'useState("Поля")',
                                `useState(${JSON.stringify(tab)})`,
                            ),
                            loader: "tsx",
                        }),
                    );
                    // Exercise the real layout algorithm without exporting a test-only API.
                    builder.onLoad(
                        { filter: /measured-list\.tsx$/ },
                        (args) => ({
                            contents:
                                readFileSync(args.path, "utf8") +
                                "\nexport {pageRanges};",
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
const fieldsUI = await ui(),
    planUI = await ui("План");
function fixture(count = 1) {
    const baseScenario = createSettlerScenario(5);
    let state = createFarmstead(baseScenario);
    for (let i = 0; i < count; i++)
        state = applyCommand(state, baseScenario, {
            type: "start-construction",
            tileId: baseScenario.settlementTileId,
            blueprintId: "field-acre",
        });
    state = applyCommand(state, baseScenario, { type: "advance-week" });
    return {
        baseScenario,
        state,
        scenario: scenarioWithTerritory(baseScenario, state.territory),
    };
}
function props(fixture) {
    return {
        scenario: fixture.scenario,
        state: fixture.state,
        forecast: previewWeek(fixture.state, fixture.baseScenario),
        onCommand() {
            throw new Error("Rendering must not issue work");
        },
        onLocate() {},
    };
}
function render(View, input) {
    return renderToStaticMarkup(React.createElement(View, input));
}
function text(html) {
    return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}
function rows(input) {
    return fieldRows({
        definitions: input.scenario.fields,
        plots: input.state.fields.plots,
        sites: input.state.sites,
        tiles: input.scenario.tiles,
        natural: resourceIndex(input.state.inventories).natural,
    });
}

test("a growing field retains completed sowing separately from unstarted harvest", () => {
    const f = fixture();
    f.state = applyCommand(f.state, f.baseScenario, { type: "start-sowing" });
    f.state = applyCommand(f.state, f.baseScenario, { type: "advance-week" });
    const p = props(f),
        before = structuredClone(f.state),
        html = render(fieldsUI.FarmingView, p);
    assert.equal(f.state.fields.plots[0].phase, "growing");
    assert.match(
        html,
        /aria-label="Посев" aria-valuenow="2.5"[^>]*aria-valuemax="2.5"/,
    );
    assert.match(
        html,
        /aria-label="Уборка" aria-valuenow="0"[^>]*aria-valuemax="6"/,
    );
    assert.ok(text(html).includes("Посев: 2,5 / 2,5 трудодня"));
    assert.deepEqual(f.state, before);
});

test("sowing dates use the Hex year and week, including second-year dates", () => {
    const f = fixture();
    while (f.state.elapsedDays < 21 * 5)
        f.state = applyCommand(f.state, f.baseScenario, {
            type: "advance-week",
        });
    f.state = applyCommand(f.state, f.baseScenario, { type: "start-sowing" });
    f.state = applyCommand(f.state, f.baseScenario, { type: "advance-week" });
    assert.equal(fieldsUI.calendarWeekLabel(18), "год 1, неделя 18");
    assert.equal(fieldsUI.calendarWeekLabel(19), "год 2, неделя 1");
    assert.ok(
        text(render(fieldsUI.FarmingView, props(f))).includes(
            "год 2, неделя 4: 1 акр",
        ),
    );
});

test("same-cell field modules have distinct object names and navigate to their actual object", () => {
    const f = fixture(2),
        p = props(f),
        prepared = rows(p),
        destinations = [];
    assert.notEqual(prepared[0].site.name, prepared[1].site.name);
    for (const row of prepared) {
        const element = fieldsUI.FieldCard.type({
            row,
            grainId: p.scenario.crop.goodId,
            onLocate: (location) => destinations.push(location),
        });
        function visit(node) {
            if (!node || typeof node !== "object") return;
            if (
                node.props?.onClick &&
                node.props["aria-label"]?.startsWith("Показать")
            )
                node.props.onClick();
            React.Children.forEach(node.props?.children, visit);
        }
        visit(element);
    }
    assert.deepEqual(
        destinations.map((d) => d.objectId),
        prepared.map((row) => row.site.id),
    );
    assert.ok(
        destinations.every(
            (d) =>
                d.tab === "Объекты" &&
                d.tile.id === p.scenario.settlementTileId,
        ),
    );
    const selected = prepared[1].site;
    const html = render(fieldsUI.CellInspector, {
        ...p,
        tile: prepared[1].tile,
        initialTab: "Объекты",
        initialObjectId: selected.id,
        onClose() {},
    });
    assert.ok(
        html.includes(
            `aria-label="Объект: ${selected.name}" aria-expanded="true"`,
        ),
    );
    assert.ok(
        html.includes(
            `aria-label="Объект: ${prepared[0].site.name}" aria-expanded="false"`,
        ),
    );
});

test("seed and harvest amounts use the same trade formatter as stocks without changing physical flows", () => {
    const f = fixture();
    f.state = applyCommand(f.state, f.baseScenario, { type: "start-sowing" });
    const p = props(f),
        html = render(fieldsUI.FarmingView, p),
        seed = p.forecast.seedConsumedKg;
    assert.ok(Math.abs(seed - 131.25) < 1e-8);
    assert.ok(text(html).includes("4 медимна 18 хойников"));
    assert.ok(text(html).includes("семена на следующий ход"));
    const after = applyCommand(f.state, f.baseScenario, {
        type: "advance-week",
    });
    assert.deepEqual(after.journal[0], p.forecast);
});

test("fertility explanation reads the active crop profile instead of repeating its constants", () => {
    const f = fixture(),
        nutrient = planUI.barleyFertilityProfile.nutrients[0],
        previous = nutrient.required;
    nutrient.required = 35;
    try {
        assert.ok(
            text(render(planUI.FarmingView, props(f))).includes(
                "Красное — 35%",
            ),
        );
    } finally {
        nutrient.required = previous;
    }
});

test("unavailable field actions explain their reason in visible text linked to the disabled button", () => {
    const scenario = createSettlerScenario(5),
        state = createFarmstead(scenario),
        html = render(fieldsUI.FarmingView, {
            scenario,
            state,
            forecast: previewWeek(state, scenario),
            onCommand() {},
            onLocate() {},
        });
    assert.ok(text(html).includes("Полей нет. Посев и сбор пока недоступны."));
    assert.match(html, /disabled="" aria-describedby="[^"]+"/);
    assert.ok(!html.includes('title="Полей нет.'));
});

test("field projections join indexed identities once, and card rendering never searches source collections", () => {
    const p = props(fixture(2)),
        before = structuredClone(p.state);
    const noFind = (array) =>
        new Proxy(array, {
            get(target, key, receiver) {
                if (key === "find") throw new Error("Repeated identity search");
                return Reflect.get(target, key, receiver);
            },
        });
    const prepared = fieldRows({
        definitions: noFind(p.scenario.fields),
        plots: noFind(p.state.fields.plots),
        sites: noFind(p.state.sites),
        tiles: noFind(p.scenario.tiles),
        natural: resourceIndex(p.state.inventories).natural,
    });
    for (const row of prepared)
        render(fieldsUI.FieldCard, {
            row,
            grainId: p.scenario.crop.goodId,
            onLocate() {},
        });
    assert.deepEqual(p.state, before);
});

test("common measured paging reveals the requested object among 44 rows", () => {
    const pages = fieldsUI.pageRanges(
        {
            height: 400,
            rowHeights: Array(44).fill(100),
            gap: 8,
            footerHeight: 40,
            footerGap: 0,
        },
        44,
    );
    assert.equal(pages.length, 15);
    assert.equal(fieldsUI.pageContainingItem(pages, 43), 14);
    assert.equal(fieldsUI.pageContainingItem(pages, 0), 0);
    assert.throws(
        () => fieldsUI.pageContainingItem(pages, 44),
        /Unknown measured-list item/,
    );
});

test("harvest progress totals only the processes of actually sown cohorts", () => {
    const f = fixture();
    const { summarizePopulation } = require("@wohex/domain-data/economy");
    const workforce = summarizePopulation(f.scenario.population).workforce;
    const limited = {
        ...f.baseScenario,
        population: f.baseScenario.population.map((group) => ({
            ...group,
            ageBand: {
                ...group.ageBand,
                workforceMultiplier:
                    (group.ageBand.workforceMultiplier * 0.05) / workforce,
            },
        })),
    };
    f.state = applyCommand(f.state, limited, { type: "start-sowing" });
    f.state = applyCommand(f.state, limited, { type: "advance-week" });
    const prepared = rows(props(f));
    assert.equal(prepared[0].plot.cohorts.length, 1);
    assert.ok(Math.abs(prepared[0].harvesting.requiredPersonDays - 0.6) < 1e-8);
    const html = render(fieldsUI.FieldCard, {
        row: prepared[0],
        grainId: f.scenario.crop.goodId,
        onLocate() {},
    });
    assert.ok(text(html).includes("Уборка: 0 / 0,6 трудодня"));
    assert.ok(text(html).includes("Посев: 0,25 / 2,5 трудодня"));
});
