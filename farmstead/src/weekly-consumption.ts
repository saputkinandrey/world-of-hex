import { limitRationMass } from "./ration-capacity";
import { allocateRations } from "./ration-allocation";
import { assertResourceQuantity } from "./resource-portions";
import {
    consumeRations,
    applyFoodStorageLoss,
    storageProgressAfterWithdrawal,
    type FoodStorageProgress,
    DAYS_PER_WEEK,
    WORK_TOLERANCE,
    type ConsumptionResult,
    type ConsumptionLine,
    type DailyConsumption,
    type FoodStorageLoss,
    type RationAllocation,
    type RationTarget,
    type Stock,
    type FoodStore,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";
import { getFood } from "./catalog";
import { getFoodStore } from "./agriculture";
import { calculateGrainRation } from "./grain-ration";
import { residentNutritionNeeds } from "./resident-profile";
import { residentDiet, type ResidentDiet } from "./resident-diets";
export interface WeeklyConsumptionInput {
    days?: number;
    stock: Stock;
    storageLossProgress?: FoodStorageProgress;
    diets: readonly ResidentDiet[];
    scenario: FarmsteadScenario;
    sites?: readonly SettlementSite[];
    store?: FoodStore;
}
export interface ResidentDailyConsumption extends DailyConsumption {
    ration: readonly RationAllocation[];
    lines: ConsumptionLine[];
}
export interface ResidentConsumption
    extends Omit<ConsumptionResult, "stock" | "days"> {
    residentId: string;
    days: ResidentDailyConsumption[];
}
export interface WeeklyConsumption extends ConsumptionResult {
    residents: ResidentConsumption[];
    storageLosses: FoodStorageLoss[];
    storageLossProgress: FoodStorageProgress;
}
const nutrientKeys = [
    "protein",
    "energy",
    "water",
    "weightLbs",
    "taste",
] as const;
const emptyNutrition = (): RationTarget => ({
    protein: 0,
    energy: 0,
    water: 0,
    weightLbs: 0,
    taste: 0,
});
export function addLines(
    target: ConsumptionLine[],
    source: readonly ConsumptionLine[],
): void {
    for (const line of source) {
        let total = target.find((entry) => entry.goodId === line.goodId);
        if (!total) {
            total = {
                goodId: line.goodId,
                requested: 0,
                consumed: 0,
                missing: 0,
            };
            target.push(total);
        }
        total.requested += line.requested;
        total.consumed += line.consumed;
        total.missing += line.missing;
    }
}
type NutritionTotals = Pick<
    ConsumptionResult,
    "required" | "supplied" | "deficit"
>;
export function sumNutrition(
    reports: readonly NutritionTotals[],
): NutritionTotals {
    const result = {
        required: emptyNutrition(),
        supplied: emptyNutrition(),
        deficit: emptyNutrition(),
    };
    const active = reports.filter((report) => report.required.taste > 0).length;
    for (const report of reports)
        for (const part of ["required", "supplied", "deficit"] as const)
            for (const key of nutrientKeys)
                result[part][key] +=
                    report[part][key] /
                    (key === "taste" ? Math.max(1, active) : 1);
    return result;
}
export function consumeWeek(input: WeeklyConsumptionInput): WeeklyConsumption {
    const { scenario } = input;
    const duration = input.days ?? DAYS_PER_WEEK;
    if (!Number.isInteger(duration) || duration < 1 || duration > DAYS_PER_WEEK)
        throw new Error("Invalid nutrition interval.");
    if (
        new Set(scenario.residents.map((resident) => resident.id)).size !==
        scenario.residents.length
    )
        throw new Error("Duplicate resident IDs in nutrition roster.");
    if (
        input.diets.length !== scenario.residents.length ||
        new Set(input.diets.map((diet) => diet.residentId)).size !==
            input.diets.length
    )
        throw new Error("Each resident must own exactly one diet.");
    const diets = scenario.residents.map((resident) =>
        residentDiet(input.diets, resident.id),
    );
    const needs = scenario.residents.map((resident) =>
        residentNutritionNeeds(resident, scenario.population),
    );
    const store =
        input.store ?? getFoodStore(scenario, input.stock, input.sites);
    let stock = { ...input.stock };
    for (const [id, quantity] of Object.entries(stock))
        assertResourceQuantity(id, quantity);
    let storageLossProgress = input.storageLossProgress ?? {};
    const residents: ResidentConsumption[] = scenario.residents.map(
        (resident) => ({
            residentId: resident.id,
            lines: [],
            days: [],
            required: emptyNutrition(),
            supplied: emptyNutrition(),
            deficit: emptyNutrition(),
        }),
    );
    const lossByGood = new Map<string, FoodStorageLoss>();
    for (let day = 1; day <= duration; day++) {
        const otherRations = diets.map((diet, index) =>
            limitRationMass({
                ration: diet.ration.filter(
                    (line) => line.goodId !== scenario.crop.goodId,
                ),
                available: stock,
                maximumWeightLbs: needs[index].weightLbs,
            }),
        );
        const otherShares = allocateRations(
            stock,
            diets.map((diet, index) => ({
                residentId: diet.residentId,
                ration: otherRations[index],
            })),
        );
        const rations = diets.map((diet, index) =>
            diet.grainMode === "automatic" &&
            diet.ration.some((line) => line.goodId === scenario.crop.goodId)
                ? calculateGrainRation({
                      required: needs[index],
                      grainId: scenario.crop.goodId,
                      ration: diet.ration,
                      stock: otherShares.get(diet.residentId)!,
                  })
                : diet.ration,
        );
        const boundedRations = rations.map((ration, index) =>
            limitRationMass({
                ration,
                available: {
                    ...otherShares.get(diets[index].residentId)!,
                    [scenario.crop.goodId]: stock[scenario.crop.goodId] ?? 0,
                },
                maximumWeightLbs: needs[index].weightLbs,
            }),
        );
        const shares = allocateRations(
            stock,
            diets.map((diet, index) => ({
                residentId: diet.residentId,
                ration: boundedRations[index],
            })),
        );
        const consumed: ConsumptionLine[] = [];
        residents.forEach((resident, index) => {
            const result = consumeRations({
                population: {
                    residents: 1,
                    workforce: 0,
                    consumptionEquivalent: 1,
                    dailyNeed: needs[index],
                },
                stock: shares.get(resident.residentId)!,
                ration: boundedRations[index],
                foods: boundedRations[index].map((line) =>
                    getFood(line.goodId),
                ),
                days: 1,
            });
            const daily = {
                ...result.days[0],
                day,
                deficit: { ...result.deficit, weightLbs: 0 },
                ration: boundedRations[index],
                lines: result.lines,
            };
            resident.days.push(daily);
            addLines(resident.lines, result.lines);
            addLines(consumed, result.lines);
            for (const part of ["required", "supplied", "deficit"] as const)
                for (const key of nutrientKeys)
                    resident[part][key] +=
                        daily[part][key] / (key === "taste" ? duration : 1);
        });
        for (const line of consumed) {
            const remaining = (stock[line.goodId] ?? 0) - line.consumed;
            if (remaining < -WORK_TOLERANCE)
                throw new Error(
                    `Resident consumption overdrew ${line.goodId}: ${remaining}`,
                );
            storageLossProgress = storageProgressAfterWithdrawal(
                storageLossProgress,
                line.goodId,
                stock[line.goodId] ?? 0,
                Math.max(0, remaining),
            );
            stock[line.goodId] = remaining <= WORK_TOLERANCE ? 0 : remaining;
        }
        const storage = applyFoodStorageLoss(
            stock,
            store,
            1,
            storageLossProgress,
        );
        storageLossProgress = storage.progress;
        stock = { ...storage.stock };
        for (const loss of storage.losses) {
            const previous = lossByGood.get(loss.goodId);
            lossByGood.set(loss.goodId, {
                goodId: loss.goodId,
                quantity: (previous?.quantity ?? 0) + loss.quantity,
                massKg: (previous?.massKg ?? 0) + loss.massKg,
            });
        }
    }
    const lines: ConsumptionLine[] = [];
    for (const resident of residents) addLines(lines, resident.lines);
    const days = Array.from({ length: duration }, (_, index) => ({
        day: index + 1,
        ...sumNutrition(residents.map((resident) => resident.days[index])),
    }));
    return {
        stock,
        lines,
        days,
        ...sumNutrition(residents),
        residents,
        storageLosses: [...lossByGood.values()],
        storageLossProgress,
    };
}
