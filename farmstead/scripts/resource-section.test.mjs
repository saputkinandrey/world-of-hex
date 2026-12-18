import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
const require = createRequire(import.meta.url);
const base = "../tmp/commonjs/farmstead/src/";
const { createSettlerScenario } = require(base + "scenarios/settlers.js");
const { createFarmstead, projectFarmsteadState } = require(
    base + "simulation.js",
);
const { cellCoordinates } = require(base + "map-coordinates.js");
const { resourceIndex } = require(base + "resource-index.js");
const { resourceStocks, resourceSources } = require(
    base + "resource-view-model.js",
);
const { cellInventory, setCellInventory } = require(base + "cell-inventory.js");
const { NATURAL_TIMBER_ID, naturalSourcePresets } = require(
    base + "forest-resources.js",
);
const { RIVER_WATER_ID } = require(base + "physical-entities.js");
const { advanceRiverFlows } = require(base + "river-flow.js");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

async function view(tab, capture) {
    const clicks = [];
    const bundle = await build({
        stdin: {
            loader: "tsx",
            resolveDir: fileURLToPath(new URL("../", import.meta.url)),
            contents:
                'export {ResourceView} from "./components/resource-view";',
        },
        plugins: [
            {
                name: "initial-tab-fixture",
                setup(builder) {
                    builder.onLoad(
                        { filter: /resource-view\.tsx$/ },
                        (args) => ({
                            contents: readFileSync(args.path, "utf8").replace(
                                'useState("Запасы")',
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
        external: [
            "react",
            "react-dom/server",
            "@wohex/domain-data/*",
            ...(capture ? ["./measured-list"] : []),
        ],
    });
    // The geometry-only list port lets the test invoke real row handlers without
    // inventing DOM measurements. Empty/pagination checks use the real list.
    function collect(node) {
        if (!node || typeof node !== "object") return;
        if (
            node.props?.onClick &&
            node.props["aria-label"]?.startsWith("Показать")
        )
            clicks.push(node.props.onClick);
        React.Children.forEach(node.props?.children, collect);
    }
    const module = { exports: {} };
    new Function("require", "module", "exports", bundle.outputFiles[0].text)(
        (name) =>
            name === "./measured-list" && capture
                ? {
                      MeasuredList: (props) =>
                          React.createElement(
                              React.Fragment,
                              null,
                              props.items.map((item) => {
                                  const row = props.renderItem(item);
                                  collect(row);
                                  return row;
                              }),
                          ),
                  }
                : require(name),
        module,
        module.exports,
    );
    return { View: module.exports.ResourceView, clicks };
}
const stocks = await view("Запасы", false);
const sources = await view("Источники", false);
function render(View, scenario, state, onLocate = () => {}) {
    return renderToStaticMarkup(
        React.createElement(View, {
            scenario,
            state,
            onLocate,
            onCommand: () => {
                throw new Error("Reading resources issued a command");
            },
        }),
    );
}

test("stock and source locations share map coordinates while cell IDs stay unchanged", () => {
    const s = createSettlerScenario(5),
        state = createFarmstead(s);
    const rows = resourceStocks(
        new Map(s.tiles.map((tile) => [tile.id, tile])),
        resourceIndex(state.inventories).stored,
    );
    const camp = s.tiles.find((tile) => tile.id === s.settlementTileId);
    assert.equal(camp.id, "7:9");
    assert.equal(cellCoordinates(rows[0].tile), "8:10");
    assert.equal(rows[0].tile, camp);
    const html = render(stocks.View, s, state);
    assert.match(html, /Клетка 8:10/);
    assert.ok(!html.includes("Клетка 7:9"));
});

test("source projection follows depletion, replenishment and independent cell recovery without mutating stocks", () => {
    const s = createSettlerScenario(5),
        state = createFarmstead(s);
    const before = structuredClone(state);
    const river = s.tiles.find((tile) => tile.terrain === "river");
    const forest = s.tiles.find((tile) => tile.terrain === "forest");
    const first = resourceSources(s, resourceIndex(state.inventories).natural);
    close(first.find((row) => row.tile.id === river.id).quantity, 1000000);
    close(
        first.find((row) => row.tile.id === forest.id).recoveries[0].share,
        0.5,
    );
    const cell = cellInventory(state.inventories, river.id);
    const depleted = setCellInventory(state.inventories, river.id, {
        ...cell,
        naturalResources: { ...cell.naturalResources, [RIVER_WATER_ID]: 0 },
    });
    const row = resourceSources(s, resourceIndex(depleted).natural).find(
        (row) => row.tile.id === river.id,
    );
    close(row.quantity, 0);
    assert.deepEqual(row.exchange, {
        inflowPerWeek: 100000,
        nominalOutflowPerWeek: 100000,
    });
    const replenished = advanceRiverFlows(depleted, s);
    close(
        resourceSources(s, resourceIndex(replenished).natural).find(
            (row) => row.tile.id === river.id,
        ).quantity,
        100000,
    );
    const changed = {
        ...s,
        tiles: s.tiles.map((tile) =>
            tile.id === forest.id
                ? {
                      ...tile,
                      quality: {
                          ...tile.quality,
                          forest: {
                              ...tile.quality.forest,
                              timberRecoveryShare: 0.37,
                          },
                      },
                  }
                : tile,
        ),
    };
    close(
        resourceSources(changed, resourceIndex(state.inventories).natural).find(
            (row) => row.tile.id === forest.id,
        ).recoveries[0].share,
        0.37,
    );
    assert.deepEqual(state, before);
});

test("source locations follow content definitions rather than a forest/river branch in the view", () => {
    const s = createSettlerScenario(5),
        state = createFarmstead(s);
    const hill = s.tiles.find((tile) => tile.terrain === "hills");
    const index = naturalSourcePresets.findIndex(
        (source) => source.resourceId === NATURAL_TIMBER_ID,
    );
    const definition = naturalSourcePresets[index];
    naturalSourcePresets[index] = {
        ...definition,
        terrains: [...definition.terrains, "hills"],
    };
    try {
        const cell = cellInventory(state.inventories, hill.id);
        const inventories = setCellInventory(state.inventories, hill.id, {
            ...cell,
            naturalResources: {
                ...cell.naturalResources,
                [NATURAL_TIMBER_ID]: 8,
            },
        });
        const row = resourceSources(s, resourceIndex(inventories).natural).find(
            (row) =>
                row.tile.id === hill.id && row.resourceId === NATURAL_TIMBER_ID,
        );
        assert.ok(row);
        close(row.quantity, 8);
    } finally {
        naturalSourcePresets[index] = definition;
    }
});

test("the real shared list explains both empty tabs and keeps disabled one-page navigation", () => {
    const s = createSettlerScenario(5),
        initial = createFarmstead(s);
    const state = projectFarmsteadState({ ...initial, inventories: {} });
    for (const [fixture, scenario, label] of [
        [stocks, s, "Запасов нет."],
        [
            sources,
            {
                ...s,
                tiles: s.tiles.filter(
                    (tile) =>
                        tile.terrain !== "forest" && tile.terrain !== "river",
                ),
            },
            "Источников ресурсов нет.",
        ],
    ]) {
        const html = render(fixture.View, scenario, state);
        assert.ok(html.includes(label));
        assert.ok(html.includes("1 / 1"));
        assert.match(html, /aria-label="Предыдущая страница" disabled/);
        assert.match(html, /aria-label="Следующая страница" disabled/);
    }
});

test("source cards show stock, inflow and nominal outflow and reflect an empty river", () => {
    const s = createSettlerScenario(5),
        initial = createFarmstead(s),
        river = s.tiles.find((tile) => tile.terrain === "river");
    const scenario = { ...s, tiles: [river] };
    const cell = cellInventory(initial.inventories, river.id);
    const depleted = projectFarmsteadState({
        ...initial,
        inventories: setCellInventory(initial.inventories, river.id, {
            ...cell,
            naturalResources: { ...cell.naturalResources, [RIVER_WATER_ID]: 0 },
        }),
    });
    const localInitial = projectFarmsteadState({
        ...initial,
        inventories: { [river.id]: cell },
    });
    const localDepleted = projectFarmsteadState({
        ...depleted,
        inventories: {
            [river.id]: cellInventory(depleted.inventories, river.id),
        },
    });
    const before = render(sources.View, scenario, localInitial),
        after = render(sources.View, scenario, localDepleted);
    assert.notEqual(before, after);
    assert.ok(after.includes("Приток:"));
    assert.ok(after.includes("номинальный отток:"));
    assert.match(after, /0 кг/);
});

test("stock and source actions preserve their destination tab through the common location contract", async () => {
    const s = createSettlerScenario(5),
        state = createFarmstead(s);
    for (const [tab, expected] of [
        ["Запасы", "Запасы"],
        ["Источники", "Участок"],
    ]) {
        const fixture = await view(tab, true),
            destinations = [];
        render(fixture.View, s, state, (location) =>
            destinations.push(location),
        );
        assert.ok(fixture.clicks.length > 0);
        fixture.clicks[0]();
        assert.equal(destinations[0].tab, expected);
        assert.ok(s.tiles.includes(destinations[0].tile));
    }
});
