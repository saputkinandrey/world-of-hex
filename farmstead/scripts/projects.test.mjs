import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const {
    advanceProject,
    createProject,
    manufacturedMass,
    materialMass,
    projectWork,
} = require("@wohex/domain-data/economy");
const iron = { id: "iron", name: "Iron", densityKgPerCubicMeter: 7800 };
const stock = (id) => ({
    id,
    name: id,
    kind: "good",
    locationScope: "cell",
    unitMassKg: 1,
});
const fixed = (id, mass) => ({
    id,
    name: id,
    kind: "resource",
    locationScope: "project",
    unitMassKg: mass,
});
const object = (id, mass) => ({
    id,
    name: id,
    composition: [
        {
            material: iron,
            referenceVolumeCubicMeters: mass / iron.densityKgPerCubicMeter,
            pf: 1,
        },
    ],
    components: [],
});
const node = (id, inputs, outputs, dependencies = [], days = 2) => ({
    dependencies,
    process: {
        id,
        name: id,
        inputs,
        outputs,
        means: [],
        requiredPersonDays: days,
        referenceSkill: 12,
        executionMode: "active",
    },
});
const flow = (entity, quantity) => ({ entity, quantity });
const budget = { availablePersonDays: 20, usedPersonDays: 0 };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test("the reusable process graph builds a device with typed stationary component outputs, not a building-specific branch", () => {
    const core = fixed("machine-core", 2);
    const device = fixed("machine", 5);
    const definition = {
        id: "machine-project",
        name: "Machine",
        object: object("machine", 5),
        nodes: [
            node("forge-core", [flow(stock("iron-stock"), 2)], [flow(core, 1)]),
            node(
                "assemble",
                [flow(core, 1), flow(stock("casing-stock"), 3)],
                [flow(device, 1)],
                ["forge-core"],
            ),
        ],
    };
    let graph = createProject(definition);
    const available = new Map([
        ["iron-stock", 2],
        ["casing-stock", 3],
    ]);
    const first = advanceProject({
        project: graph,
        available,
        budget,
        labourLimit: 20,
    });
    assert.equal(first.complete, false);
    assert.equal(first.project.resources[core.id], 1);
    graph = first.project;
    const result = advanceProject({
        project: graph,
        available,
        budget: first.budget,
        labourLimit: 20,
    });
    assert.equal(result.complete, true);
    assert.equal(result.project.resources[core.id], 0);
    assert.equal(result.project.resources[device.id], 1);
    close(result.budget.usedPersonDays, 4);
    close(manufacturedMass(result.project.definition.object), 5);
    assert.deepEqual(graph, first.project);
});

test("multi-input processes spend work and every material proportionally to their scarcest input", () => {
    const definition = {
        id: "two-inputs",
        name: "Two inputs",
        object: object("output", 5),
        nodes: [
            node(
                "join",
                [flow(stock("a"), 2), flow(stock("b"), 3)],
                [flow(fixed("output", 5), 1)],
            ),
        ],
    };
    const initial = createProject(definition);
    const result = advanceProject({
        project: initial,
        available: new Map([
            ["a", 2],
            ["b", 1.5],
        ]),
        budget,
        labourLimit: 20,
    });
    close(result.budget.usedPersonDays, 1);
    close(result.inputs[0].quantity, 1);
    close(result.inputs[1].quantity, 1.5);
    close(result.outputs[0].quantity, 0.5);
    assert.equal(result.complete, false);
    const blocked = advanceProject({
        project: result.project,
        available: new Map([
            ["a", 1],
            ["b", 0],
        ]),
        budget: result.budget,
        labourLimit: 20,
    });
    assert.equal(blocked.project, result.project);
    assert.equal(blocked.budget, result.budget);
    assert.equal(projectWork(initial).completedPersonDays, 0);
});

test("blocked graph branches leave available labour to independent branches and join only after both dependencies", () => {
    const nodes = [
        node("a", [flow(stock("a"), 1)], [flow(fixed("part-a", 1), 1)]),
        node("b", [flow(stock("b"), 1)], [flow(fixed("part-b", 1), 1)]),
        node(
            "join",
            [flow(fixed("part-a", 1), 1), flow(fixed("part-b", 1), 1)],
            [flow(fixed("joined", 2), 1)],
            ["a", "b"],
        ),
    ];
    const graph = createProject({
        id: "branches",
        name: "Branches",
        object: object("joined", 2),
        nodes,
    });
    const result = advanceProject({
        project: graph,
        budget,
        labourLimit: 20,
        available: new Map([["b", 1]]),
    });
    assert.equal(result.project.resources["part-b"], 1);
    assert.equal(result.project.resources["part-a"], undefined);
    assert.equal(result.project.resources.joined, undefined);
});

test("process definitions reject material creation, invalid PF and invalid dependency graphs", () => {
    const definition = {
        id: "invalid",
        name: "Invalid",
        object: object("output", 1),
        nodes: [
            node(
                "make",
                [flow(stock("a"), 1)],
                [flow(fixed("output", 100), 1)],
            ),
        ],
    };
    assert.throws(() => createProject(definition), /mass balance/);
    assert.throws(
        () =>
            materialMass({
                material: iron,
                referenceVolumeCubicMeters: 1,
                pf: 1.2,
            }),
        /PF/,
    );
    const valid = node(
        "a",
        [flow(stock("a"), 1)],
        [flow(fixed("output", 1), 1)],
        ["missing"],
    );
    assert.throws(
        () => createProject({ ...definition, nodes: [valid] }),
        /Missing project process/,
    );
    assert.throws(
        () =>
            createProject({
                ...definition,
                nodes: [{ ...valid, dependencies: ["a"] }],
            }),
        /Cyclic/,
    );
});

test("multiple input entries for the same material share one available stock", () => {
    const definition = {
        id: "same-material",
        name: "Same material",
        object: object("output", 5),
        nodes: [
            node(
                "join",
                [flow(stock("a"), 2), flow(stock("a"), 3)],
                [flow(fixed("output", 5), 1)],
            ),
        ],
    };
    const result = advanceProject({
        project: createProject(definition),
        available: new Map([["a", 2.5]]),
        budget,
        labourLimit: 20,
    });
    close(result.budget.usedPersonDays, 1);
    close(
        result.inputs.reduce((sum, input) => sum + input.quantity, 0),
        2.5,
    );
    close(result.outputs[0].quantity, 0.5);
});
