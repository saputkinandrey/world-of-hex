import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const base = "../tmp/commonjs/farmstead/src/";
const { createSettlerScenario } = require(base + "scenarios/settlers.js");
const { createFarmstead, applyCommand, previewWeek } = require(
    base + "simulation.js",
);
const { consumeWeek } = require(base + "weekly-consumption.js");
const { residentNutritionNeeds } = require(base + "resident-profile.js");
const { dailyGrainLimitUnits } = require(base + "grain-ration.js");
const { getGoodMassKg } = require(base + "catalog.js");
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const parts = ["required", "supplied", "deficit"];
const nutrients = ["protein", "energy", "water", "weightLbs"];
function pair() {
    const source = createSettlerScenario(5);
    return {
        ...source,
        residents: source.residents
            .filter((resident) => resident.ageBandId === "adults")
            .slice(0, 2),
        initialRation: [
            { goodId: source.crop.goodId, dailyQuantity: 0 },
            { goodId: "food-peas", dailyQuantity: 0 },
            { goodId: "resource-water", dailyQuantity: 30 },
        ],
    };
}
test("colony nutrition and every product expenditure are sums of named residents", () => {
    const scenario = createSettlerScenario(5),
        state = createFarmstead(scenario),
        report = previewWeek(state, scenario);
    assert.equal(report.residents.length, scenario.residents.length);
    for (const person of report.residents) {
        const need = residentNutritionNeeds(
            scenario.residents.find(
                (resident) => resident.id === person.residentId,
            ),
            scenario.population,
        );
        for (const key of nutrients) close(person.required[key], need[key] * 5);
    }
    for (const part of parts)
        for (const key of nutrients)
            close(
                report[part][key],
                report.residents.reduce(
                    (sum, person) => sum + person[part][key],
                    0,
                ),
            );
    for (const line of report.lines)
        for (const key of ["requested", "consumed", "missing"])
            close(
                line[key],
                report.residents.reduce(
                    (sum, person) =>
                        sum +
                        (person.lines.find(
                            (entry) => entry.goodId === line.goodId,
                        )?.[key] ?? 0),
                    0,
                ),
            );
});
test("changing one resident's ration preserves other menus and their actual meals", () => {
    const scenario = pair();
    scenario.initialStock = {
        ...scenario.initialStock,
        "resource-water": 10000,
    };
    const state = createFarmstead(scenario),
        id = state.diets[0].residentId;
    const next = applyCommand(state, scenario, {
        type: "set-ration",
        residentId: id,
        goodId: "resource-water",
        dailyQuantity: 0,
    });
    assert.equal(next.diets[1], state.diets[1]);
    const before = previewWeek(state, scenario),
        after = previewWeek(next, scenario);
    assert.deepEqual(before.residents[1], after.residents[1]);
    assert.ok(
        after.residents[0].deficit.water > before.residents[0].deficit.water,
    );
    assert.equal(next.diets[0].grainMode, "automatic");
    const manual = applyCommand(next, scenario, {
        type: "set-grain-mode",
        residentId: id,
        mode: "manual",
    });
    assert.equal(manual.diets[0].grainMode, "manual");
    assert.equal(manual.diets[1].grainMode, "automatic");
});
test("one resident's protein surplus cannot cancel another resident's deficit", () => {
    const scenario = pair(),
        state = createFarmstead(scenario);
    const diets = state.diets.map((diet, index) => ({
        ...diet,
        grainMode: "manual",
        ration: diet.ration.map((line) => ({
            ...line,
            dailyQuantity: line.goodId === "food-peas" && index === 0 ? 12 : 0,
        })),
    }));
    const report = consumeWeek({
        scenario,
        diets,
        stock: { "food-peas": 1000 },
    });
    assert.ok(report.supplied.protein > report.required.protein);
    assert.ok(report.residents[1].deficit.protein > 0);
    close(report.deficit.protein, report.residents[1].deficit.protein);
});
test("scarce food is shared by personal claims and is independent of roster order", () => {
    const scenario = pair(),
        state = createFarmstead(scenario),
        grain = scenario.crop.goodId;
    const diets = state.diets.map((diet) => ({
        ...diet,
        grainMode: "manual",
        ration: [{ goodId: grain, dailyQuantity: dailyGrainLimitUnits(grain) }],
    }));
    const stock = { [grain]: 0.625 / getGoodMassKg(grain) };
    const forward = consumeWeek({ scenario, diets, stock });
    const reverse = consumeWeek({
        scenario: { ...scenario, residents: [...scenario.residents].reverse() },
        diets: [...diets].reverse(),
        stock,
    });
    close(forward.stock[grain], 0);
    for (const person of forward.residents) {
        close(person.lines[0].consumed * getGoodMassKg(grain), 0.3125);
        const reversed = reverse.residents.find(
            (entry) => entry.residentId === person.residentId,
        );
        for (const part of parts)
            for (const key of nutrients)
                close(person[part][key], reversed[part][key]);
    }
});
test("population summary counts cannot fabricate meals for nonexistent residents", () => {
    const scenario = pair(),
        state = createFarmstead(scenario);
    const exaggerated = {
        ...scenario,
        population: scenario.population.map((group) => ({
            ...group,
            count: 10000,
        })),
    };
    const before = consumeWeek({
        scenario,
        diets: state.diets,
        stock: state.stock,
    });
    const after = consumeWeek({
        scenario: exaggerated,
        diets: state.diets,
        stock: state.stock,
    });
    assert.deepEqual(after, before);
});
test("nutrition rejects missing or duplicate personal diets", () => {
    const scenario = pair(),
        state = createFarmstead(scenario);
    assert.throws(
        () => consumeWeek({ scenario, diets: [], stock: state.stock }),
        /exactly one diet/,
    );
    assert.throws(
        () =>
            consumeWeek({
                scenario,
                diets: [state.diets[0], state.diets[0]],
                stock: state.stock,
            }),
        /exactly one diet/,
    );
});
