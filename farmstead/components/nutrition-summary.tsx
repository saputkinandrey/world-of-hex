import {
    KILOGRAMS_PER_POUND,
    type RationTarget,
} from "@wohex/domain-data/economy";
import { liquidLitres } from "../src/trade-units";
import { resourceMassKg } from "../src/cell-inventory";
import { useMemo } from "react";
import {
    nutritionAssessment,
    type NutritionReport,
} from "../src/nutrition-assessment";
import { format, DEFICIT_DISPLAY_TOLERANCE } from "./format";
import { Meter, Paper } from "./ui-kit";

export const nutritionLabels: Record<keyof RationTarget, string> = {
    protein: "Белок",
    energy: "Энергия",
    water: "Вода, л",
    weightLbs: "Масса пищи · предел, кг",
    taste: "Разнообразие, видов/день",
};
export function nutritionDisplayValue(
    key: keyof RationTarget,
    value: number,
): number {
    if (key === "water")
        return liquidLitres(value * resourceMassKg("resource-water"));
    if (key === "weightLbs") return value * KILOGRAMS_PER_POUND;
    return value;
}
interface NutritionProps {
    report: NutritionReport;
}
export function Nutrition({ report }: NutritionProps) {
    const assessment = useMemo(() => nutritionAssessment(report), [report]);
    return (
        <Paper className="nutrition-summary">
            {assessment.samples > 1 && (
                <p>
                    Обеспеченность и пределы проверяются для каждого жителя за
                    каждый день.
                </p>
            )}
            {assessment.metrics.map((metric) => {
                const key = metric.key;
                const value = nutritionDisplayValue(key, metric.supplied);
                const required = nutritionDisplayValue(key, metric.required);
                return (
                    <div className="nutrition-summary-row" key={key}>
                        <div className="row-between">
                            <strong>{nutritionLabels[key]}</strong>
                            <b>
                                {format(value)} / {format(required)}
                            </b>
                        </div>
                        <Meter
                            value={nutritionDisplayValue(
                                key,
                                metric.direction === "minimum"
                                    ? metric.covered
                                    : metric.supplied,
                            )}
                            max={required}
                            label={nutritionLabels[key]}
                        />
                        <small>
                            {metric.direction === "maximum"
                                ? metric.exceeded > DEFICIT_DISPLAY_TOLERANCE
                                    ? `Превышение: ${format(nutritionDisplayValue(key, metric.exceeded))}`
                                    : "В пределах лимита"
                                : metric.deficit > DEFICIT_DISPLAY_TOLERANCE
                                  ? `Дефицит: ${format(nutritionDisplayValue(key, metric.deficit))}`
                                  : "Потребность обеспечена"}
                        </small>
                    </div>
                );
            })}
        </Paper>
    );
}
