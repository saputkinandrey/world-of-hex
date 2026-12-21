import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const {
    createSettlerScenario,
} = require("../tmp/commonjs/farmstead/src/scenarios/settlers.js");
const {
    quoteExpedition,
    WAGON_PAYLOAD_KG,
} = require("../tmp/commonjs/farmstead/src/expedition.js");
const { getGoodMassKg } = require("../tmp/commonjs/farmstead/src/catalog.js");
let seed = 1;
while (createSettlerScenario(seed).households.length < 2) seed++;
const all = createSettlerScenario(seed),
    ids = [all.households[0].id];
const preview = createSettlerScenario(seed, { householdIds: ids });
const grainKg =
    preview.initialStock[preview.crop.goodId] *
    getGoodMassKg(preview.crop.goodId);
const count = Math.ceil(grainKg / WAGON_PAYLOAD_KG);
const oxen = Array.from({ length: count * 2 }, (_, i) => ({
    id: `ox-${i}`,
    condition: "healthy",
}));
const wagons = Array.from({ length: count }, (_, i) => ({
    id: `wagon-${i}`,
    oxIds: oxen.slice(i * 2, i * 2 + 2).map((o) => o.id),
}));
const order = { grainKg, wagons, oxen };
const quote = quoteExpedition(all.households, ids, grainKg, order);
assert.deepEqual(quote.errors, []);
assert(
    quoteExpedition(all.households, ids, grainKg, {
        ...order,
        grainKg: grainKg - 1,
    }).remaining > quote.remaining,
);
assert(
    quoteExpedition(all.households, ids, grainKg, {
        ...order,
        wagons: wagons.map((w) => ({ ...w, oxIds: [] })),
    }).errors.some((e) => e.includes("тяги")),
);
assert(
    quoteExpedition(all.households, ids, grainKg, {
        ...order,
        grainKg: quote.capacityKg + 1,
    }).errors.some((e) => e.includes("Перевес")),
);
assert(
    quoteExpedition(all.households, ids, grainKg, {
        ...order,
        grainKg: 100000,
    }).errors.some((e) => e.includes("денег")),
);
const scenario = createSettlerScenario(seed, {
    householdIds: ids,
    grainKg,
    order,
});
assert.deepEqual(
    scenario.expedition.founderIds,
    all.households.map((f) => f.id),
);
assert.equal(scenario.expedition.capital, quote.capital);
assert.equal(scenario.expedition.money, quote.remaining);
assert.equal(scenario.expedition.order, order);
assert.equal(scenario.households.length, 1);
console.log({
    seed,
    founders: all.households.length,
    passengers: ids,
    grainKg,
    wagons: count,
    money: quote.remaining,
});
