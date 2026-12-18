import { validateFoodStorage } from "./site-storage";
import { physicalEntity } from "./physical-entities";
import {
    calculateFieldPlan,
    summarizePopulation,
    DAYS_PER_WEEK,
    WEEKS_PER_MONTH,
    MONTHS_PER_YEAR,
    type FoodStore,
    type FieldPlan,
    type Stock,
} from "@wohex/domain-data/economy";
import { scenarioWithTerritory } from "./territory-state";
import type { FieldPlotState } from "@wohex/domain-data/economy";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";
import { granaryDefinition } from "@wohex/domain-data/economy";
import type { FarmsteadState } from "./simulation";
import { getFood, getGoodMassKg } from "./catalog";
import { weeklyGrainRequirementKg } from "./grain-ration";

export const WEEKS_PER_YEAR = WEEKS_PER_MONTH * MONTHS_PER_YEAR;
export const currentYear = (elapsedDays: number): number =>
    Math.floor(elapsedDays / DAYS_PER_WEEK / WEEKS_PER_YEAR) + 1;
export const currentWeekOfYear = (elapsedDays: number): number =>
    (Math.floor(elapsedDays / DAYS_PER_WEEK) % WEEKS_PER_YEAR) + 1;

export const lastSowingWeek = (scenario: FarmsteadScenario): number =>
    scenario.cropSeason.lastWeek -
    scenario.crop.phases.sowingWeeks -
    scenario.crop.phases.growingWeeks +
    1;

export function getFieldPlan(scenario: FarmsteadScenario): FieldPlan {
    return calculateFieldPlan({
        ...scenario.grainPlanning,
        weeklyConsumptionKg: weeklyGrainRequirementKg(
            scenario.population,
            scenario.crop.goodId,
            scenario.residents,
        ),
        weeksPerYear: WEEKS_PER_YEAR,
        crop: scenario.crop,
        season: scenario.cropSeason,
        fields: scenario.fields,
    });
}

export function getFoodStore(
    scenario: FarmsteadScenario,
    stock: Stock = scenario.initialStock,
    sites: readonly SettlementSite[] = scenario.sites,
): FoodStore {
    const stores = sites.filter((site) => !!site.capabilities.foodStorage);
    for (const site of stores)
        validateFoodStorage(site.capabilities.foodStorage!, site.id);
    return {
        capacityKg: stores.reduce(
            (sum, site) => sum + site.capabilities.foodStorage!.capacityKg,
            0,
        ),
        monthlyLossRate: granaryDefinition.grainStorage.monthlyLossRate,
        daysPerMonth: DAYS_PER_WEEK * WEEKS_PER_MONTH,
        quantitySteps: Object.fromEntries(
            Object.keys(stock).flatMap((id) => {
                const step = physicalEntity(id).quantityStep;
                return step === undefined ? [] : [[id, step]];
            }),
        ),
        massKgPerUnit: Object.fromEntries(
            Object.keys(stock)
                .filter((id) => {
                    const food = getFood(id);
                    return (
                        food.profile.edible && food.profile.weightPerUnitLbs > 0
                    );
                })
                .map((id) => [id, getGoodMassKg(id)]),
        ),
    };
}

export function canSowPlot(plot: FieldPlotState, year: number): boolean {
    return (
        ["idle", "harvested", "failed"].includes(plot.phase) &&
        (plot.sownAtWeek === null ||
            Math.floor((plot.sownAtWeek - 1) / WEEKS_PER_YEAR) + 1 < year)
    );
}
export function fieldStartBlocker(
    state: FarmsteadState,
    scenario: FarmsteadScenario,
    action: "sowing" | "harvesting",
): string | null {
    scenario = scenarioWithTerritory(scenario, state.territory);
    if (scenario.fields.length === 0)
        return "Полей нет. Посев и сбор пока недоступны.";
    const year = currentYear(state.elapsedDays);
    if (action === "sowing") {
        const available = state.fields.plots.filter((plot) =>
            canSowPlot(plot, year),
        );
        if (available.length === 0) {
            if (
                state.fields.plots.some((plot) =>
                    [
                        "sowing",
                        "growing",
                        "ready",
                        "harvesting",
                        "storage-blocked",
                    ].includes(plot.phase),
                )
            )
                return "Предыдущий цикл поля ещё не завершён.";
            return "В этом году поле уже использовано. Для биома разрешён один урожай в год.";
        }
        const week = currentWeekOfYear(state.elapsedDays);
        const season = scenario.cropSeason;
        if (week < season.firstWeek || week > season.lastWeek)
            return `Окно посева и роста: недели ${season.firstWeek}–${season.lastWeek}. Сейчас неделя ${week}.`;
        if (week > lastSowingWeek(scenario))
            return "Даже при достаточном труде ячмень не успеет созреть до конца сезона.";
    } else {
        if (
            state.fields.lastHarvestYear === year &&
            !state.fields.plots.some((plot) =>
                plot.cohorts.some((cohort) => cohort.phase === "ready"),
            )
        )
            return "В этом году урожай уже собран.";
        if (state.fields.harvestOrdered) return "Сбор уже поставлен в очередь.";
        if (
            !state.fields.plots.some((plot) =>
                plot.cohorts.some((cohort) => cohort.phase === "ready"),
            )
        )
            return "Ячмень ещё не готов к сбору.";
    }
    return null;
}
