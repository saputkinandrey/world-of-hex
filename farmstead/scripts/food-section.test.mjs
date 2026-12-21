import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createCaravanScenario } from "./fixtures/caravan-scenario.mjs";
const require = createRequire(import.meta.url);
const React = require("react"),
    { renderToStaticMarkup } = require("react-dom/server");
const base = "../tmp/commonjs/farmstead/src/";
const { createFarmstead, applyCommand, previewWeek } = require(
    base + "simulation.js",
);
const { consumeWeek } = require(base + "weekly-consumption.js");
const { nutritionAssessment } = require(base + "nutrition-assessment.js");
const { foodInventoryForecast } = require(base + "inventory-forecast.js");
const { getFood, getGoodMassKg } = require(base + "catalog.js");
const { limitRationMass } = require(base + "ration-capacity.js");
const { physicalEntity } = require(base + "physical-entities.js");
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
async function ui(tab = "Запасы") {
    const bundle = await build({
        stdin: {
            contents:
                'export {FoodView} from "./components/food-view"; export {Nutrition} from "./components/nutrition-summary";',
            loader: "tsx",
            resolveDir: fileURLToPath(new URL("../", import.meta.url)),
        },
        plugins: [
            {
                name: "initial-tab-fixture",
                setup(builder) {
                    builder.onLoad({ filter: /food-view\.tsx$/ }, (args) => ({
                        contents: readFileSync(args.path, "utf8").replace(
                            'useState("Запасы")',
                            `useState(${JSON.stringify(tab)})`,
                        ),
                        loader: "tsx",
                    }));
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
const stocksUI = await ui(),
    nutritionUI = await ui("Питание");
const render = (View, props) =>
    renderToStaticMarkup(React.createElement(View, props));
const text = (html) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
function adults(count = 2) {
    const s = createCaravanScenario(5);
    return {
        ...s,
        residents: s.residents
            .filter((r) => r.ageBandId === "adults")
            .slice(0, count),
        initialStock: {
            ...s.initialStock,
            "food-peas": 1000,
            "resource-water": 5000,
        },
        initialRation: [
            { goodId: s.crop.goodId, dailyQuantity: 0 },
            { goodId: "food-peas", dailyQuantity: 0 },
            { goodId: "resource-water", dailyQuantity: 30 },
        ],
    };
}
function foodProps(scenario, state) {
    return {
        scenario,
        state,
        forecast: previewWeek(state, scenario),
        onCommand() {
            throw new Error("Rendering issued a command");
        },
    };
}

test("the personal mass ceiling limits both manual and automatic actual meals, preserving the configured intent and stock balance", () => {
    const s = adults(1);
    for (const mode of ["manual", "automatic"]) {
        let state = createFarmstead(s);
        state = applyCommand(state, s, {
            type: "set-ration",
            residentId: s.residents[0].id,
            goodId: "food-peas",
            dailyQuantity: 20,
        });
        state = applyCommand(state, s, {
            type: "set-grain-mode",
            residentId: s.residents[0].id,
            mode,
        });
        const before = structuredClone(state),
            forecast = previewWeek(state, s);
        for (const day of forecast.residents[0].days)
            assert.ok(day.supplied.weightLbs <= day.required.weightLbs + 1e-8);
        if (mode === "automatic")
            close(
                forecast.residents[0].days[0].lines.find(
                    (l) => l.goodId === "food-peas",
                ).consumed,
                15,
            );
        close(forecast.residents[0].days[0].supplied.weightLbs, 3);
        assert.deepEqual(state, before);
        const after = applyCommand(state, s, { type: "advance-week" });
        assert.deepEqual(after.journal[0], forecast);
        assert.equal(
            after.diets[0].ration.find((l) => l.goodId === "food-peas")
                .dailyQuantity,
            20,
        );
        const line = foodInventoryForecast({
            scenario: s,
            state,
            forecast,
        }).find((l) => l.goodId === "food-peas");
        close(line.stored + line.incoming - line.expense, line.remaining);
    }
});

test("missing non-grain food does not block available grain and drinks do not consume the food mass allowance", () => {
    const s = adults(1),
        grain = s.crop.goodId,
        grainUnits = 0.625 / getGoodMassKg(grain);
    const report = consumeWeek({
        scenario: s,
        stock: {
            [grain]: grainUnits * 10,
            "food-peas": 1,
            "resource-water": 5000,
        },
        diets: [
            {
                residentId: s.residents[0].id,
                grainMode: "automatic",
                ration: [
                    { goodId: grain, dailyQuantity: 0 },
                    { goodId: "food-peas", dailyQuantity: 20 },
                    { goodId: "resource-water", dailyQuantity: 150 },
                ],
            },
        ],
    });
    close(
        report.residents[0].days[0].lines.find((l) => l.goodId === grain)
            .consumed,
        grainUnits,
    );
    close(
        report.residents[0].days[0].lines.find(
            (l) => l.goodId === "resource-water",
        ).consumed,
        150,
    );
    for (const day of report.residents[0].days)
        assert.ok(day.supplied.weightLbs <= 3 + 1e-8);
});

test("bounded food claims leave no scarce food allocated to an impossible excess portion", () => {
    const s = adults(),
        report = consumeWeek({
            scenario: s,
            stock: { "food-peas": 10 },
            diets: s.residents.map((r, i) => ({
                residentId: r.id,
                grainMode: "manual",
                ration: [
                    { goodId: "food-peas", dailyQuantity: i === 0 ? 1000 : 3 },
                ],
            })),
        });
    close(
        report.residents.reduce(
            (sum, r) => sum + r.days[0].lines[0].consumed,
            0,
        ),
        10,
    );
    assert.ok(report.residents[1].days[0].lines[0].consumed > 0);
    for (const r of report.residents)
        for (const day of r.days)
            assert.ok(day.supplied.weightLbs <= day.required.weightLbs + 1e-8);
});

test("mass limiting preserves grain portions and never exceeds intent or capacity over varied availability", () => {
    const s = adults(1),
        grain = s.crop.goodId,
        step = physicalEntity(grain).quantityStep;
    for (let i = 0; i < 32; i++) {
        const ration = [
            { goodId: grain, dailyQuantity: (i % 5) * step },
            { goodId: "food-peas", dailyQuantity: i },
            { goodId: "resource-water", dailyQuantity: 30 },
        ];
        const bounded = limitRationMass({
            ration,
            available: {
                [grain]: (i % 3) * step,
                "food-peas": i % 7,
                "resource-water": 20,
            },
            maximumWeightLbs: (i % 5) * 0.75,
        });
        assert.ok(
            bounded.reduce(
                (sum, l) =>
                    sum +
                    l.dailyQuantity *
                        getFood(l.goodId).profile.weightPerUnitLbs,
                0,
            ) <=
                (i % 5) * 0.75 + 1e-8,
        );
        bounded.forEach((l, j) =>
            assert.ok(l.dailyQuantity <= ration[j].dailyQuantity + 1e-8),
        );
        close(
            bounded[0].dailyQuantity / step,
            Math.round(bounded[0].dailyQuantity / step),
        );
        close(bounded[2].dailyQuantity, 30);
    }
});

test("a water surplus for one resident cannot fill another resident's coverage meter", () => {
    const s = adults(),
        report = consumeWeek({
            scenario: s,
            stock: { "resource-water": 2000 },
            diets: s.residents.map((r, i) => ({
                residentId: r.id,
                grainMode: "manual",
                ration: [
                    {
                        goodId: "resource-water",
                        dailyQuantity: i === 0 ? 150 : 0,
                    },
                ],
            })),
        });
    const water = nutritionAssessment(report).metrics.find(
        (m) => m.key === "water",
    );
    close(water.supplied, 750);
    close(water.required, 270);
    close(water.covered, 135);
    const html = render(stocksUI.Nutrition, { report });
    assert.match(html, /aria-label="Вода, л"[^>]*><i style="width:50%"/);
    assert.ok(text(html).includes("Дефицит: 13,5"));
});

// Fixture totals are derived from their evidence, independently of the
// assessment being tested. Taste is a rate; the other nutrients are sums.
function sumNutritionEvidence(reports, tasteDivisor) {
    return Object.fromEntries(
        ["required", "supplied", "deficit"].map((part) => [
            part,
            Object.fromEntries(
                Object.keys(reports[0][part]).map((key) => [
                    key,
                    reports.reduce(
                        (sum, report) => sum + report[part][key],
                        0,
                    ) / (key === "taste" ? tasteDivisor : 1),
                ]),
            ),
        ]),
    );
}

test("mass assessment sums personal daily excess instead of comparing colony totals", () => {
    const s = adults(),
        original = consumeWeek({
            scenario: s,
            stock: { "food-peas": 1000 },
            diets: s.residents.map((r) => ({
                residentId: r.id,
                grainMode: "manual",
                ration: [{ goodId: "food-peas", dailyQuantity: 0 }],
            })),
        });
    // Independent report evidence: 4 lb for one person and zero for another,
    // each with a 3 lb daily ceiling. Aggregate 20/30 must not erase 5 lb excess.
    const residents = original.residents.map((resident, index) => {
        const days = resident.days.map((day) => ({
            ...day,
            supplied: { ...day.supplied, weightLbs: index === 0 ? 4 : 0 },
        }));
        return {
            ...resident,
            ...sumNutritionEvidence(days, days.length),
            days,
        };
    });
    const active = residents.filter(
        (resident) => resident.required.taste > 0,
    ).length;
    const days = original.days.map((day, index) => ({
        ...day,
        ...sumNutritionEvidence(
            residents.map((resident) => resident.days[index]),
            active,
        ),
    }));
    const report = {
        ...original,
        ...sumNutritionEvidence(residents, active),
        residents,
        days,
    };
    close(report.residents[0].supplied.weightLbs, 20);
    close(report.residents[0].required.weightLbs, 15);
    close(report.residents[1].supplied.weightLbs, 0);
    close(report.supplied.weightLbs, 20);
    close(report.required.weightLbs, 30);
    for (const day of report.days) {
        close(day.supplied.weightLbs, 4);
        close(day.required.weightLbs, 6);
    }
    close(report.required.taste, original.required.taste);
    for (const [index, resident] of report.residents.entries())
        close(
            resident.required.taste,
            original.residents[index].required.taste,
        );
    const metric = nutritionAssessment(report).metrics.find(
        (m) => m.key === "weightLbs",
    );
    close(metric.exceeded, 5);
    const html = render(stocksUI.Nutrition, { report });
    // The unchanged physical excess is 5 lb = 2.26796185 kg, displayed to 0.1 kg.
    assert.ok(text(html).includes("Превышение: 2,3"));
    assert.ok(!text(html).includes("В пределах лимита"));
});

test("food forecasts use the same future reservation state as the actual completed-field turn", () => {
    const s = createCaravanScenario(5);
    let state = applyCommand(createFarmstead(s), s, {
        type: "start-construction",
        tileId: s.settlementTileId,
        blueprintId: "field-acre",
    });
    const forecast = previewWeek(state, s),
        line = foodInventoryForecast({ scenario: s, state, forecast }).find(
            (l) => l.goodId === s.crop.goodId,
        ),
        after = applyCommand(state, s, { type: "advance-week" });
    assert.deepEqual(forecast.reservations, after.reservations);
    close(line.reservationTarget, 131.25);
    close(line.reserved, 131.25);
    close(line.free, line.remaining - 131.25);
    assert.equal(state.reservations.length, 0);
});

test("food overview distinguishes colony stock from food available in the feeding cell", () => {
    const s = createCaravanScenario(5),
        camp = s.tiles.find((t) => t.id === s.settlementTileId),
        other = s.tiles.find(
            (t) =>
                t.terrain !== "river" &&
                Math.abs(t.x - camp.x) + Math.abs(t.y - camp.y) === 1,
        );
    let state = createFarmstead(s);
    state = applyCommand(state, s, {
        type: "order-haul",
        request: {
            fromTileId: camp.id,
            toTileId: other.id,
            goodId: s.crop.goodId,
            quantity: state.stock[s.crop.goodId],
        },
    });
    state = applyCommand(state, s, { type: "advance-week" });
    state = applyCommand(state, s, { type: "advance-week" });
    const p = foodProps(s, state),
        line = foodInventoryForecast(p).find((l) => l.goodId === s.crop.goodId);
    close(line.availableForFood, 0);
    assert.ok(line.outsideFoodLocation > 2000);
    close(line.outsideFoodLocation + line.availableForFood, line.stored);
    assert.ok(line.missingFood > 0);
    const html = render(stocksUI.FoodView, p);
    assert.ok(text(html).includes("Для питания сейчас (лагерь): 0 кг"));
    assert.ok(text(html).includes("в остальных клетках:"));
});

test("both food tabs identify the forecast week and duration; expenditure detail and accessible labels use trade measures", () => {
    const s = createCaravanScenario(5),
        state = createFarmstead(s),
        p = foodProps(s, state);
    for (const View of [stocksUI.FoodView, nutritionUI.FoodView])
        assert.ok(
            text(render(View, p)).includes(
                "Прогноз следующего хода: год 1, неделя 4 · 5 дней",
            ),
        );
    const html = render(stocksUI.FoodView, p);
    // 29 residents of the ten fixture families: 87.5 kg of barley per week.
    assert.ok(text(html).includes("87,5 кг"));
    assert.ok(!text(html).includes("Расходы, кг:"));
    assert.match(html, /aria-label="Ячмень: запас сейчас 2,37 т/);
});
