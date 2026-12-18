import { useState } from "react";
import type { FarmsteadScenario } from "../src/scenario-types";
import type { WeeklyConsumption } from "../src/weekly-consumption";
import { Nutrition } from "./nutrition-summary";
import { ResidentSelect } from "./resident-select";
interface ResidentNutritionViewProps {
    scenario: FarmsteadScenario;
    report: WeeklyConsumption;
}
export function ResidentNutritionView({
    scenario,
    report,
}: ResidentNutritionViewProps) {
    const [selected, setSelected] = useState("");
    const resident = report.residents.find(
        (entry) => entry.residentId === selected,
    );
    return (
        <div className="resident-nutrition">
            <ResidentSelect
                scenario={scenario}
                value={resident?.residentId ?? ""}
                onChange={setSelected}
                includeSummary
            />
            <Nutrition report={resident ?? report} />
        </div>
    );
}
