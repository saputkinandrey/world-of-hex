import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
    FarmsteadScenario,
    Household,
    Resident,
} from "../src/scenario-types";
import {
    KitButton,
    PageControls,
    Paper,
    useListCapacity,
    usePages,
} from "./ui-kit";
import { MeasuredList } from "./measured-list";
import { ResidentSprite } from "./resident-sprite";
import { residentProfessions } from "../src/resident-professions";

interface FamilyCardsProps {
    scenario: FarmsteadScenario;
    onSelectResident: (residentId: string) => void;
}
interface FamilyCardProps extends FamilyCardsProps {
    family: Household;
    residents: readonly Resident[];
    expanded: boolean;
    onToggle: () => void;
}
interface MemberRow {
    id: string;
    residents: readonly Resident[];
}
const MIN_MEMBER_WIDTH = 160;
const MEMBER_COLUMN_GAP = 8;

function FamilyCard({
    scenario,
    family,
    residents,
    expanded,
    onToggle,
    onSelectResident,
}: FamilyCardProps) {
    const roster = useRef<HTMLDivElement>(null);
    const [columns, setColumns] = useState(1);
    useLayoutEffect(() => {
        if (!expanded) return;
        const measure = () => {
            const next = Math.max(
                1,
                Math.floor(
                    (roster.current!.clientWidth + MEMBER_COLUMN_GAP) /
                        (MIN_MEMBER_WIDTH + MEMBER_COLUMN_GAP),
                ),
            );
            setColumns((previous) => (previous === next ? previous : next));
        };
        const observer = new ResizeObserver(measure);
        observer.observe(roster.current!);
        measure();
        return () => observer.disconnect();
    }, [expanded]);
    const rows = useMemo(() => {
        const result: MemberRow[] = [];
        for (let index = 0; index < residents.length; index += columns) {
            result.push({
                id: residents[index].id,
                residents: residents.slice(index, index + columns),
            });
        }
        return result;
    }, [residents, columns]);
    return (
        <Paper className={`family-card ${expanded ? "is-expanded" : ""}`}>
            <KitButton
                className="family-heading"
                aria-expanded={expanded}
                aria-label={`Состав: ${family.name}, ${residents.length} жителей`}
                aria-controls={`family-${family.id}`}
                onClick={onToggle}
            >
                <span>
                    <strong>
                        {family.name} · {residents.length} чел.
                    </strong>
                    <small>
                        {scenario.population
                            .filter((group) => family.members[group.id] > 0)
                            .map(
                                (group) =>
                                    `${group.ageBand.band}: ${family.members[group.id]}`,
                            )
                            .join(" · ")}
                    </small>
                </span>
                <span aria-hidden="true">{expanded ? "−" : "+"}</span>
            </KitButton>
            {expanded && (
                <div
                    className="family-roster"
                    ref={roster}
                    id={`family-${family.id}`}
                    role="region"
                    aria-label={`Состав: ${family.name}`}
                >
                    <MeasuredList
                        items={rows}
                        empty="В семье нет жителей."
                        renderItem={(row) => (
                            <div
                                className="family-members-row"
                                key={row.id}
                                style={{
                                    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                                    columnGap: MEMBER_COLUMN_GAP,
                                }}
                            >
                                {row.residents.map((resident) => (
                                    <KitButton
                                        className="family-member"
                                        aria-label={`Открыть жителя: ${resident.name}`}
                                        aria-haspopup="dialog"
                                        onClick={() =>
                                            onSelectResident(resident.id)
                                        }
                                        key={resident.id}
                                        data-resident={resident.id}
                                    >
                                        <ResidentSprite resident={resident} />
                                        <span className="family-member-details">
                                            <strong>{resident.name}</strong>
                                            <span>
                                                {
                                                    scenario.population.find(
                                                        (group) =>
                                                            group.id ===
                                                            resident.ageBandId,
                                                    )?.ageBand.band
                                                }
                                            </span>
                                            <span className="resident-profession">
                                                {resident.profession
                                                    ? residentProfessions[
                                                          resident.profession
                                                      ]
                                                    : "Без профессии"}
                                            </span>
                                        </span>
                                    </KitButton>
                                ))}
                            </div>
                        )}
                    />
                </div>
            )}
        </Paper>
    );
}

export function FamilyCards({ scenario, onSelectResident }: FamilyCardsProps) {
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const families = usePages(scenario.households, useListCapacity());
    const members = useMemo(() => {
        const grouped = new Map<string, Resident[]>();
        for (const family of scenario.households) grouped.set(family.id, []);
        for (const resident of scenario.residents)
            grouped.get(resident.householdId)!.push(resident);
        return grouped;
    }, [scenario.households, scenario.residents]);
    return (
        <div className="family-cards">
            <div className="family-list">
                {families.rows.map((family) => (
                    <FamilyCard
                        key={family.id}
                        scenario={scenario}
                        onSelectResident={onSelectResident}
                        family={family}
                        residents={members.get(family.id)!}
                        expanded={family.id === expandedId}
                        onToggle={() =>
                            setExpandedId(
                                family.id === expandedId ? null : family.id,
                            )
                        }
                    />
                ))}
            </div>
            <PageControls {...families} />
        </div>
    );
}
