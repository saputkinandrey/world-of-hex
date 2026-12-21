import type {
    CropSeason,
    FieldDefinition,
    FieldPhase,
    GrainCrop,
} from "./agriculture";
import { quantityLoss, wholeQuantity } from "./quantities";
import {
    performWork,
    WORK_TOLERANCE,
    type LabourBudget,
    type WorkProcess,
} from "./work-process";

export interface FieldBiomass {
    seedKg: number;
    grainKg: number;
    strawKg: number;
}

export interface FieldPlotState {
    lossProgressKg?: number;
    cohorts: FieldCohort[];
    sowingOpen: boolean;
    biomass: FieldBiomass;
    fieldId: string;
    areaHectares: number;
    phase: FieldPhase;
    phaseWeeks: number;
    yieldMultiplier: number | null;
    sowing: WorkProcess;
    harvesting: WorkProcess;
    sownAtWeek: number | null;
    matureAtWeek: number | null;
    standingWeeks: number;
    standingKg: number;
    harvestedKg: number;
    lostKg: number;
}
export interface FieldCohort
    extends Omit<FieldPlotState, "cohorts" | "sowingOpen"> {
    id: string;
}
export function summarizeFieldPlot(plot: FieldPlotState): FieldPlotState {
    const cohorts = plot.cohorts;
    const phases: FieldPhase[] = [
        "storage-blocked",
        "harvesting",
        "ready",
        "growing",
        "harvested",
        "failed",
    ];
    return {
        ...plot,
        phase: plot.sowingOpen
            ? "sowing"
            : (phases.find((phase) =>
                  cohorts.some((cohort) => cohort.phase === phase),
              ) ?? plot.phase),
        sownAtWeek: cohorts.length
            ? Math.min(...cohorts.map((cohort) => cohort.sownAtWeek!))
            : null,
        matureAtWeek: cohorts.some((cohort) => cohort.matureAtWeek !== null)
            ? Math.min(
                  ...cohorts
                      .filter((cohort) => cohort.matureAtWeek !== null)
                      .map((cohort) => cohort.matureAtWeek!),
              )
            : null,
        phaseWeeks: Math.max(0, ...cohorts.map((cohort) => cohort.phaseWeeks)),
        standingWeeks: Math.max(
            0,
            ...cohorts.map((cohort) => cohort.standingWeeks),
        ),
        standingKg: cohorts.reduce((sum, cohort) => sum + cohort.standingKg, 0),
        yieldMultiplier:
            cohorts.length &&
            cohorts.every((cohort) => cohort.yieldMultiplier !== null)
                ? cohorts.reduce(
                      (sum, cohort) =>
                          sum + cohort.areaHectares * cohort.yieldMultiplier!,
                      0,
                  ) /
                  cohorts.reduce((sum, cohort) => sum + cohort.areaHectares, 0)
                : null,
        harvestedKg: cohorts.reduce(
            (sum, cohort) => sum + cohort.harvestedKg,
            0,
        ),
        lostKg: cohorts.reduce((sum, cohort) => sum + cohort.lostKg, 0),
        biomass: cohorts.reduce(
            (sum, cohort) => ({
                seedKg: sum.seedKg + cohort.biomass.seedKg,
                grainKg: sum.grainKg + cohort.biomass.grainKg,
                strawKg: sum.strawKg + cohort.biomass.strawKg,
            }),
            { seedKg: 0, grainKg: 0, strawKg: 0 },
        ),
        harvesting: {
            ...plot.harvesting,
            completedPersonDays: cohorts.reduce(
                (sum, cohort) => sum + cohort.harvesting.completedPersonDays,
                0,
            ),
        },
    };
}

export interface FieldCampaign {
    plots: FieldPlotState[];
    harvestOrdered: boolean;
    lastSownYear: number | null;
    lastHarvestYear: number | null;
}

export interface FieldSummary {
    phase: FieldPhase;
    phaseWeeks: number;
    labourDonePersonDays: number;
    sowingPersonDays: number;
    harvestingPersonDays: number;
    sownAreaHectares: number;
    standingWeeks: number;
    standingKg: number;
    harvestedKg: number;
    lostKg: number;
    lastSownYear: number | null;
    lastHarvestYear: number | null;
}

export function createFieldCampaign(
    fields: readonly FieldDefinition[],
    crop: GrainCrop,
): FieldCampaign {
    return {
        harvestOrdered: false,
        lastSownYear: null,
        lastHarvestYear: null,
        plots: fields.map((field) => ({
            cohorts: [],
            sowingOpen: false,
            biomass: { seedKg: 0, grainKg: 0, strawKg: 0 },
            fieldId: field.id,
            areaHectares: field.areaHectares,
            phase: "idle",
            phaseWeeks: 0,
            yieldMultiplier: null,
            sowing: {
                minimumProgressPersonDays:
                    (crop.minimumSowingAreaHectares ?? 0) *
                    crop.sowingPersonDaysPerHectare,
                id: `sow-${field.id}`,
                requiredPersonDays:
                    field.areaHectares * crop.sowingPersonDaysPerHectare,
                completedPersonDays: 0,
                requiredInput: field.areaHectares * crop.seedKgPerHectare,
                totalOutput: field.areaHectares,
            },
            harvesting: {
                minimumProgressPersonDays: crop.minimumProgressPersonDays,
                id: `harvest-${field.id}`,
                requiredPersonDays:
                    field.areaHectares * crop.harvestingPersonDaysPerHectare,
                completedPersonDays: 0,
                requiredInput: 0,
                totalOutput: field.areaHectares,
            },
            sownAtWeek: null,
            matureAtWeek: null,
            standingWeeks: 0,
            standingKg: 0,
            harvestedKg: 0,
            lostKg: 0,
        })),
    };
}

export function summarizeFieldCampaign(campaign: FieldCampaign): FieldSummary {
    const phases = campaign.plots.map((plot) => plot.phase);
    const priority: FieldPhase[] = [
        "sowing",
        "storage-blocked",
        "harvesting",
        "ready",
        "growing",
        "failed",
        "harvested",
        "idle",
    ];
    const phase =
        priority.find((candidate) => phases.includes(candidate)) ?? "idle";
    const sowingPersonDays = campaign.plots.reduce(
        (sum, plot) => sum + plot.sowing.completedPersonDays,
        0,
    );
    const harvestingPersonDays = campaign.plots.reduce(
        (sum, plot) => sum + plot.harvesting.completedPersonDays,
        0,
    );
    return {
        phase,
        phaseWeeks: Math.max(
            0,
            ...campaign.plots
                .filter((plot) => plot.phase === phase)
                .map((plot) => plot.phaseWeeks),
        ),
        labourDonePersonDays:
            phase === "sowing" ? sowingPersonDays : harvestingPersonDays,
        sowingPersonDays,
        harvestingPersonDays,
        sownAreaHectares: campaign.plots.reduce(
            (sum, plot) =>
                sum +
                plot.cohorts.reduce(
                    (area, cohort) => area + cohort.areaHectares,
                    0,
                ),
            0,
        ),
        standingWeeks: Math.max(
            0,
            ...campaign.plots.map((plot) => plot.standingWeeks),
        ),
        standingKg: campaign.plots.reduce(
            (sum, plot) => sum + plot.standingKg,
            0,
        ),
        harvestedKg: campaign.plots.reduce(
            (sum, plot) => sum + plot.harvestedKg,
            0,
        ),
        lostKg: campaign.plots.reduce((sum, plot) => sum + plot.lostKg, 0),
        lastSownYear: campaign.lastSownYear,
        lastHarvestYear: campaign.lastHarvestYear,
    };
}

interface FieldWeekInput {
    workAction?: "sowing" | "harvesting";
    campaign: FieldCampaign;
    crop: GrainCrop;
    season: CropSeason;
    week: number;
    weekOfYear: number;
    year: number;
    budget: LabourBudget;
    fieldLabourLimit: number;
    availableSeedKg: number;
    harvestCapacityKg: number;
}

export interface FieldWeekResult {
    campaign: FieldCampaign;
    budget: LabourBudget;
    seedConsumedKg: number;
    harvestedKg: number;
    fieldLossKg: number;
    completedFieldIds: string[];
}

export function performFieldWork(input: FieldWeekInput): FieldWeekResult {
    if (
        !Number.isInteger(input.week) ||
        input.week < 1 ||
        !Number.isFinite(input.fieldLabourLimit) ||
        input.fieldLabourLimit < 0 ||
        !Number.isFinite(input.availableSeedKg) ||
        input.availableSeedKg < 0 ||
        !Number.isFinite(input.harvestCapacityKg) ||
        input.harvestCapacityKg < 0
    )
        throw new Error("Invalid field week resources or calendar.");
    const campaign: FieldCampaign = {
        ...input.campaign,
        plots: input.campaign.plots.map((plot) => ({
            ...plot,
            cohorts: plot.cohorts.map((cohort) => ({
                ...cohort,
                biomass: { ...cohort.biomass },
            })),
        })),
    };
    const result: FieldWeekResult = {
        campaign,
        budget: { ...input.budget },
        seedConsumedKg: 0,
        harvestedKg: 0,
        fieldLossKg: 0,
        completedFieldIds: [],
    };
    // One brigade and one budget; sowing processes precede harvest processes.
    for (const plot of campaign.plots) {
        if (plot.sowingOpen && input.workAction !== "harvesting")
            sowField(plot, input, result);
    }
    if (campaign.harvestOrdered && input.workAction !== "sowing")
        for (const plot of campaign.plots) {
            const before = result.budget.usedPersonDays;
            // Crops that ripened this week become available next week.
            for (const cohort of plot.cohorts)
                if (
                    ["ready", "harvesting", "storage-blocked"].includes(
                        cohort.phase,
                    ) &&
                    cohort.matureAtWeek! < input.week
                )
                    harvestField(
                        cohort,
                        input,
                        result,
                        Math.max(
                            0,
                            plot.harvesting.requiredPersonDays /
                                input.crop.phases.harvestingWeeks -
                                (result.budget.usedPersonDays - before),
                        ),
                    );
        }
    campaign.plots = campaign.plots.map(summarizeFieldPlot);
    if (
        input.campaign.plots.some(
            (plot) => plot.phase !== "harvested" && plot.phase !== "failed",
        ) &&
        campaign.plots.every((plot) =>
            ["harvested", "failed"].includes(plot.phase),
        ) &&
        campaign.plots.some((plot) => plot.phase === "harvested")
    )
        campaign.lastHarvestYear = input.year;
    return result;
}

function remainingFieldLabour(
    input: FieldWeekInput,
    result: FieldWeekResult,
): number {
    return Math.max(
        0,
        input.fieldLabourLimit -
            (result.budget.usedPersonDays - input.budget.usedPersonDays),
    );
}

function sowField(
    plot: FieldPlotState,
    input: FieldWeekInput,
    result: FieldWeekResult,
): void {
    const work = performWork({
        process: plot.sowing,
        budget: result.budget,
        labourLimit: Math.min(
            remainingFieldLabour(input, result),
            plot.sowing.requiredPersonDays / input.crop.phases.sowingWeeks,
        ),
        availableInput: Math.max(
            0,
            input.availableSeedKg - result.seedConsumedKg,
        ),
        outputCapacity: plot.areaHectares,
    });
    plot.sowing = work.process;
    result.budget = work.budget;
    result.seedConsumedKg += work.consumedInput;
    if (work.producedOutput > 0) {
        const existing = plot.cohorts.find(
            (cohort) => cohort.sownAtWeek === input.week,
        );
        const area = (existing?.areaHectares ?? 0) + work.producedOutput;
        const { cohorts, sowingOpen, ...fresh } = createFieldCampaign(
            [{ id: plot.fieldId, tileId: "", areaHectares: area }],
            input.crop,
        ).plots[0];
        const cohort: FieldCohort = {
            ...fresh,
            id: `${plot.fieldId}:${input.week}`,
            phase: "growing",
            sownAtWeek: input.week,
            sowing: {
                ...fresh.sowing,
                completedPersonDays: fresh.sowing.requiredPersonDays,
            },
            biomass: {
                seedKg: (existing?.biomass.seedKg ?? 0) + work.consumedInput,
                grainKg: 0,
                strawKg: 0,
            },
        };
        plot.cohorts = [
            ...plot.cohorts.filter((entry) => entry.id !== cohort.id),
            cohort,
        ];
    }
    if (work.complete) {
        plot.sowingOpen = false;
        plot.phase = "growing";
        plot.phaseWeeks = 0;
        plot.sownAtWeek = input.week;
        result.completedFieldIds.push(plot.fieldId);
    }
}

function harvestField(
    plot: FieldCohort,
    input: FieldWeekInput,
    result: FieldWeekResult,
    weeklyLimit: number,
): void {
    const remainingArea =
        plot.areaHectares *
        (1 -
            plot.harvesting.completedPersonDays /
                plot.harvesting.requiredPersonDays);
    const freeKg = Math.max(
        0,
        input.harvestCapacityKg + result.seedConsumedKg - result.harvestedKg,
    );
    const capacityArea =
        plot.standingKg > 0
            ? Math.min(1, freeKg / plot.standingKg) * remainingArea
            : remainingArea;
    const limit = Math.min(remainingFieldLabour(input, result), weeklyLimit);
    const work = performWork({
        process: plot.harvesting,
        budget: result.budget,
        labourLimit: limit,
        availableInput: 0,
        outputCapacity: capacityArea,
    });
    const harvestedKg = wholeQuantity(
        remainingArea > 0
            ? (plot.standingKg * work.producedOutput) / remainingArea
            : 0,
        input.crop.grainQuantityStepKg,
    );
    plot.lossProgressKg =
        plot.standingKg > 0
            ? ((plot.lossProgressKg ?? 0) *
                  Math.max(0, plot.standingKg - harvestedKg)) /
              plot.standingKg
            : 0;
    plot.harvesting = work.process;
    const straw =
        plot.standingKg > 0
            ? (plot.biomass.strawKg * harvestedKg) / plot.standingKg
            : 0;
    plot.biomass = {
        ...plot.biomass,
        grainKg: Math.max(0, plot.biomass.grainKg - harvestedKg),
        strawKg: Math.max(0, plot.biomass.strawKg - straw),
    };
    result.budget = work.budget;
    plot.harvestedKg += harvestedKg;
    plot.standingKg = Math.max(0, plot.standingKg - harvestedKg);
    result.harvestedKg += harvestedKg;
    plot.phase = work.complete
        ? "harvested"
        : capacityArea < remainingArea &&
            work.usedPersonDays + WORK_TOLERANCE <
                Math.min(
                    limit,
                    (remainingArea / plot.areaHectares) *
                        plot.harvesting.requiredPersonDays,
                )
          ? "storage-blocked"
          : "harvesting";
}

interface FieldBiologyInput {
    campaign: FieldCampaign;
    crop: GrainCrop;
    season: CropSeason;
    week: number;
    weekOfYear: number;
}
export interface FieldBiologyResult {
    campaign: FieldCampaign;
    fieldLossKg: number;
}
export function advanceFieldBiology(
    input: FieldBiologyInput,
): FieldBiologyResult {
    if (!Number.isInteger(input.week) || input.week < 1)
        throw new Error("Invalid field biology week.");
    const campaign = {
        ...input.campaign,
        plots: input.campaign.plots.map((plot) => ({
            ...plot,
            cohorts: plot.cohorts.map((cohort) => ({
                ...cohort,
                biomass: { ...cohort.biomass },
            })),
        })),
    };
    let fieldLossKg = 0;
    const inSeason =
        input.weekOfYear >= input.season.firstWeek &&
        input.weekOfYear <= input.season.lastWeek;
    for (const parent of campaign.plots) {
        if (parent.sowingOpen && !inSeason) {
            parent.sowingOpen = false;
            parent.phase = "failed";
        }
        for (const plot of parent.cohorts) {
            if (
                (plot.phase === "sowing" || plot.phase === "growing") &&
                !inSeason
            ) {
                plot.phase = "failed";
                continue;
            }
            if (
                ["sowing", "harvesting", "storage-blocked"].includes(plot.phase)
            )
                plot.phaseWeeks += 1;
            if (plot.phase === "growing") {
                plot.phaseWeeks = input.week - plot.sownAtWeek!;
                if (plot.phaseWeeks >= input.crop.phases.growingWeeks) {
                    plot.phase = "ready";
                    plot.matureAtWeek = input.week;
                    plot.phaseWeeks = 0;
                    plot.standingKg = plot.biomass.grainKg;
                }
                continue;
            }
            if (
                ["ready", "harvesting", "storage-blocked"].includes(plot.phase)
            ) {
                plot.standingWeeks = input.week - plot.matureAtWeek!;
                if (plot.standingWeeks > input.season.standingGraceWeeks) {
                    const lossPortion = quantityLoss({
                        available: plot.standingKg,
                        progress: plot.lossProgressKg ?? 0,
                        fraction: input.season.weeklyStandingLossRate,
                        step: input.crop.grainQuantityStepKg,
                    });
                    const loss = lossPortion.quantity;
                    plot.lossProgressKg = lossPortion.progress;
                    plot.standingKg -= loss;
                    plot.lostKg += loss;
                    plot.biomass.grainKg = Math.max(
                        0,
                        plot.biomass.grainKg - loss,
                    );
                    fieldLossKg += loss;
                }
            }
        }
    }
    campaign.plots = campaign.plots.map(summarizeFieldPlot);
    return { campaign, fieldLossKg };
}
export function advanceFieldCampaign(input: FieldWeekInput): FieldWeekResult {
    const biology = advanceFieldBiology(input);
    const work = performFieldWork({ ...input, campaign: biology.campaign });
    return { ...work, fieldLossKg: biology.fieldLossKg };
}
