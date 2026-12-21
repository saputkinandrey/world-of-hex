export const SQUARE_METERS_PER_HECTARE = 10000;
export const HECTARES_PER_ACRE = 0.40468564224;
export const KILOGRAMS_PER_TONNE = 1000;
export const KILOGRAMS_PER_POUND = 0.45359237;

export interface CropPhases {
    sowingWeeks: number;
    growingWeeks: number;
    harvestingWeeks: number;
}

export interface GrainCrop {
    grainQuantityStepKg?: number;
    minimumSowingAreaHectares?: number;
    minimumProgressPersonDays?: number;
    goodId: string;
    name: string;
    grossYieldKgPerHectare: number;
    seedKgPerHectare: number;
    sowingPersonDaysPerHectare: number;
    harvestingPersonDaysPerHectare: number;
    phases: CropPhases;
    harvestsPerYear: number;
}

export interface CropSeason {
    firstWeek: number;
    lastWeek: number;
    standingGraceWeeks: number;
    weeklyStandingLossRate: number;
}

export interface FieldDefinition {
    id: string;
    tileId: string;
    areaHectares: number;
}

export interface FieldPlanInput {
    areaStepHectares?: number;
    weeklyConsumptionKg: number;
    weeksPerYear: number;
    surplusMultiplier: number;
    crop: GrainCrop;
    season: CropSeason;
    fields: readonly FieldDefinition[];
}

export interface FieldPlan {
    areaHectares: number;
    requiredAreaHectares: number;
    annualNeedKg: number;
    targetKg: number;
    grossHarvestKg: number;
    expectedHarvestKg: number;
    expectedFieldLossKg: number;
    seedKg: number;
    availableHarvestKg: number;
    surplusRatio: number;
    sowingPersonDays: number;
    harvestingPersonDays: number;
}

export function calculateFieldPlan(input: FieldPlanInput): FieldPlan {
    const areaStepHectares = input.areaStepHectares ?? HECTARES_PER_ACRE;
    if (!Number.isFinite(areaStepHectares) || areaStepHectares <= 0)
        throw new Error("Field area step must be finite and positive.");
    validateSeason(input.season);
    if (
        input.fields.some(
            (field) =>
                !Number.isFinite(field.areaHectares) || field.areaHectares <= 0,
        ) ||
        !Number.isFinite(input.weeklyConsumptionKg) ||
        input.weeklyConsumptionKg < 0 ||
        !Number.isFinite(input.surplusMultiplier) ||
        input.surplusMultiplier < 1 ||
        !Number.isInteger(input.weeksPerYear) ||
        input.weeksPerYear <= 0 ||
        !Number.isInteger(input.crop.harvestsPerYear) ||
        input.crop.harvestsPerYear <= 0 ||
        input.season.lastWeek > input.weeksPerYear ||
        !Number.isInteger(input.crop.phases.harvestingWeeks) ||
        input.crop.phases.harvestingWeeks < 1
    )
        throw new Error(
            "Invalid field area, consumption target or harvest frequency.",
        );
    const areaHectares = input.fields.reduce(
        (sum, field) => sum + field.areaHectares,
        0,
    );
    // Timely harvest, equal work each week, losses before that week's cutting.
    const harvestWeeks = input.crop.phases.harvestingWeeks;
    const retention =
        Array.from(
            { length: harvestWeeks },
            (_, week) =>
                (1 - input.season.weeklyStandingLossRate) **
                Math.max(0, week + 1 - input.season.standingGraceWeeks),
        ).reduce((sum, fraction) => sum + fraction, 0) / harvestWeeks;
    const netYield =
        (input.crop.grossYieldKgPerHectare * retention -
            input.crop.seedKgPerHectare) *
        input.crop.harvestsPerYear;
    if (
        netYield <= 0 ||
        !Number.isFinite(netYield) ||
        !Number.isFinite(areaHectares) ||
        areaHectares < 0
    )
        throw new Error(
            "Field plan requires positive net yield and valid field area.",
        );
    const annualNeedKg = input.weeklyConsumptionKg * input.weeksPerYear;
    const targetKg = annualNeedKg * input.surplusMultiplier;
    return {
        areaHectares,
        annualNeedKg,
        targetKg,
        requiredAreaHectares:
            Math.ceil(targetKg / netYield / areaStepHectares) *
            areaStepHectares,
        grossHarvestKg:
            areaHectares *
            input.crop.grossYieldKgPerHectare *
            input.crop.harvestsPerYear,
        expectedHarvestKg:
            areaHectares *
            input.crop.grossYieldKgPerHectare *
            input.crop.harvestsPerYear *
            retention,
        expectedFieldLossKg:
            areaHectares *
            input.crop.grossYieldKgPerHectare *
            input.crop.harvestsPerYear *
            (1 - retention),
        seedKg:
            areaHectares *
            input.crop.seedKgPerHectare *
            input.crop.harvestsPerYear,
        availableHarvestKg: areaHectares * netYield,
        surplusRatio:
            annualNeedKg > 0 ? (areaHectares * netYield) / annualNeedKg : 0,
        sowingPersonDays: areaHectares * input.crop.sowingPersonDaysPerHectare,
        harvestingPersonDays:
            areaHectares * input.crop.harvestingPersonDaysPerHectare,
    };
}

export type FieldPhase =
    | "idle"
    | "sowing"
    | "growing"
    | "ready"
    | "harvesting"
    | "storage-blocked"
    | "failed"
    | "harvested";
function validateSeason(season: CropSeason): void {
    if (
        !Number.isInteger(season.firstWeek) ||
        season.firstWeek < 1 ||
        !Number.isInteger(season.lastWeek) ||
        season.lastWeek < season.firstWeek ||
        !Number.isInteger(season.standingGraceWeeks) ||
        season.standingGraceWeeks < 0 ||
        !Number.isFinite(season.weeklyStandingLossRate) ||
        season.weeklyStandingLossRate < 0 ||
        season.weeklyStandingLossRate >= 1
    )
        throw new Error("Invalid crop season or standing crop loss rules.");
}
