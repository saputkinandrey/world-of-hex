import { assertResourceQuantity } from "./resource-portions";
import {
    WORK_TOLERANCE,
    type RationAllocation,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario } from "./scenario-types";
import {
    residentConsumptionMultiplier,
    residentNutritionNeeds,
} from "./resident-profile";
import { calculateGrainRation, dailyGrainLimitUnits } from "./grain-ration";
export interface ResidentDiet {
    residentId: string;
    grainMode: "automatic" | "manual";
    ration: readonly RationAllocation[];
}
export function initialResidentDiets(
    scenario: FarmsteadScenario,
): ResidentDiet[] {
    return scenario.residents.map((resident) => {
        const factor = residentConsumptionMultiplier(
            resident,
            scenario.population,
        );
        const ration = scenario.initialRation.map((line) => ({
            ...line,
            dailyQuantity: line.dailyQuantity * factor,
        }));
        return {
            residentId: resident.id,
            grainMode: "automatic",
            ration: ration.some((line) => line.goodId === scenario.crop.goodId)
                ? calculateGrainRation({
                      required: residentNutritionNeeds(
                          resident,
                          scenario.population,
                      ),
                      grainId: scenario.crop.goodId,
                      ration,
                      stock: scenario.initialStock,
                  })
                : ration,
        };
    });
}
export function residentDiet(
    diets: readonly ResidentDiet[],
    residentId: string,
): ResidentDiet {
    const diet = diets.find((entry) => entry.residentId === residentId);
    if (!diet) throw new Error(`Unknown resident diet: ${residentId}`);
    return diet;
}
export function setResidentGrainMode(
    diets: readonly ResidentDiet[],
    residentId: string,
    mode: ResidentDiet["grainMode"],
): readonly ResidentDiet[] {
    if (mode !== "automatic" && mode !== "manual")
        throw new Error(`Unknown grain mode: ${mode}`);
    const current = residentDiet(diets, residentId);
    return current.grainMode === mode
        ? diets
        : diets.map((diet) =>
              diet === current ? { ...diet, grainMode: mode } : diet,
          );
}
interface RationChange {
    residentId: string;
    goodId: string;
    dailyQuantity: number;
    grainId: string;
}
export function setResidentRation(
    diets: readonly ResidentDiet[],
    change: RationChange,
): readonly ResidentDiet[] {
    const current = residentDiet(diets, change.residentId);
    if (!Number.isFinite(change.dailyQuantity) || change.dailyQuantity < 0)
        throw new Error("Daily ration must be finite and non-negative.");
    if (!current.ration.some((line) => line.goodId === change.goodId))
        throw new Error("Good is not in the resident ration: " + change.goodId);
    const isGrain = change.goodId === change.grainId;
    if (
        isGrain &&
        change.dailyQuantity >
            dailyGrainLimitUnits(change.grainId) + WORK_TOLERANCE
    )
        throw new Error(
            "Суточная выдача зерна не может превышать 0,625 кг на жителя.",
        );
    if (isGrain) assertResourceQuantity(change.goodId, change.dailyQuantity);
    const mode = isGrain ? "manual" : current.grainMode;
    if (
        mode === current.grainMode &&
        current.ration.find((line) => line.goodId === change.goodId)!
            .dailyQuantity === change.dailyQuantity
    )
        return diets;
    return diets.map((diet) =>
        diet === current
            ? {
                  ...diet,
                  grainMode: mode,
                  ration: diet.ration.map((line) =>
                      line.goodId === change.goodId
                          ? { ...line, dailyQuantity: change.dailyQuantity }
                          : line,
                  ),
              }
            : diet,
    );
}
