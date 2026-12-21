import { ResidentMobility } from "./resident-mobility";
import type { Resident } from "../src/scenario-types";
import { residentProfessions } from "../src/resident-professions";
import { KitDialog, Paper, type GameViewProps } from "./ui-kit";
import { ResidentSprite } from "./resident-sprite";
import { Nutrition } from "./nutrition-summary";
import { ResidentRationEditor } from "./resident-ration-editor";
interface ResidentCardProps extends GameViewProps {
    resident: Resident;
    onClose: () => void;
}
export function ResidentCard(props: ResidentCardProps) {
    const { resident, scenario, forecast, onClose } = props;
    const nutrition = forecast.residents.find(
        (entry) => entry.residentId === resident.id,
    )?.days[0];
    if (!nutrition)
        throw new Error(
            `Missing daily nutrition report for resident ${resident.id}`,
        );
    const family = scenario.households.find(
        (entry) => entry.id === resident.householdId,
    );
    const profile = scenario.population.find(
        (entry) => entry.id === resident.ageBandId,
    );
    if (!family)
        throw new Error(`Missing household for resident ${resident.id}`);
    if (!profile)
        throw new Error(`Missing age profile for resident ${resident.id}`);
    const age = profile.ageBand.band;
    return (
        <KitDialog
            title={`${resident.name} · ${family.name}`}
            onClose={onClose}
        >
            <div className="resident-card-identity">
                <ResidentSprite resident={resident} />
                <span>
                    {resident.age !== undefined ? `${resident.age} лет` : age} ·{" "}
                    {resident.profession
                        ? residentProfessions[resident.profession]
                        : "Без профессии"}
                </span>
            </div>
            {resident.relationship && (
                <p>
                    {resident.relationship} · {resident.occupation}
                </p>
            )}
            {props.commandError && (
                <Paper className="dialog-error">
                    <p role="alert" title={props.commandError.stack}>
                        {props.commandError.message}
                    </p>
                </Paper>
            )}
            <div className="kit-dialog-body">
                <ResidentMobility {...props} resident={resident} />
                <div className="resident-card-nutrition">
                    <p className="kit-caption">Суточное питание</p>
                    <Nutrition report={nutrition} />
                </div>
                <ResidentRationEditor
                    {...props}
                    residentId={resident.id}
                    day={nutrition}
                />
            </div>
        </KitDialog>
    );
}
