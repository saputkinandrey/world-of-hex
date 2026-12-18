import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const core = require("@wohex/domain-data/economy");
const {
    HECTARES_PER_ACRE,
} = require("../tmp/commonjs/farmstead/src/land-units.js");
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
    buildingBlueprints,
} = require("../tmp/commonjs/farmstead/src/construction-blueprints.js");
const {
    cellInventory,
    changeResource,
} = require("../tmp/commonjs/farmstead/src/cell-inventory.js");
const {
    BUILDABLE_SPACE_ID,
    OCCUPIED_SPACE_ID,
    FIELD_SPACE_ID,
    STANDING_GRAIN_ID,
} = require("../tmp/commonjs/farmstead/src/physical-entities.js");
const {
    resourceIndex,
} = require("../tmp/commonjs/farmstead/src/resource-index.js");
const {
    getHousingStatus,
} = require("../tmp/commonjs/farmstead/src/housing.js");
const {
    getFoodStore,
} = require("../tmp/commonjs/farmstead/src/agriculture.js");
const { getGoodMassKg } = require("../tmp/commonjs/farmstead/src/catalog.js");
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const scenario = () => createSettlerScenario(398971269);
const acre = HECTARES_PER_ACRE * core.SQUARE_METERS_PER_HECTARE;
const order = (state, s, blueprintId = "field-acre") =>
    applyCommand(state, s, {
        type: "start-construction",
        blueprintId,
        tileId: s.settlementTileId,
    });
const advance = (state, s) => applyCommand(state, s, { type: "advance-week" });
test("a prototype acre occupies 4000 m2 and retains production norms per acre", () => {
    const s = scenario();
    const field = buildingBlueprints.find((entry) => entry.id === "field-acre");
    assert.equal(field.areaSquareMeters, 4000);
    assert.equal(field.result.capabilities.cultivatedAreaHectares, 0.4);
    close(s.crop.grossYieldKgPerHectare * 0.4, 352.5);
    close(s.crop.seedKgPerHectare * 0.4, 131.25);
    close(s.crop.sowingPersonDaysPerHectare * 0.4, 2.5);
    close(s.crop.harvestingPersonDaysPerHectare * 0.4, 6);
    assert.equal(s.grainPlanning.areaStepHectares, 0.4);
});
const limited = (s, workers) => ({
    ...s,
    population: s.population.map((group) => ({
        ...group,
        ageBand: {
            ...group.ageBand,
            workforceMultiplier:
                (group.ageBand.workforceMultiplier * workers) /
                core.summarizePopulation(s.population).workforce,
        },
    })),
});

test("the construction executor materializes arbitrary and combined site capabilities without a house/granary fallback", () => {
    for (const capabilities of [
        {},
        {
            housingCapacity: 3,
            foodStorage: { capacityKg: 12000, monthlyLossRate: 0.01 },
        },
    ]) {
        const definition = {
            id: "test-workplace",
            name: "Test workplace",
            areaSquareMeters: 14,
            heightMeters: 0,
            result: { kind: "workplace", capabilities },
            spaceResourceId: OCCUPIED_SPACE_ID,
            notes: [],
            project: {
                id: "test-workplace",
                name: "Test foundation",
                object: {
                    id: "foundation",
                    name: "Foundation",
                    composition: [],
                    components: [],
                },
                nodes: [
                    {
                        dependencies: [],
                        process: {
                            id: "prepare-foundation",
                            name: "Prepare foundation",
                            executionMode: "active",
                            requiredPersonDays: 1,
                            referenceSkill: 0,
                            means: [],
                            inputs: [],
                            outputs: [
                                {
                                    entity: {
                                        id: "prepared-foundation",
                                        name: "Prepared foundation",
                                        kind: "resource",
                                        locationScope: "project",
                                        unitMassKg: null,
                                    },
                                    quantity: 14,
                                },
                            ],
                        },
                    },
                ],
            },
        };
        buildingBlueprints.push(definition);
        try {
            const s = scenario();
            const initial = createFarmstead(s);
            const state = advance(order(initial, s, definition.id), s);
            assert.equal(
                state.sites.filter((site) => site.kind !== "caravan").length,
                1,
            );
            assert.equal(
                state.sites.find((site) => site.kind !== "caravan").kind,
                "workplace",
            );
            assert.deepEqual(
                state.sites.find((site) => site.kind !== "caravan")
                    .capabilities,
                capabilities,
            );
            close(state.journal[0].usedConstructionPersonDays, 1);
            close(
                cellInventory(state.inventories, s.settlementTileId)
                    .naturalResources[BUILDABLE_SPACE_ID],
                10000 - 14,
            );
            close(
                getHousingStatus(s, state).permanentResidents,
                capabilities.housingCapacity ?? 0,
            );
            close(
                getFoodStore(s, {}, state.sites).capacityKg -
                    getFoodStore(s, {}, s.sites).capacityKg,
                capabilities.foodStorage ? 12000 : 0,
            );
            assert.equal(state.territory.fields.length, 0);
        } finally {
            assert.equal(buildingBlueprints.pop(), definition);
        }
    }
});

test("one completed acre can be sown while another module is still queued, with both footprints already reserved", () => {
    const s = scenario();
    let state = order(order(createFarmstead(s), s), s);
    state = applyCommand(state, s, {
        type: "set-work-priority",
        jobId: `build:${state.construction.projects[0].id}`,
        priority: 3,
    });
    assert.throws(() => order(state, s), /площади/);
    state = advance(state, limited(s, 0.5));
    assert.equal(state.territory.fields.length, 1);
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        1,
    );
    assert.equal(state.construction.projects[1].completedAtWeek, null);
    close(state.construction.projects[1].assembly.completedPersonDays, 0);
    state = applyCommand(state, s, { type: "start-sowing" });
    assert.equal(state.fields.plots[0].phase, "sowing");
    assert.ok(state.work.jobs.some((job) => job.kind === "field"));
    close(state.fields.plots[0].sowing.requiredInput, 131.25);
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            FIELD_SPACE_ID
        ],
        2 * acre,
    );
});

test("every blueprint immediately reserves actual cell space through the same command and cancellation restores it once", () => {
    for (const blueprint of buildingBlueprints) {
        const s = scenario();
        const initial = createFarmstead(s);
        resourceIndex(initial.inventories);
        let state = order(initial, s, blueprint.id);
        close(state.elapsedDays, initial.elapsedDays);
        assert.deepEqual(
            state.inventories[s.settlementTileId].food,
            initial.inventories[s.settlementTileId].food,
        );
        assert.deepEqual(
            state.inventories[s.settlementTileId].materials,
            initial.inventories[s.settlementTileId].materials,
        );
        close(
            cellInventory(state.inventories, s.settlementTileId)
                .naturalResources[BUILDABLE_SPACE_ID],
            10000 - blueprint.areaSquareMeters,
        );
        close(
            cellInventory(state.inventories, s.settlementTileId)
                .naturalResources[blueprint.spaceResourceId],
            blueprint.areaSquareMeters,
        );
        close(
            resourceIndex(state.inventories)
                .natural.get(BUILDABLE_SPACE_ID)
                .get(s.settlementTileId),
            10000 - blueprint.areaSquareMeters,
        );
        close(state.construction.projects[0].assembly.completedPersonDays, 0);
        state = applyCommand(state, s, {
            type: "cancel-construction",
            projectId: state.construction.projects[0].id,
        });
        close(
            cellInventory(state.inventories, s.settlementTileId)
                .naturalResources[BUILDABLE_SPACE_ID],
            10000,
        );
        close(
            cellInventory(state.inventories, s.settlementTileId)
                .naturalResources[blueprint.spaceResourceId] ?? 0,
            0,
        );
        const cancelled = structuredClone(state);
        state = applyCommand(state, s, {
            type: "cancel-construction",
            projectId: state.construction.projects[0].id,
        });
        assert.deepEqual(state, cancelled);
    }
});

test("field count is constrained only by actual cell area, including cells that fit more than two acres", () => {
    const s = { ...scenario(), tileSideMeters: 150 };
    const total = s.tileSideMeters ** 2;
    const capacity = Math.floor(total / acre);
    assert.ok(capacity > 2);
    let state = createFarmstead(s);
    for (let module = 0; module < capacity; module++) {
        state = order(state, s);
        close(
            cellInventory(state.inventories, s.settlementTileId)
                .naturalResources[BUILDABLE_SPACE_ID],
            total - (module + 1) * acre,
        );
    }
    assert.throws(() => order(state, s), /площади/);
    state = applyCommand(state, s, {
        type: "cancel-construction",
        projectId: state.construction.projects[0].id,
    });
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            BUILDABLE_SPACE_ID
        ],
        total - (capacity - 1) * acre,
    );
    state = order(state, s);
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            FIELD_SPACE_ID
        ],
        capacity * acre,
    );
});

test("cancelling one partially prepared module frees only its footprint and preserves its sibling and labour history", () => {
    const s = scenario();
    let state = order(order(createFarmstead(s), s), s);
    state = applyCommand(state, s, {
        type: "set-work-priority",
        jobId: `build:${state.construction.projects[0].id}`,
        priority: 3,
    });
    state = advance(state, limited(s, 0.25));
    resourceIndex(state.inventories);
    const sibling = structuredClone(state.construction.projects[1]);
    const first = state.construction.projects[0];
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            FIELD_SPACE_ID
        ],
        acre * 2,
    );
    state = applyCommand(state, s, {
        type: "cancel-construction",
        projectId: first.id,
    });
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            BUILDABLE_SPACE_ID
        ],
        10000 - acre,
    );
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            FIELD_SPACE_ID
        ],
        acre,
    );
    close(
        resourceIndex(state.inventories)
            .natural.get(BUILDABLE_SPACE_ID)
            .get(s.settlementTileId),
        10000 - acre,
    );
    assert.deepEqual(state.construction.projects[1], sibling);
    close(
        state.work.jobs.find((job) => job.id === `build:${first.id}`)
            .usedPersonDays,
        1.25,
    );
    state = order(state, s);
    assert.throws(() => order(state, s), /площади/);
    state = advance(state, s);
    assert.equal(state.territory.fields.length, 2);
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            FIELD_SPACE_ID
        ],
        acre * 2,
    );
});

test("staggered acre modules keep separate biomass, mature without duplicating yield, and can be removed and harvested independently", () => {
    const s = scenario();
    let state = advance(order(createFarmstead(s), s), s);
    state = projectFarmsteadState({
        ...state,
        diets: state.diets.map((diet) => ({
            ...diet,
            ration: [],
            grainMode: "manual",
        })),
        inventories: changeResource(
            state.inventories,
            s.settlementTileId,
            s.crop.goodId,
            1000 / getGoodMassKg(s.crop.goodId) -
                cellInventory(state.inventories, s.settlementTileId).food[
                    s.crop.goodId
                ],
        ),
    });
    state = advance(applyCommand(state, s, { type: "start-sowing" }), s);
    const first = state.fields.plots[0].fieldId;
    state = advance(order(state, s), s);
    const beforeSowing = structuredClone(state.fields.plots[0]);
    state = applyCommand(state, s, { type: "start-sowing" });
    assert.deepEqual(state.fields.plots[0], beforeSowing);
    const snapshot = structuredClone(state);
    previewWeek(state, s);
    assert.deepEqual(state, snapshot);
    for (
        let turn = 0;
        turn < 7 && state.fields.plots.some((plot) => plot.phase !== "ready");
        turn++
    )
        state = advance(state, s);
    assert.equal(state.fields.plots.length, 2);
    const yieldPerAcre = s.crop.grossYieldKgPerHectare * HECTARES_PER_ACRE;
    for (const plot of state.fields.plots) {
        assert.equal(plot.phase, "ready");
        close(plot.standingKg + plot.lostKg, yieldPerAcre);
        close(plot.biomass.grainKg, plot.standingKg);
    }
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            STANDING_GRAIN_ID
        ],
        state.fields.plots.reduce((sum, plot) => sum + plot.biomass.grainKg, 0),
    );
    const survivor = structuredClone(state.fields.plots[1]);
    state = applyCommand(state, s, { type: "remove-field", fieldId: first });
    assert.deepEqual(state.fields.plots, [survivor]);
    assert.equal(
        state.sites.filter((site) => site.kind !== "caravan").length,
        1,
    );
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            FIELD_SPACE_ID
        ],
        acre,
    );
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            STANDING_GRAIN_ID
        ],
        survivor.biomass.grainKg,
    );
    state = applyCommand(state, s, { type: "start-harvest" });
    for (
        let turn = 0;
        turn < 4 && state.fields.plots[0].phase !== "harvested";
        turn++
    )
        state = advance(state, s);
    assert.equal(state.fields.plots[0].phase, "harvested");
    close(
        state.fields.plots[0].harvestedKg + state.fields.plots[0].lostKg,
        yieldPerAcre,
    );
    close(
        cellInventory(state.inventories, s.settlementTileId).naturalResources[
            STANDING_GRAIN_ID
        ],
        0,
    );
});
