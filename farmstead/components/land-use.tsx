import type { MapTile } from "../src/scenario-types";
import type { FarmsteadCommand, FarmsteadState } from "../src/simulation";
import { format } from "./format";

interface LandUseProps {
    tile: MapTile;
    state: FarmsteadState;
    onCommand: (command: FarmsteadCommand) => void;
}
export function LandUse({ tile, state, onCommand }: LandUseProps) {
    const project = state.construction.projects.find(
        (entry) =>
            entry.tileId === tile.id &&
            entry.blueprintId === "field-acre" &&
            !entry.cancelled &&
            entry.completedAtWeek === null,
    );
    const field = state.territory.fields.find(
        (entry) => entry.tileId === tile.id,
    );
    return (
        <div className="land-use">
            <h3>Использование земли</h3>
            {project && (
                <div className="construction-project">
                    <strong>{project.name}</strong>
                    <progress
                        aria-label="Готовность поля"
                        max={project.assembly.requiredPersonDays}
                        value={project.assembly.completedPersonDays}
                    />
                    <p className="muted">
                        {format(project.assembly.completedPersonDays)} /{" "}
                        {format(project.assembly.requiredPersonDays)} трудодней.
                        До завершения местность остаётся лугом.
                    </p>
                </div>
            )}
            {(field || project) && (
                <>
                    <button
                        className="button button-secondary"
                        onClick={() =>
                            onCommand({
                                type: "return-meadow",
                                tileId: tile.id,
                            })
                        }
                    >
                        {project
                            ? "Отменить обустройство поля"
                            : "Вернуть поле в луг"}
                    </button>
                    <p className="muted">
                        Сразу, без трудозатрат. Посев и связанные полевые
                        задания будут удалены; запасы в клетке сохранятся.
                    </p>
                </>
            )}
            {tile.terrain === "forest" && (
                <p className="muted">
                    После исчерпания древесины клетка станет лугом, на котором
                    можно обустроить поле.
                </p>
            )}
        </div>
    );
}
