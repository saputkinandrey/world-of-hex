import { HECTARES_PER_ACRE } from "./land-units";
import {
    advanceFieldBiology,
    summarizeFieldPlot,
    createProcess,
    DAYS_PER_WEEK,
    MONTHS_PER_YEAR,
    WEEKS_PER_MONTH,
    WORK_TOLERANCE,
    type FieldCampaign,
    type LabourBudget,
    type ProcessDefinition,
    type FieldBiomass,
} from "@wohex/domain-data/economy";
import {
    physicalEntity,
    SOWN_SEED_ID,
    STANDING_GRAIN_ID,
    STANDING_STRAW_ID,
    SOIL_RED_ID,
    SOIL_GREEN_ID,
    SOIL_BLUE_ID,
} from "./physical-entities";
import {
    cellInventory,
    setCellInventory,
    type CellInventories,
} from "./cell-inventory";
import { advanceCellProcess, transformCell } from "./process-runtime";
import { discardPendingOutputs } from "./process-output-lifecycle";
import type { FarmsteadScenario } from "./scenario-types";
import { currentWeekOfYear } from "./agriculture";
import { fieldAreaAcres } from "./scenarios/levktry-agriculture";
// Ostriv-inspired channels, not a chemical soil model. No irrigation or residue cycle.
export const barleyFertilityProfile = {
    nutrients: [
        { id: SOIL_RED_ID, required: 50 },
        { id: SOIL_GREEN_ID, required: 50 },
        { id: SOIL_BLUE_ID, required: 0 },
    ],
    strawKgPerGrainKg: 1,
    fallowRecoveryPerSeason: 100,
} as const;
const noLabour: LabourBudget = { availablePersonDays: 0, usedPersonDays: 0 };
export interface BarleyGrowthInput {
    soilShare?: number;
    grainKg: number;
    seedKg: number;
    yieldMultiplier: number;
    weeks: number;
}
export function barleyGrowthProcess(
    input: BarleyGrowthInput,
): ProcessDefinition {
    if (
        !Number.isFinite(input.soilShare ?? 1) ||
        (input.soilShare ?? 1) <= 0 ||
        !Number.isFinite(input.yieldMultiplier) ||
        input.yieldMultiplier < 0 ||
        input.yieldMultiplier > 1 ||
        !Number.isFinite(input.weeks) ||
        input.weeks <= 0
    )
        throw new Error(
            "Invalid crop fertility multiplier or growth duration.",
        );
    const flow = (id: string, quantity: number) => ({
        entity: physicalEntity(id),
        quantity,
    });
    const grain = input.grainKg * input.yieldMultiplier;
    return {
        id: "grow-barley",
        name: "Рост ячменя",
        executionMode: "passive",
        durationDays: DAYS_PER_WEEK,
        requiredPersonDays: 0,
        referenceSkill: 0,
        means: [],
        massBalance: {
            mode: "open",
            reason: "Water, atmospheric gases, roots and vapour are outside the scoped crop model.",
        },
        inputs: [
            flow(SOWN_SEED_ID, input.seedKg),
            ...barleyFertilityProfile.nutrients
                .filter((nutrient) => nutrient.required > 0)
                .map((nutrient) =>
                    flow(
                        nutrient.id,
                        (nutrient.required *
                            input.yieldMultiplier *
                            (input.soilShare ?? 1)) /
                            input.weeks,
                    ),
                ),
        ],
        outputs: [
            flow(STANDING_GRAIN_ID, grain),
            flow(
                STANDING_STRAW_ID,
                grain * barleyFertilityProfile.strawKgPerGrainKg,
            ),
        ],
    };
}
export interface LocalBiologyInput {
    campaign: FieldCampaign;
    scenario: FarmsteadScenario;
    inventories: CellInventories;
    elapsedDays: number;
}
export function advanceLocalBiology(input: LocalBiologyInput) {
    let inventories = input.inventories;
    const week = input.elapsedDays / DAYS_PER_WEEK + 1;
    const weekOfYear = currentWeekOfYear(input.elapsedDays);
    const inSeason =
        weekOfYear >= input.scenario.cropSeason.firstWeek &&
        weekOfYear <= input.scenario.cropSeason.lastWeek;
    const weeksPerYear = MONTHS_PER_YEAR * WEEKS_PER_MONTH;
    const plots = input.campaign.plots.map((plot) => ({
        ...plot,
        cohorts: plot.cohorts.map((cohort) => ({
            ...cohort,
            biomass: { ...cohort.biomass },
        })),
    }));
    for (const parent of plots) {
        const field = input.scenario.fields.find(
            (field) => field.id === parent.fieldId,
        );
        if (!field)
            throw new Error("Missing field location: " + parent.fieldId);
        for (const plot of parent.cohorts) {
            const cell = cellInventory(inventories, field.tileId);
            const soilShare =
                plot.areaHectares / (fieldAreaAcres * HECTARES_PER_ACRE);
            if (
                plot.phase === "growing" &&
                inSeason &&
                week > plot.sownAtWeek! &&
                week - plot.sownAtWeek! <=
                    input.scenario.crop.phases.growingWeeks
            ) {
                if (plot.yieldMultiplier === null)
                    plot.yieldMultiplier = Math.min(
                        1,
                        ...barleyFertilityProfile.nutrients
                            .filter((nutrient) => nutrient.required > 0)
                            .map(
                                (nutrient) =>
                                    (cell.naturalResources[nutrient.id] ?? 0) /
                                    (nutrient.required * soilShare),
                            ),
                    );
                const weeks = input.scenario.crop.phases.growingWeeks;
                const result = advanceCellProcess({
                    outputOwnerId: parent.fieldId,
                    inventories,
                    tileId: field.tileId,
                    process: createProcess(
                        barleyGrowthProcess({
                            soilShare,
                            grainKg:
                                (plot.areaHectares *
                                    input.scenario.crop
                                        .grossYieldKgPerHectare) /
                                weeks,
                            seedKg: plot.sowing.requiredInput / weeks,
                            yieldMultiplier: plot.yieldMultiplier,
                            weeks,
                        }),
                    ),
                    budget: noLabour,
                    labourLimit: 0,
                    elapsedDays: DAYS_PER_WEEK,
                });
                inventories = result.inventories;
                plot.biomass = {
                    seedKg: Math.max(
                        0,
                        plot.biomass.seedKg -
                            (result.inputs.find(
                                (flow) => flow.entity.id === SOWN_SEED_ID,
                            )?.quantity ?? 0),
                    ),
                    grainKg:
                        plot.biomass.grainKg +
                        (cellInventory(result.inventories, field.tileId)
                            .naturalResources[STANDING_GRAIN_ID] ?? 0) -
                        (cell.naturalResources[STANDING_GRAIN_ID] ?? 0),
                    strawKg:
                        plot.biomass.strawKg +
                        (result.outputs.find(
                            (flow) => flow.entity.id === STANDING_STRAW_ID,
                        )?.quantity ?? 0),
                };
            }
        }
        Object.assign(parent, summarizeFieldPlot(parent));
        const plot = parent;
        const cell = cellInventory(inventories, field.tileId);
        const soilShare =
            field.areaHectares / (fieldAreaAcres * HECTARES_PER_ACRE);
        const lastCropWasEarlierYear =
            plot.sownAtWeek === null ||
            Math.floor((plot.sownAtWeek - 1) / weeksPerYear) <
                Math.floor((week - 1) / weeksPerYear);
        if (
            inSeason &&
            lastCropWasEarlierYear &&
            ["idle", "harvested", "failed"].includes(plot.phase)
        ) {
            const recovery =
                barleyFertilityProfile.fallowRecoveryPerSeason /
                (input.scenario.cropSeason.lastWeek -
                    input.scenario.cropSeason.firstWeek +
                    1);
            const outputs = barleyFertilityProfile.nutrients
                .map((nutrient) => ({
                    entity: physicalEntity(nutrient.id),
                    quantity: Math.max(
                        0,
                        Math.min(
                            recovery * soilShare,
                            100 - (cell.naturalResources[nutrient.id] ?? 0),
                        ),
                    ),
                }))
                .filter((flow) => flow.quantity > 0);
            if (outputs.length)
                inventories = transformCell({
                    id: "fallow-fertility-recovery",
                    inventories,
                    tileId: field.tileId,
                    inputs: [],
                    outputs,
                });
        }
    }
    const biology = advanceFieldBiology({
        campaign: { ...input.campaign, plots },
        crop: input.scenario.crop,
        season: input.scenario.cropSeason,
        week,
        weekOfYear,
    });
    for (const plot of biology.campaign.plots) {
        const previous = input.campaign.plots.find(
            (entry) => entry.fieldId === plot.fieldId,
        )!;
        const loss = plot.lostKg - previous.lostKg;
        if (loss <= 0) continue;
        const tileId = input.scenario.fields.find(
            (field) => field.id === plot.fieldId,
        )!.tileId;
        const result = advanceCellProcess({
            inventories,
            tileId,
            budget: noLabour,
            labourLimit: 0,
            elapsedDays: DAYS_PER_WEEK,
            process: createProcess({
                id: "standing-grain-spoilage",
                name: "Порча зерна на поле",
                inputs: [
                    {
                        entity: physicalEntity(STANDING_GRAIN_ID),
                        quantity: loss,
                    },
                ],
                outputs: [],
                massBalance: {
                    mode: "open",
                    reason: "Spoiled grain is intentionally untracked.",
                },
                means: [],
                requiredPersonDays: 0,
                durationDays: DAYS_PER_WEEK,
                executionMode: "passive",
                referenceSkill: 0,
            }),
        });
        inventories = result.inventories;
    }
    return { ...biology, inventories };
}
// This resets the campaign's untracked leftovers, not a residue production chain.
export interface FieldBiomassResetScope {
    biomass: FieldBiomass;
    outputOwnerId: string;
}
export function resetFieldBiomass(
    inventories: CellInventories,
    tileId: string,
    scope?: FieldBiomassResetScope,
): CellInventories {
    inventories = discardPendingOutputs(
        inventories,
        tileId,
        scope
            ? { ownerId: scope.outputOwnerId }
            : {
                  resourceIds: [
                      SOWN_SEED_ID,
                      STANDING_GRAIN_ID,
                      STANDING_STRAW_ID,
                  ],
              },
    );
    const cell = cellInventory(inventories, tileId);
    const resources = { ...cell.naturalResources };
    const biomass = scope?.biomass;
    if (biomass) {
        if (
            biomass.seedKg === 0 &&
            biomass.grainKg === 0 &&
            biomass.strawKg === 0
        )
            return inventories;
        for (const [id, quantity] of [
            [SOWN_SEED_ID, biomass.seedKg],
            [STANDING_GRAIN_ID, biomass.grainKg],
            [STANDING_STRAW_ID, biomass.strawKg],
        ] as const) {
            const remaining = (resources[id] ?? 0) - quantity;
            if (remaining < -WORK_TOLERANCE)
                throw new Error(
                    "Plot biomass exceeds cell stock: " + tileId + "/" + id,
                );
            resources[id] = Math.max(0, remaining);
        }
        return setCellInventory(inventories, tileId, {
            ...cell,
            naturalResources: resources,
        });
    }
    for (const id of [SOWN_SEED_ID, STANDING_GRAIN_ID, STANDING_STRAW_ID])
        delete resources[id];
    if (
        [SOWN_SEED_ID, STANDING_GRAIN_ID, STANDING_STRAW_ID].every(
            (id) => !cell.naturalResources[id],
        )
    )
        return inventories;
    return setCellInventory(inventories, tileId, {
        ...cell,
        naturalResources: resources,
    });
}
