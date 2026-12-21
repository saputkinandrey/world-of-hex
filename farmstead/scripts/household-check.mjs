import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const {
    createSettlerScenario,
} = require("../tmp/commonjs/farmstead/src/scenarios/settlers.js");
const all = createSettlerScenario(1);
assert.equal(all.households.length, 15);
assert.equal(new Set(all.households.map((f) => f.name)).size, 15);
assert.equal(
    all.households.reduce((sum, f) => sum + f.portrait.contribution, 0),
    95300,
);
for (const family of all.households) {
    const people = all.residents.filter((r) => r.householdId === family.id);
    const selected = createSettlerScenario(1, { householdIds: [family.id] });
    assert.deepEqual(selected.residents, people);
    assert.deepEqual(selected.households, [family]);
    assert.equal(
        people.length,
        Object.values(family.members).reduce((a, b) => a + b, 0),
    );
    for (const person of people) {
        const band = all.population.find(
            (g) => g.id === person.ageBandId,
        ).ageBand;
        assert(person.age >= band.ageFrom && person.age <= band.ageTo);
        assert(person.relationship && person.occupation);
    }
}
console.log(
    "15 households, 44 residents: selection preserves people, age bands and portraits; contributions total $95300.",
);
