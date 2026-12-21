import type { FarmsteadScenario } from "../src/scenario-types";
interface ResidentSelectProps {
    scenario: FarmsteadScenario;
    value: string;
    onChange: (residentId: string) => void;
    includeSummary?: boolean;
}
export function ResidentSelect({
    scenario,
    value,
    onChange,
    includeSummary = false,
}: ResidentSelectProps) {
    return (
        <label className="resident-select">
            Житель
            <select
                aria-label="Житель для питания"
                value={value}
                onChange={(event) => onChange(event.target.value)}
            >
                {includeSummary && <option value="">Всё поселение</option>}
                {scenario.residents.map((resident) => (
                    <option key={resident.id} value={resident.id}>
                        {resident.name} ·{" "}
                        {
                            scenario.households.find(
                                (family) => family.id === resident.householdId,
                            )?.name
                        }{" "}
                        ·{" "}
                        {
                            scenario.population.find(
                                (group) => group.id === resident.ageBandId,
                            )?.ageBand.band
                        }
                    </option>
                ))}
            </select>
        </label>
    );
}
