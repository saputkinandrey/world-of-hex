import type { FarmsteadScenario } from "../src/scenario-types";
import {
    type FarmsteadCommand,
    type FarmsteadState,
    type WeekReport,
} from "../src/simulation";
import { GranaryCard } from "./granary";

export {
    Nutrition,
    nutritionLabels,
    nutritionDisplayValue,
} from "./nutrition-summary";
import { Nutrition } from "./nutrition-summary";

interface ProvisionsProps {
    scenario: FarmsteadScenario;
    state: FarmsteadState;
    forecast: WeekReport;
    onCommand: (command: FarmsteadCommand) => void;
}
export function Provisions({ scenario, state, forecast }: ProvisionsProps) {
    return (
        <section className="panel provisions" id="provisions">
            <div className="section-heading">
                <div>
                    <p className="eyebrow">Запасы и расходы продовольствия</p>
                    <h2>Хранилища и продовольствие</h2>
                </div>
                <span className="small-tag">
                    Дни {forecast.fromDay}–{forecast.toDay}
                </span>
            </div>
            <GranaryCard
                scenario={scenario}
                state={state}
                forecast={forecast}
            />
            <Nutrition report={forecast} />
        </section>
    );
}
