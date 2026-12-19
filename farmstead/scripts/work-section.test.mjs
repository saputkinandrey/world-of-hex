import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
const require = createRequire(import.meta.url);
const base = "../tmp/commonjs/farmstead/src/";
const core = require("@wohex/domain-data/economy");
const { createSettlerScenario } = require(base + "scenarios/settlers.js");
const {
    createFarmstead,
    applyCommand,
    previewWeek,
    projectFarmsteadState,
} = require(base + "simulation.js");
const { cellInventory, setCellInventory } = require(base + "cell-inventory.js");
const { NATURAL_TIMBER_ID } = require(base + "forest-resources.js");
const { TIMBER_ID } = require(base + "materials.js");
const { workViewModel } = require(base + "work-view-model.js");
const { runWorkQueue } = require(base + "work-queue.js");
const { workPriorities } = require(base + "work-jobs.js");
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const model = (state, forecast) =>
    workViewModel({
        current: state.work,
        predicted: forecast.work,
        allocations: forecast.workAllocations,
        reservations: state.reservations,
    });
const order = (state, s, blueprintId = "wooden-house") =>
    applyCommand(state, s, {
        type: "start-construction",
        tileId: s.settlementTileId,
        blueprintId,
    });
const bundle = buildSync({
    stdin: {
        loader: "tsx",
        resolveDir: fileURLToPath(new URL("../", import.meta.url)),
        contents:
            'export {WorkJobCard} from "./components/work-job-card"; export {createElement} from "react"; export {renderToStaticMarkup} from "react-dom/server";',
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    jsx: "automatic",
    external: ["react", "react-dom/server", "@wohex/domain-data/*"],
});
const m = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
    require,
    m,
    m.exports,
);
const { WorkJobCard, createElement, renderToStaticMarkup } = m.exports;
const card = (row, history = false) =>
    renderToStaticMarkup(
        createElement(WorkJobCard, { row, history, onCommand: () => {} }),
    );

test("equal-priority construction shares scarce cell materials in the same round-robin as labour", () => {
    let s = createSettlerScenario(5);
    const workers = core.summarizePopulation(s.population).workforce;
    s = {
        ...s,
        population: s.population.map((group) => ({
            ...group,
            ageBand: {
                ...group.ageBand,
                workforceMultiplier:
                    (group.ageBand.workforceMultiplier * 0.4) / workers,
            },
        })),
    };
    let state = createFarmstead(s),
        inventories = state.inventories;
    for (const tile of s.tiles) {
        const cell = cellInventory(inventories, tile.id);
        if (cell.naturalResources[NATURAL_TIMBER_ID])
            inventories = setCellInventory(inventories, tile.id, {
                ...cell,
                naturalResources: {
                    ...cell.naturalResources,
                    [NATURAL_TIMBER_ID]: 0,
                },
            });
    }
    const camp = cellInventory(inventories, s.settlementTileId);
    inventories = setCellInventory(inventories, s.settlementTileId, {
        ...camp,
        materials: { ...camp.materials, [TIMBER_ID]: 200 },
    });
    state = projectFarmsteadState({ ...state, inventories });
    state = order(order(state, s), s);
    const before = structuredClone(state),
        forecast = previewWeek(state, s);
    assert.deepEqual(state, before);
    assert.deepEqual(
        forecast.workAllocations.slice(0, 2).map((entry) => entry.task.id),
        ["build:construction-1", "build:construction-2"],
    );
    const after = applyCommand(state, s, { type: "advance-week" });
    assert.deepEqual(after.journal[0], forecast);
    assert.ok(
        after.construction.projects.every(
            (project) => project.assembly.completedPersonDays > 0,
        ),
    );
    assert.ok(forecast.labourBudget.usedPersonDays <= 2 + 1e-8);
    close(
        after.construction.projects.reduce(
            (sum, project) => sum + (project.consumedResources[TIMBER_ID] ?? 0),
            0,
        ),
        200 -
            cellInventory(after.inventories, s.settlementTileId).materials[
                TIMBER_ID
            ],
    );
});

test("an unsuccessful attempt neither rotates supply ownership nor advances the persistent cursor", () => {
    const task = {
        id: "blocked-portion",
        entityId: "a",
        kind: "production",
        name: "a",
        priority: 2,
        status: "ready",
        parentId: null,
        dependencies: [],
        dependencyMode: "all",
        blockedReason: null,
        requestedOutput: null,
        producedOutput: 0,
        usedPersonDays: 0,
    };
    let attempts = 0;
    const cursors = [];
    const initialOrder = [task.id, "another-portion"];
    const result = runWorkQueue({
        order: initialOrder,
        budget: { availablePersonDays: 0.1, usedPersonDays: 0 },
        tasks: (cursor) => {
            cursors.push([...cursor]);
            return [task, { ...task, id: "another-portion" }];
        },
        execute: ({ budget }) => {
            attempts++;
            return budget;
        },
    });
    assert.equal(attempts, 2);
    assert.deepEqual(result.order, initialOrder);
    for (const cursor of cursors) assert.deepEqual(cursor, initialOrder);
    close(result.budget.usedPersonDays, 0);
});

test("water replenishment appearing during the next turn is visible and reconciles the whole labour plan", () => {
    const s = createSettlerScenario(5);
    let state = applyCommand(createFarmstead(s), s, {
        type: "set-stock-reservation",
        request: {
            tileId: s.settlementTileId,
            goodId: "resource-water",
            quantity: 1200,
        },
    });
    state = applyCommand(state, s, { type: "advance-week" });
    const forecast = previewWeek(state, s),
        view = model(state, forecast);
    const upcoming = view.queue.filter(
        (row) => !row.current && row.personDays > 0,
    );
    assert.ok(upcoming.some((row) => row.job.kind === "production"));
    assert.ok(upcoming.some((row) => row.job.kind === "hauling"));
    close(
        view.queue.reduce((sum, row) => sum + row.personDays, 0) +
            forecast.usedTravelPersonDays,
        forecast.labourBudget.usedPersonDays,
    );
    assert.equal(
        new Set(view.queue.map((row) => row.job.id)).size,
        view.queue.length,
    );
    assert.ok(view.history.every((row) => row.current));
    assert.match(card(upcoming[0]), /Появится в течение хода/);
    assert.doesNotMatch(card(upcoming[0]), /<select/);
});

test("paused jobs keep their real status in the model and the card", () => {
    const s = createSettlerScenario(5);
    let state = applyCommand(createFarmstead(s), s, {
        type: "select-logging-site",
        tileId: s.tiles.find((tile) => tile.terrain === "forest").id,
    });
    state = applyCommand(state, s, {
        type: "set-logging-active",
        active: false,
    });
    const forecast = previewWeek(state, s),
        row = model(state, forecast).queue[0];
    assert.equal(row.current.status, "paused");
    close(row.personDays, 0);
    assert.match(card(row), /Приостановлено/);
    assert.doesNotMatch(card(row), /Готово к работе/);
});

test("display order follows actual high-priority execution instead of job creation order", () => {
    const s = createSettlerScenario(5);
    let state = order(
        order(createFarmstead(s), s, "field-acre"),
        s,
        "field-acre",
    );
    state = applyCommand(state, s, {
        type: "set-work-priority",
        jobId: "build:construction-1",
        priority: workPriorities.low,
    });
    state = applyCommand(state, s, {
        type: "set-work-priority",
        jobId: "build:construction-2",
        priority: workPriorities.high,
    });
    const forecast = previewWeek(state, s),
        rows = model(state, forecast).queue;
    assert.equal(rows[0].job.id, "build:construction-2");
    assert.deepEqual(
        rows.map((row) => row.job.id),
        forecast.workAllocations.map((entry) => entry.task.id),
    );
    close(
        rows.reduce((sum, row) => sum + row.personDays, 0),
        forecast.labourBudget.usedPersonDays,
    );
});

test("supply cards resolve their actual consumer and dependencies without duplicating priority values", () => {
    const s = createSettlerScenario(5),
        state = order(createFarmstead(s), s);
    const view = model(state, previewWeek(state, s));
    const build = view.queue.find((row) => row.job.kind === "construction");
    const haul = view.queue.find((row) => row.job.kind === "hauling");
    const producer = view.queue.find((row) => row.job.kind === "production");
    assert.equal(haul.owner.id, build.job.id);
    assert.equal(producer.owner.id, build.job.id);
    assert.ok(
        haul.dependencies.some(
            (dependency) => dependency.jobId === producer.job.id,
        ),
    );
    assert.match(card(haul), /Приоритет наследуется/);
    assert.ok(card(haul).includes(build.job.name));
    assert.ok(card(haul).includes(producer.job.name));
    assert.doesNotMatch(card(haul), /<select/);
    const controls = card(build);
    for (const value of Object.values(workPriorities))
        assert.ok(controls.includes(`value="${value}"`));
});

// Material scarcity must be tested with actual recipes and inventory mutations,
// rather than asserting how a preflight callback was implemented.
function scarceCamp(s, materials) {
    let state = createFarmstead(s);
    let inventories = state.inventories;
    for (const tile of s.tiles) {
        const cell = cellInventory(inventories, tile.id);
        inventories = setCellInventory(inventories, tile.id, {
            ...cell,
            naturalResources: {
                ...cell.naturalResources,
                [NATURAL_TIMBER_ID]: 0,
            },
        });
    }
    const cell = cellInventory(inventories, s.settlementTileId);
    inventories = setCellInventory(inventories, s.settlementTileId, {
        ...cell,
        materials,
    });
    return projectFarmsteadState({ ...state, inventories });
}
function neighbour(s) {
    const camp = s.tiles.find((tile) => tile.id === s.settlementTileId);
    return s.tiles.find(
        (tile) =>
            tile.terrain !== "river" &&
            Math.abs(tile.x - camp.x) + Math.abs(tile.y - camp.y) === 1,
    ).id;
}
function haulFromCamp(state, s, goodId, quantity) {
    return applyCommand(state, s, {
        type: "order-haul",
        request: {
            fromTileId: s.settlementTileId,
            toTileId: neighbour(s),
            goodId,
            quantity,
        },
    });
}
test("a construction below its minimum material portion cannot block a same-priority executable transfer", () => {
    const s = createSettlerScenario(5);
    let state = haulFromCamp(
        order(scarceCamp(s, { [TIMBER_ID]: 16 }), s),
        s,
        TIMBER_ID,
        5,
    );
    const before = structuredClone(state);
    const forecast = previewWeek(state, s);
    assert.deepEqual(state, before);
    assert.ok(forecast.hauledKg >= 5);
    close(forecast.usedConstructionPersonDays, 0);
    state = applyCommand(state, s, { type: "advance-week" });
    assert.deepEqual(state.journal[0], forecast);
    const manual = state.hauling.orders.find((entry) => !entry.demandId);
    close(manual.work.totalOutput, 5);
    close(manual.work.completedPersonDays, manual.work.requiredPersonDays);
    close(
        cellInventory(state.inventories, s.settlementTileId).materials[
            TIMBER_ID
        ] +
            (cellInventory(state.inventories, neighbour(s)).materials[
                TIMBER_ID
            ] ?? 0),
        16,
    );
    close(state.construction.projects[0].consumedResources[TIMBER_ID] ?? 0, 0);
    // No manual restart is necessary once a complete portion becomes available.
    const { changeResource } = require(base + "cell-inventory.js");
    state = projectFarmsteadState({
        ...state,
        inventories: changeResource(
            state.inventories,
            s.settlementTileId,
            TIMBER_ID,
            21,
        ),
    });
    const resumed = previewWeek(state, s);
    assert.ok(resumed.usedConstructionPersonDays > 0);
    close(resumed.consumedTimberKg, 21);
});
test("minimum-portion eligibility checks every input before a multi-input project claims any material", () => {
    const { buildingBlueprints } = require(base + "construction-blueprints.js");
    const { PLANK_ID } = require(base + "materials.js");
    const { physicalEntity, OCCUPIED_SPACE_ID } = require(
        base + "physical-entities.js",
    );
    const definition = {
        id: "test-multi-input",
        name: "Multi-input workshop",
        areaSquareMeters: 1,
        heightMeters: 0,
        result: { kind: "workplace", capabilities: {} },
        spaceResourceId: OCCUPIED_SPACE_ID,
        notes: [],
        project: {
            id: "test-multi-input",
            name: "Multi-input workshop",
            object: {
                id: "test-workshop",
                name: "Workshop",
                composition: [],
                components: [],
            },
            nodes: [
                {
                    dependencies: [],
                    process: {
                        id: "assembly",
                        name: "Assembly",
                        executionMode: "active",
                        referenceSkill: 0,
                        means: [],
                        requiredPersonDays: 1,
                        minimumProgressPersonDays: 0.25,
                        inputs: [
                            { entity: physicalEntity(TIMBER_ID), quantity: 20 },
                            { entity: physicalEntity(PLANK_ID), quantity: 20 },
                        ],
                        outputs: [
                            {
                                entity: {
                                    id: "test-shell",
                                    name: "Shell",
                                    kind: "resource",
                                    locationScope: "project",
                                    unitMassKg: 1,
                                },
                                quantity: 40,
                            },
                        ],
                    },
                },
            ],
        },
    };
    buildingBlueprints.push(definition);
    try {
        const s = createSettlerScenario(5);
        const state = haulFromCamp(
            order(scarceCamp(s, { [TIMBER_ID]: 16 }), s, definition.id),
            s,
            TIMBER_ID,
            5,
        );
        const forecast = previewWeek(state, s);
        assert.ok(forecast.hauledKg >= 5);
        close(forecast.usedConstructionPersonDays, 0);
        const after = applyCommand(state, s, { type: "advance-week" });
        close(
            after.construction.projects[0].consumedResources[TIMBER_ID] ?? 0,
            0,
        );
        const manual = after.hauling.orders.find((entry) => !entry.demandId);
        close(manual.work.completedPersonDays, manual.work.requiredPersonDays);
        close(
            cellInventory(after.inventories, s.settlementTileId).materials[
                TIMBER_ID
            ] +
                (cellInventory(after.inventories, neighbour(s)).materials[
                    TIMBER_ID
                ] ?? 0),
            16,
        );
    } finally {
        buildingBlueprints.splice(buildingBlueprints.indexOf(definition), 1);
    }
});
test("seeds below a sowing chunk remain usable by a feasible same-priority transfer", () => {
    const s = createSettlerScenario(5);
    let state = applyCommand(order(createFarmstead(s), s, "field-acre"), s, {
        type: "advance-week",
    });
    const { getGoodMassKg } = require(base + "catalog.js");
    const grain = s.crop.goodId;
    let inventories = state.inventories;
    for (const tile of s.tiles) {
        const cell = cellInventory(inventories, tile.id);
        inventories = setCellInventory(inventories, tile.id, {
            ...cell,
            food:
                tile.id === s.settlementTileId
                    ? { [grain]: 10 / getGoodMassKg(grain) }
                    : {},
        });
    }
    state = projectFarmsteadState({
        ...state,
        inventories,
        diets: state.diets.map((diet) => ({
            ...diet,
            grainMode: "manual",
            ration: [],
        })),
    });
    state = applyCommand(state, s, { type: "start-sowing" });
    state = haulFromCamp(state, s, grain, 0.625 / getGoodMassKg(grain));
    const forecast = previewWeek(state, s);
    close(forecast.seedConsumedKg, 0);
    assert.ok(forecast.hauledKg >= 0.625);
    const after = applyCommand(state, s, { type: "advance-week" });
    assert.deepEqual(after.journal[0], forecast);
    const manual = after.hauling.orders.find((entry) => !entry.demandId);
    close(manual.work.completedPersonDays, manual.work.requiredPersonDays);
    close(manual.work.totalOutput * getGoodMassKg(grain), 0.625);
    close(after.fields.plots[0].sowing.completedPersonDays, 0);
});
