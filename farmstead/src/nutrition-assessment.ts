import type { RationTarget } from "@wohex/domain-data/economy";
import type {
    ResidentConsumption,
    ResidentDailyConsumption,
    WeeklyConsumption,
} from "./weekly-consumption";

export type NutritionReport =
    | ResidentDailyConsumption
    | ResidentConsumption
    | WeeklyConsumption;
export interface NutritionMetric {
    key: keyof RationTarget;
    direction: "minimum" | "maximum";
    supplied: number;
    required: number;
    deficit: number;
    covered: number;
    exceeded: number;
}
interface NutritionAssessment {
    metrics: NutritionMetric[];
    samples: number;
}
const directions: Readonly<
    Record<keyof RationTarget, NutritionMetric["direction"]>
> = {
    protein: "minimum",
    energy: "minimum",
    water: "minimum",
    weightLbs: "maximum",
    taste: "minimum",
};
export function nutritionAssessment(
    report: NutritionReport,
): NutritionAssessment {
    const samples =
        "residents" in report
            ? report.residents.flatMap((person) => person.days)
            : "days" in report
              ? report.days
              : [report];
    return {
        samples: samples.length,
        metrics: (Object.keys(directions) as (keyof RationTarget)[]).map(
            (key) => ({
                key,
                direction: directions[key],
                supplied: report.supplied[key],
                required: report.required[key],
                deficit: report.deficit[key],
                covered: Math.max(
                    0,
                    report.required[key] - report.deficit[key],
                ),
                exceeded:
                    directions[key] === "maximum"
                        ? samples.reduce(
                              (sum, sample) =>
                                  sum +
                                  Math.max(
                                      0,
                                      sample.supplied[key] -
                                          sample.required[key],
                                  ),
                              0,
                          )
                        : 0,
            }),
        ),
    };
}
