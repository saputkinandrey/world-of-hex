import { SQUARE_METERS_PER_ACRE } from "../src/land-units";
import {
    DAYS_PER_WEEK,
    granaryDefinition,
    MONTHS_PER_YEAR,
    WEEKS_PER_MONTH,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario } from "../src/scenario-types";
import { fieldDevelopment } from "../src/field-development-profile";
import {
    MINIMUM_PROGRESS_PERSON_DAYS,
    MINIMUM_SOWING_AREA_ACRES,
} from "../src/work-profile";
import { TIMBER_KG_PER_PERSON_DAY } from "../src/materials";
import { lastSowingWeek } from "../src/agriculture";
import { format } from "./format";

export interface HelpArticle {
    id: string;
    title: string;
    markdown: string;
}

type HelpValueSource = (scenario: FarmsteadScenario) => string | number;
export type HelpValues = Readonly<Record<string, string | number>>;
const sources: Readonly<Record<string, HelpValueSource>> = {
    householdCount: (scenario) => scenario.households.length,
    daysPerWeek: () => DAYS_PER_WEEK,
    weeksPerMonth: () => WEEKS_PER_MONTH,
    monthsPerYear: () => MONTHS_PER_YEAR,
    weeksPerYear: () => WEEKS_PER_MONTH * MONTHS_PER_YEAR,
    firstGrowingWeek: (scenario) => scenario.cropSeason.firstWeek,
    lastGrowingWeek: (scenario) => scenario.cropSeason.lastWeek,
    growingWeeks: (scenario) => scenario.crop.phases.growingWeeks,
    lastSowingWeek: (scenario) => lastSowingWeek(scenario),
    standingGraceWeeks: (scenario) => scenario.cropSeason.standingGraceWeeks,
    standingLossPercent: (scenario) =>
        format(scenario.cropSeason.weeklyStandingLossRate * 100),
    minimumWorkPortion: () =>
        String(MINIMUM_PROGRESS_PERSON_DAYS).replace(".", ","),
    minimumSowingAcres: () => format(MINIMUM_SOWING_AREA_ACRES),
    storageLossPercent: () =>
        format(granaryDefinition.grainStorage.monthlyLossRate * 100),
    cellAreaSquareMeters: (scenario) => format(scenario.tileSideMeters ** 2),
    fieldAreaAcres: () => fieldDevelopment.areaAcres,
    fieldAreaSquareMeters: () =>
        fieldDevelopment.areaAcres * SQUARE_METERS_PER_ACRE,
    fieldPreparationDays: () => format(fieldDevelopment.personDaysPerAcre),
    timberKgPerDay: () => TIMBER_KG_PER_PERSON_DAY,
    granaryNonStorageArea: () =>
        granaryDefinition.grainStorage.nonStorageAreaSquareMeters,
    granaryKgPerSquareMeter: () =>
        format(granaryDefinition.grainStorage.tonnesPerSquareMeter * 1000),
};

export function helpValueNames(article: HelpArticle): string[] {
    return [
        ...new Set(
            Array.from(
                article.markdown.matchAll(/\{\{(\w+)\}\}/g),
                (match) => match[1],
            ),
        ),
    ];
}
export function selectHelpValues(
    names: readonly string[],
    scenario: FarmsteadScenario,
): HelpValues {
    return Object.fromEntries(
        names.map((name) => {
            const source = sources[name];
            if (!source) throw new Error("Unknown help value: " + name);
            return [name, source(scenario)];
        }),
    );
}
export function sameHelpValues(before: HelpValues, after: HelpValues): boolean {
    const keys = Object.keys(before);
    return (
        keys.length === Object.keys(after).length &&
        keys.every(
            (key) =>
                Object.hasOwn(after, key) && Object.is(before[key], after[key]),
        )
    );
}
export function resolveHelpArticle(
    article: HelpArticle,
    values: HelpValues,
): string {
    return article.markdown.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
        if (!Object.hasOwn(values, name))
            throw new Error("Missing help value: " + name);
        return String(values[name]);
    });
}
