import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const require = createRequire(import.meta.url);
const result = await build({
    stdin: {
        loader: "tsx",
        resolveDir: fileURLToPath(new URL("../", import.meta.url)),
        contents: `
        export {ResidentCard} from "./components/resident-card";
        export {createSettlerScenario} from "./src/scenarios/settlers";
        export {createFarmstead,previewWeek} from "./src/simulation";
        export {renderToStaticMarkup} from "react-dom/server";
        export {createElement} from "react";
    `,
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    jsx: "automatic",
    external: ["react", "react-dom/server", "@wohex/domain-data/*"],
});
const bundled = { exports: {} };
new Function("require", "module", "exports", result.outputFiles[0].text)(
    require,
    bundled,
    bundled.exports,
);
const {
    ResidentCard,
    createSettlerScenario,
    createFarmstead,
    previewWeek,
    renderToStaticMarkup,
    createElement,
} = bundled.exports;
function residentScenario(peas = 0) {
    const base = createSettlerScenario(5);
    const resident = base.residents.find(
        (entry) => entry.ageBandId === "adults",
    );
    return {
        ...base,
        residents: [resident],
        initialStock: { ...base.initialStock, "food-peas": peas },
        initialRation: [
            { goodId: base.crop.goodId, dailyQuantity: 0 },
            { goodId: "food-peas", dailyQuantity: 6 },
            { goodId: "resource-water", dailyQuantity: 30 },
        ],
    };
}
function renderCard(scenario) {
    const state = createFarmstead(scenario),
        forecast = previewWeek(state, scenario);
    const html = renderToStaticMarkup(
        createElement(ResidentCard, {
            scenario,
            state,
            forecast,
            resident: scenario.residents[0],
            onClose: () => {},
            onCommand: () => {
                throw new Error("Rendering must not issue a command");
            },
        }),
    );
    return { forecast, html, text: html.replace(/<[^>]*>/g, "") };
}
test("resident card combines daily nutrition and ration, with a three-pound daily mass ceiling", () => {
    const { html, text } = renderCard(residentScenario());
    assert.ok(!html.includes('role="tab"'));
    assert.equal(
        (html.match(/class="nutrition-summary-row"/g) || []).length,
        5,
    );
    assert.ok(html.includes("Режим зернового рациона"));
    assert.ok(text.includes("Суточное питание"));
    assert.match(text, /Масса пищи · предел, фунты1,4 \/ 3/);
    assert.match(text, /Ячмень1 хойник\/день/);
});
test("daily grain preview uses the actual first-day plan rather than a weekly average", () => {
    const { forecast, text } = renderCard(residentScenario(6));
    const person = forecast.residents[0];
    const grain = forecast.lines.find(
        (line) =>
            line.goodId !== "food-peas" && line.goodId !== "resource-water",
    ).goodId;
    assert.equal(
        person.days[0].lines.find((line) => line.goodId === grain).requested,
        person.days[1].lines.find((line) => line.goodId === grain).requested /
            4,
    );
    assert.ok(
        person.days[1].lines.find((line) => line.goodId === grain).requested >
            0,
    );
    assert.ok(person.lines.find((line) => line.goodId === grain).requested > 0);
    assert.match(text, /Ячмень0,25 хойника\/день/);
    assert.match(text, /Масса пищи · предел, фунты1,5 \/ 3/);
});
