import { formatPersonDays } from "./format";
import { ResourceLabel } from "./resource-label";
import { BuildingArt } from "./building-art";
import { MeasuredList } from "./measured-list";
import { KitButton, Paper } from "./ui-kit";
import { format } from "./format";

export interface ConstructionMaterial {
    id: string;
    label: string;
}

export interface ConstructionOption {
    id: string;
    name: string;
    purpose: string;
    area: string | null;
    materials: readonly ConstructionMaterial[];
    personDays: number;
    blockedReason: string | null;
}
interface ConstructionCatalogueProps {
    entries: readonly ConstructionOption[];
    onEstimate: (id: string) => void;
    onBuild: (id: string) => void;
}
interface ChoiceProps {
    entry: ConstructionOption;
    onEstimate: (id: string) => void;
    onBuild: (id: string) => void;
}
function ConstructionChoice({ entry, onEstimate, onBuild }: ChoiceProps) {
    return (
        <Paper className="building-choice">
            <div className="building-choice-info">
                <h3 className="building-title">
                    <BuildingArt artId={entry.id} />
                    {entry.name}
                </h3>
                <p>
                    {entry.area && <>{entry.area} · </>}
                    {entry.purpose}
                </p>
                <p>
                    {entry.materials.map((material) => (
                        <span key={material.id}>
                            <ResourceLabel id={material.id}>
                                {material.label}
                            </ResourceLabel>
                            {" · "}
                        </span>
                    ))}
                    {formatPersonDays(entry.personDays)} трудодней
                </p>
            </div>
            <div className="building-choice-actions">
                <KitButton
                    icon={83}
                    onClick={() => onEstimate(entry.id)}
                    aria-label={`Смета: ${entry.name}`}
                >
                    Смета
                </KitButton>
                <KitButton
                    primary
                    disabled={entry.blockedReason !== null}
                    title={entry.blockedReason ?? ""}
                    onClick={() => onBuild(entry.id)}
                    aria-label={`Построить: ${entry.name}`}
                >
                    Построить
                </KitButton>
            </div>
        </Paper>
    );
}

export function ConstructionCatalogue({
    entries,
    onEstimate,
    onBuild,
}: ConstructionCatalogueProps) {
    return (
        <MeasuredList
            items={entries}
            className="catalogue-viewport"
            empty="Доступных чертежей нет."
            renderItem={(entry) => (
                <ConstructionChoice
                    key={entry.id}
                    entry={entry}
                    onEstimate={onEstimate}
                    onBuild={onBuild}
                />
            )}
        />
    );
}
