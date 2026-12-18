import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const {
    createSettlerScenario,
} = require("../tmp/commonjs/farmstead/src/scenarios/settlers.js");
const {
    createFarmstead,
    applyCommand,
    projectFarmsteadState,
    previewWeek,
} = require("../tmp/commonjs/farmstead/src/simulation.js");
const {
    estimateConstruction,
    claimConstructionSpace,
} = require("../tmp/commonjs/farmstead/src/construction.js");
const {
    buildingBlueprints,
} = require("../tmp/commonjs/farmstead/src/construction-blueprints.js");
const {
    getHousingStatus,
} = require("../tmp/commonjs/farmstead/src/housing.js");
const {
    getFieldPlan,
    fieldStartBlocker,
} = require("../tmp/commonjs/farmstead/src/agriculture.js");
const {
    cellInventory,
    setCellInventory,
    changeResource,
    resourceMassKg,
} = require("../tmp/commonjs/farmstead/src/cell-inventory.js");
const {
    TIMBER_ID,
    EARTH_ID,
    PLANK_ID,
    OFFCUTS_ID,
    EARTH_KG_PER_CUBIC_METER,
} = require("../tmp/commonjs/farmstead/src/materials.js");
const UNTRACKED_SOIL_ID = "excavatableSoilCubicMeters";
const {
    resourceIndex,
} = require("../tmp/commonjs/farmstead/src/resource-index.js");
const { projectWork } = require("@wohex/domain-data/economy");
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const scenario = () => createSettlerScenario(398971269);
const blueprint = buildingBlueprints.find(
    (entry) => entry.id === "semi-dugout",
);
const order = (state, s) =>
    applyCommand(state, s, {
        type: "start-construction",
        tileId: s.settlementTileId,
        blueprintId: "semi-dugout",
    });
function stocked(s) {
    const state = createFarmstead(s);
    return projectFarmsteadState({
        ...state,
        inventories: changeResource(
            state.inventories,
            s.settlementTileId,
            TIMBER_ID,
            estimateConstruction("semi-dugout").woodKg,
        ),
    });
}

test("dugout excavation introduces earth through an open process; other construction material mass stays balanced", () => {
    const s = scenario();
    let state = order(stocked(s), s);
    const before = cellInventory(state.inventories, s.settlementTileId);
    const snapshot = structuredClone(state);
    const report = previewWeek(state, s);
    assert.deepEqual(state, snapshot);
    state = applyCommand(state, s, { type: "advance-week" });
    assert.deepEqual(state.journal[0], report);
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        1,
    );
    const site = state.sites.find((site) => site.kind !== "caravan");
    assert.equal(site.capabilities.housingCapacity, 12);
    assert.equal(site.object.components.length, 6);
    assert.ok(
        site.object.components.some(
            (part) => part.definition.id === "dugout-roof-cover",
        ),
    );
    assert.ok(
        site.object.components.some(
            (part) => part.definition.id === "dugout-hearth",
        ),
    );
    const after = cellInventory(state.inventories, s.settlementTileId);
    const dugVolume = blueprint.project.nodes
        .find((node) => node.process.id === "excavate-soil")
        .process.outputs.find((flow) => flow.entity.id === EARTH_ID).quantity;
    assert.equal(before.naturalResources[UNTRACKED_SOIL_ID], undefined);
    assert.equal(after.naturalResources[UNTRACKED_SOIL_ID], undefined);
    close(dugVolume, 6 * 4 * 0.9);
    close(after.materials[OFFCUTS_ID], 10);
    close(after.materials[PLANK_ID] ?? 0, 0);
    close(after.materials[TIMBER_ID] ?? 0, 0);
    assert.ok(after.materials[EARTH_ID] > 0);
    close(
        site.object.massKg +
            after.materials[EARTH_ID] * EARTH_KG_PER_CUBIC_METER +
            after.materials[OFFCUTS_ID],
        dugVolume * EARTH_KG_PER_CUBIC_METER + before.materials[TIMBER_ID],
    );
    close(
        projectWork(state.construction.projects[0].graph).completedPersonDays,
        estimateConstruction("semi-dugout").assemblyPersonDays,
    );
    const winter = {
        ...state,
        elapsedDays:
            s.sites.find((site) => site.capabilities.housingSeason).capabilities
                .housingSeason.lastWeek * 5,
    };
    assert.equal(getHousingStatus(s, winter).permanentResidents, 12);
    assert.equal(getHousingStatus(s, winter).unshelteredResidents, 17);
});

test("excavation needs labour but no finite underground soil stock", () => {
    const s = scenario();
    let state = stocked(s);
    state = projectFarmsteadState({
        ...state,
        inventories: setCellInventory(state.inventories, s.settlementTileId, {
            ...cellInventory(state.inventories, s.settlementTileId),
            naturalResources: {
                ...cellInventory(state.inventories, s.settlementTileId)
                    .naturalResources,
            },
        }),
    });
    state = order(state, s);
    state = applyCommand(state, s, { type: "advance-week" });
    const pit = state.construction.projects[0].graph.processes.find(
        (process) => process.definition.id === "excavate-soil",
    );
    close(pit.work.completedPersonDays, pit.work.requiredPersonDays);
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        1,
    );
    assert.ok(
        cellInventory(state.inventories, s.settlementTileId).materials[
            EARTH_ID
        ] > 0,
    );
    assert.equal(
        resourceIndex(state.inventories).natural.has(UNTRACKED_SOIL_ID),
        false,
    );
});

test("no terrain, including hills, stores finite underground soil", () => {
    const s = scenario();
    const state = createFarmstead(s);
    assert.ok(s.tiles.some((tile) => tile.terrain === "hills"));
    for (const tile of s.tiles)
        assert.equal(
            cellInventory(state.inventories, tile.id).naturalResources[
                UNTRACKED_SOIL_ID
            ],
            undefined,
        );
});

test("earth disposal is an open local process, updates the resource index and preserves other materials", () => {
    const s = scenario();
    let state = stocked(s);
    const destination = s.tiles.find(
        (tile) => tile.id !== s.settlementTileId && tile.terrain === "meadow",
    ).id;
    state = projectFarmsteadState({
        ...state,
        inventories: changeResource(
            changeResource(state.inventories, s.settlementTileId, EARTH_ID, 5),
            destination,
            EARTH_ID,
            2,
        ),
    });
    resourceIndex(state.inventories);
    const before = structuredClone(state);
    const next = applyCommand(state, s, {
        type: "dispose-earth",
        tileId: s.settlementTileId,
    });
    close(
        cellInventory(next.inventories, s.settlementTileId).materials[
            EARTH_ID
        ] ?? 0,
        0,
    );
    close(cellInventory(next.inventories, destination).materials[EARTH_ID], 2);
    assert.deepEqual(
        cellInventory(next.inventories, s.settlementTileId).naturalResources,
        cellInventory(state.inventories, s.settlementTileId).naturalResources,
    );
    close(
        cellInventory(next.inventories, s.settlementTileId).materials[
            TIMBER_ID
        ],
        cellInventory(state.inventories, s.settlementTileId).materials[
            TIMBER_ID
        ],
    );
    assert.equal(
        resourceIndex(next.inventories)
            .stored.get(EARTH_ID)
            ?.has(s.settlementTileId) ?? false,
        false,
    );
    assert.deepEqual(state, before);
    assert.equal(next.elapsedDays, state.elapsedDays);
    assert.deepEqual(next.journal, state.journal);
    assert.throws(
        () =>
            applyCommand(next, s, {
                type: "dispose-earth",
                tileId: s.settlementTileId,
            }),
        /нет выкопанного грунта/,
    );
    assert.throws(
        () =>
            applyCommand(next, s, { type: "dispose-earth", tileId: "missing" }),
        /Неизвестная клетка/,
    );
});

test("cancelling a partly excavated dugout preserves dug soil, process progress and spent labour", () => {
    const s = scenario();
    let state = order(stocked(s), s);
    const workers = require("@wohex/domain-data/economy").summarizePopulation(
        s.population,
    ).workforce;
    const tiny = {
        ...s,
        population: s.population.map((group) => ({
            ...group,
            ageBand: {
                ...group.ageBand,
                workforceMultiplier:
                    (group.ageBand.workforceMultiplier * 0.05) / workers,
            },
        })),
    };
    state = applyCommand(state, tiny, { type: "advance-week" });
    assert.ok(state.inventories[s.settlementTileId].materials[EARTH_ID] > 0);
    assert.equal(
        state.inventories[s.settlementTileId].naturalResources[
            UNTRACKED_SOIL_ID
        ],
        undefined,
    );
    const before = structuredClone(state);
    state = applyCommand(state, s, {
        type: "cancel-construction",
        projectId: state.construction.projects[0].id,
    });
    assert.deepEqual(
        state.inventories,
        claimConstructionSpace(
            before.inventories,
            s.settlementTileId,
            "semi-dugout",
            true,
        ),
    );
    assert.deepEqual(
        state.construction.projects[0].graph,
        before.construction.projects[0].graph,
    );
    close(previewWeek(state, s).usedConstructionPersonDays, 0);
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        0,
    );
});

test("housing beds work across family boundaries, add together and never shelter more people than live in the settlement", () => {
    const s = scenario();
    const base = createFarmstead(s);
    const one = {
        ...base,
        elapsedDays: 13 * 5,
        sites: [
            {
                id: "a",
                kind: "house",
                name: "a",
                tileId: s.settlementTileId,
                capabilities: { housingCapacity: 7 },
            },
        ],
    };
    assert.equal(getHousingStatus(s, one).permanentResidents, 7);
    assert.equal(
        getHousingStatus(s, {
            ...one,
            sites: [
                ...one.sites,
                {
                    ...one.sites.find((site) => site.kind !== "caravan"),
                    id: "b",
                    capabilities: { housingCapacity: 30 },
                },
            ],
        }).permanentResidents,
        29,
    );
    assert.throws(
        () =>
            getHousingStatus(s, {
                ...one,
                sites: [
                    {
                        ...one.sites.find((site) => site.kind !== "caravan"),
                        capabilities: { housingCapacity: -1 },
                    },
                ],
            }),
        /capacity/,
    );
});

test("three dugouts and the target fields can be prepared, sown and harvested before the first winter using ordinary shared labour", () => {
    const s = scenario();
    const camp = s.tiles.find((tile) => tile.id === s.settlementTileId);
    let state = createFarmstead(s);
    const count = Math.ceil(
        getFieldPlan(s).requiredAreaHectares /
            buildingBlueprints.find(
                (blueprint) => blueprint.id === "field-acre",
            ).result.capabilities.cultivatedAreaHectares,
    );
    const candidates = s.tiles
        .filter(
            (tile) =>
                tile.terrain === "meadow" &&
                tile.id !== camp.id &&
                tile.x < camp.x + 3,
        )
        .sort(
            (a, b) =>
                (a.x - camp.x) ** 2 +
                (a.y - camp.y) ** 2 -
                ((b.x - camp.x) ** 2 + (b.y - camp.y) ** 2),
        );
    for (const tile of candidates.slice(0, count))
        state = applyCommand(state, s, {
            type: "start-construction",
            blueprintId: "field-acre",
            tileId: tile.id,
        });
    for (const job of state.work.jobs.filter(
        (job) => job.kind === "construction",
    ))
        state = applyCommand(state, s, {
            type: "set-work-priority",
            jobId: job.id,
            priority: 3,
        });
    for (let i = 0; i < 3; i++) state = order(state, s);
    state = applyCommand(state, s, { type: "advance-week" });
    assert.equal(state.territory.fields.length, count);
    assert.ok(
        state.territory.fields.reduce(
            (area, field) => area + field.areaHectares,
            0,
        ) >=
            getFieldPlan(s).requiredAreaHectares - 1e-8,
    );
    state = applyCommand(state, s, { type: "start-sowing" });
    for (const job of state.work.jobs.filter((job) => job.kind === "field"))
        state = applyCommand(state, s, {
            type: "set-work-priority",
            jobId: job.id,
            priority: 3,
        });
    state = applyCommand(state, s, { type: "advance-week" });
    assert.ok(state.fields.plots.every((plot) => plot.sownAtWeek !== null));
    for (
        let turns = 0;
        fieldStartBlocker(state, s, "harvesting") && turns < 7;
        turns++
    )
        state = applyCommand(state, s, { type: "advance-week" });
    state = applyCommand(state, s, { type: "start-harvest" });
    while (
        state.elapsedDays / 5 + 1 <=
        s.sites.find((site) => site.capabilities.housingSeason).capabilities
            .housingSeason.lastWeek
    )
        state = applyCommand(state, s, { type: "advance-week" });
    assert.equal(state.sites.filter((site) => site.kind === "house").length, 3);
    assert.equal(getHousingStatus(s, state).unshelteredResidents, 0);
    assert.ok(state.fields.plots.every((plot) => plot.phase === "harvested"));
    assert.equal(
        state.construction.projects.every(
            (project) =>
                project.completedAtWeek <=
                s.sites.find((site) => site.capabilities.housingSeason)
                    .capabilities.housingSeason.lastWeek,
        ),
        true,
    );
});

test("two simultaneous dugouts share labour and materials without an artificial underground soil limit", () => {
    const s = scenario();
    let state = stocked(s);
    let inventories = changeResource(
        state.inventories,
        s.settlementTileId,
        TIMBER_ID,
        estimateConstruction("semi-dugout").woodKg,
    );
    state = order(
        order(projectFarmsteadState({ ...state, inventories }), s),
        s,
    );
    state = applyCommand(state, s, { type: "advance-week" });
    for (
        let week = 0;
        week < 5 &&
        state.sites.filter((site) => site.kind !== "caravan").length < 2;
        week++
    )
        state = applyCommand(state, s, { type: "advance-week" });
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        2,
    );
    assert.equal(
        state.inventories[s.settlementTileId].naturalResources[
            UNTRACKED_SOIL_ID
        ],
        undefined,
    );
    assert.ok(
        state.journal.every(
            (report) =>
                report.labourBudget.usedPersonDays <=
                report.labourBudget.availablePersonDays + 1e-6,
        ),
    );
});

test("construction automatically delivers missing excavated soil as a Good without transporting a stationary Resource", () => {
    const {
        advanceConstruction,
    } = require("../tmp/commonjs/farmstead/src/construction.js");
    const s = scenario();
    let state = order(stocked(s), s);
    const pit = state.construction.projects[0].graph.processes[0];
    const prepared = advanceConstruction({
        construction: state.construction,
        inventories: state.inventories,
        budget: {
            availablePersonDays: pit.work.requiredPersonDays,
            usedPersonDays: 0,
        },
        labourLimit: pit.work.requiredPersonDays,
        week: 4,
    });
    state = projectFarmsteadState({
        ...state,
        construction: prepared.construction,
        inventories: prepared.inventories,
    });
    const camp = s.tiles.find((tile) => tile.id === s.settlementTileId);
    const source = `${camp.x + 1}:${camp.y}`;
    const earth = cellInventory(state.inventories, camp.id).materials[EARTH_ID];
    let inventories = changeResource(
        state.inventories,
        camp.id,
        EARTH_ID,
        -earth,
    );
    inventories = changeResource(inventories, source, EARTH_ID, earth);
    state = projectFarmsteadState({ ...state, inventories });
    const sourceNatural = structuredClone(
        cellInventory(state.inventories, source).naturalResources,
    );
    const {
        planSettlementJobs,
    } = require("../tmp/commonjs/farmstead/src/work-planning.js");
    const plan = planSettlementJobs({
        ...state,
        scenario: s,
        fieldLabour: new Map(),
    });
    state = projectFarmsteadState({
        ...state,
        work: plan.work,
        hauling: plan.hauling,
    });
    assert.ok(
        state.hauling.orders.some(
            (order) =>
                order.goodId === EARTH_ID &&
                order.fromTileId === source &&
                !order.cancelled,
        ),
    );
    state = applyCommand(state, s, { type: "advance-week" });
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        1,
    );
    assert.ok(state.journal[0].hauledKg > 0);
    assert.deepEqual(
        cellInventory(state.inventories, source).naturalResources,
        sourceNatural,
    );
    assert.ok(cellInventory(state.inventories, source).materials[EARTH_ID] > 0);
});
