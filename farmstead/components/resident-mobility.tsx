import { cellCoordinates } from "../src/map-coordinates";
import { useState } from "react";
import type { Resident } from "../src/scenario-types";
import { mobileActor, effectiveMove } from "../src/mobility";
import { KitButton, type GameViewProps } from "./ui-kit";
interface ResidentMobilityProps extends GameViewProps {
    resident: Resident;
}
export function ResidentMobility({
    resident,
    state,
    scenario,
    onCommand,
}: ResidentMobilityProps) {
    const actor = mobileActor(state.mobility, resident.id);
    const [destination, setDestination] = useState(scenario.settlementTileId);
    const [mode, setMode] = useState<"local" | "hiking">("hiking");
    const position = actor.position;
    const currentTile =
        position.kind === "place"
            ? scenario.tiles.find((tile) => tile.id === position.placeId)
            : undefined;
    return (
        <section aria-label="Положение и движение">
            <p>
                ST {resident.attributes.ST} · DX {resident.attributes.DX} · IQ{" "}
                {resident.attributes.IQ} · HT {resident.attributes.HT}
            </p>
            <p>
                Move {actor.profile ? effectiveMove(actor.profile) : "—"} ·
                Basic Lift {actor.profile?.basicLiftKg.toFixed(2)} кг · нагрузка{" "}
                {actor.profile?.loadKg ?? 0} кг
            </p>
            <p>
                Положение:{" "}
                {position.kind === "place"
                    ? currentTile
                        ? cellCoordinates(currentTile)
                        : position.placeId
                    : position.kind === "transport"
                      ? `транспорт ${position.transportId}`
                      : `в пути · участок ${position.segmentIndex + 1} · ${position.progressMeters.toFixed(1)} м`}
            </p>
            <p>
                Пройдено {actor.travelledMeters.toFixed(1)} м · затрачено{" "}
                {actor.spentDays.toFixed(3)} суток
            </p>
            {position.kind === "place" && (
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        onCommand({
                            type: "move-actor",
                            actorId: actor.id,
                            destination,
                            mode,
                        });
                    }}
                >
                    <label>
                        Цель{" "}
                        <select
                            aria-label="Клетка назначения"
                            value={destination}
                            onChange={(event) =>
                                setDestination(event.target.value)
                            }
                        >
                            {scenario.tiles
                                .filter((tile) => tile.terrain !== "river")
                                .map((tile) => (
                                    <option key={tile.id} value={tile.id}>
                                        {cellCoordinates(tile)} · {tile.terrain}
                                    </option>
                                ))}
                        </select>
                    </label>
                    <label>
                        Движение{" "}
                        <select
                            aria-label="Способ движения"
                            value={mode}
                            onChange={(event) =>
                                setMode(event.target.value as typeof mode)
                            }
                        >
                            <option value="hiking">Переход с отдыхом</option>
                            <option value="local">Локальное движение</option>
                        </select>
                    </label>
                    <KitButton
                        type="submit"
                        disabled={destination === position.placeId}
                    >
                        Отправить
                    </KitButton>
                </form>
            )}
            {actor.journey && (
                <KitButton
                    onClick={() =>
                        onCommand({
                            type: "pause-journey",
                            actorId: actor.id,
                            paused: !actor.journey!.paused,
                        })
                    }
                >
                    {actor.journey.paused ? "Продолжить путь" : "Остановиться"}
                </KitButton>
            )}
            <p className="muted">
                Переход продвигается при ходе недели. Питание рассчитывается в
                начале суток по фактическому месту. Запасы клеток в пути
                недоступны. Переправы не поддерживаются.
            </p>
        </section>
    );
}
