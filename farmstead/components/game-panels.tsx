import { ResidentCard } from "./resident-card";
import { FamilyCards } from "./family-cards";
import { useState, useMemo } from "react";
import { summarizePopulation } from "@wohex/domain-data/economy";
import { LocalTabs, Meter, Paper, type GameViewProps } from "./ui-kit";
import { format } from "./format";
import { getHousingStatus } from "../src/housing";
export function PopulationView(props: GameViewProps) {
    const { scenario, state } = props;
    const [residentId, setResidentId] = useState<string | null>(null);
    const resident = scenario.residents.find(
        (entry) => entry.id === residentId,
    );
    const [tab, setTab] = useState("Жители");
    const summary = useMemo(
        () => summarizePopulation(scenario.population),
        [scenario.population],
    );
    const housing = useMemo(
        () => getHousingStatus(scenario, state),
        [scenario.population, state.sites, state.elapsedDays],
    );
    return (
        <>
            <LocalTabs
                values={["Жители", "Семьи"]}
                selected={tab}
                onSelect={setTab}
            />
            <div className="kit-stats">
                <Paper>
                    <strong>{summary.residents}</strong>
                    <span>жителей</span>
                </Paper>
                <Paper>
                    <strong>{format(summary.workforce)}</strong>
                    <span>рабочих</span>
                </Paper>
                <Paper>
                    <strong>
                        {housing.permanentResidents + housing.seasonalResidents}
                    </strong>
                    <span>под крышей</span>
                </Paper>
            </div>
            {tab === "Жители" ? (
                <Paper className="population-breakdown">
                    {scenario.population.map((group) => (
                        <div className="population-item" key={group.id}>
                            <strong>{group.ageBand.band}</strong>
                            <Meter
                                value={group.count}
                                max={summary.residents}
                                label={group.ageBand.band}
                            />
                            <b>{group.count}</b>
                        </div>
                    ))}
                </Paper>
            ) : (
                <>
                    <FamilyCards
                        scenario={scenario}
                        onSelectResident={setResidentId}
                    />
                </>
            )}
            <p className="kit-caption">
                Постоянное жильё: {housing.permanentResidents} · сезонное жильё:{" "}
                {housing.seasonalResidents} · без укрытия:{" "}
                {housing.unshelteredResidents}
            </p>
            {resident && (
                <ResidentCard
                    {...props}
                    resident={resident}
                    onClose={() => setResidentId(null)}
                />
            )}
        </>
    );
}
export { WorkView } from "./work-view";
export { FarmingView } from "./farming-view";
export { FoodView } from "./food-view";
export { ResourceView } from "./resource-view";
export { JournalView } from "./journal-view";
export { HelpView } from "./help-view";
