import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const bundle = await build({
    stdin: {
        contents:
            'export {tradeMassLabel, TradeAmount} from "./components/trade-amount"; export {TradeAmountControl} from "./components/trade-amount-control"; export {lastSliderProps} from "./components/ui-kit"; export {nutritionDisplayValue} from "./components/nutrition-summary";',
        loader: "tsx",
        resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    },
    plugins: [
        {
            name: "observe-slider-boundary",
            setup(builder) {
                builder.onLoad({ filter: /ui-kit\.tsx$/ }, (args) => ({
                    contents:
                        readFileSync(args.path, "utf8").replace(
                            "export function AmountSlider(",
                            "function OriginalAmountSlider(",
                        ) +
                        "\nexport let lastSliderProps; export function AmountSlider(props) { lastSliderProps = props; return <OriginalAmountSlider {...props} />; }",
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
    external: ["react", "@wohex/domain-data/*"],
});
const module = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
    require,
    module,
    module.exports,
);
const { tradeMassLabel, TradeAmountControl } = module.exports;
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const normal = (text) => text.replace(/[\u00a0\u202f]/g, " ");

test("resource amounts use kg and tonnes without losing the minimum grain portion", () => {
    for (const [goodId, kg, label] of [
        ["research-barley", 131.25, "131,25 кг"],
        ["research-barley", 2150, "2,15 т"],
        ["research-barley", 0.15625, "0,15625 кг"],
        ["timber-8-inch", 820, "820 кг"],
        ["timber-8-inch", 999, "999 кг"],
        ["timber-8-inch", 1000, "1 т"],
        ["timber-8-inch", 0, "0 кг"],
    ])
        assert.equal(normal(tradeMassLabel(goodId, kg)), label);
});

test("liquids use litres and preserve the existing physical volume conversion", () => {
    // Existing prototype: 30 kg liquid = 36 l. Changing UI units must not
    // silently replace that density or alter the amount withdrawn from stock.
    assert.equal(tradeMassLabel("resource-water", 100), "120 л");
    assert.equal(tradeMassLabel("resource-water", 2.5), "3 л");
    assert.equal(tradeMassLabel("resource-water", 0), "0 л");
});

test("resource input offers metric measures and preserves the physical grain step", () => {
    let changedKg = null;
    const render = (goodId) =>
        renderToStaticMarkup(
            createElement(TradeAmountControl, {
                goodId,
                label: "Количество",
                valueKg: 0,
                maxKg: 1000,
                onChangeKg(value) {
                    changedKg = value;
                },
            }),
        );
    const grain = render("research-barley");
    const grainSlider = module.exports.lastSliderProps;
    assert.equal(changedKg, null, "Rendering must not change stock");
    assert.equal(grainSlider.step, 0.15625);
    grainSlider.onChange(0.15625);
    assert.equal(
        changedKg,
        0.15625,
        "One grain portion must keep its physical mass",
    );
    changedKg = null;
    const water = render("resource-water");
    const waterSlider = module.exports.lastSliderProps;
    assert.equal(changedKg, null);
    waterSlider.onChange(3);
    assert.equal(
        changedKg,
        2.5,
        "3 litres must map to the unchanged 2.5 kg stock quantity",
    );
    assert.deepEqual(
        [...grain.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]),
        ["kg", "tonne"],
    );
    assert.deepEqual(
        [...water.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]),
        ["litre"],
    );
});

test("nutrition mass display uses kilograms without changing the source three-pound limit", () => {
    assert.equal(module.exports.nutritionDisplayValue("weightLbs", 0), 0);
    assert.ok(
        Math.abs(
            module.exports.nutritionDisplayValue("weightLbs", 3) - 1.36077711,
        ) < 1e-9,
    );
});
