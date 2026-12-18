import { physicalEntity } from "../src/physical-entities";
import { useState } from "react";
import type { FarmsteadScenario, MapTile } from "../src/scenario-types";
import type { FarmsteadCommand, FarmsteadState } from "../src/simulation";
import {
    cellInventory,
    resourceMassKg,
    resourceName,
} from "../src/cell-inventory";
import { createHaulOrder } from "../src/hauling";
import { StockReservations } from "./stock-reservations";
import { format } from "./format";

interface CellStocksProps {
    scenario: FarmsteadScenario;
    tile: MapTile;
    state: FarmsteadState;
    onCommand: (command: FarmsteadCommand) => void;
}
export function CellStocks({
    scenario,
    tile,
    state,
    onCommand,
}: CellStocksProps) {
    const local = cellInventory(state.inventories, tile.id);
    const resources = Object.entries({
        ...local.food,
        ...local.materials,
    }).filter(([, quantity]) => quantity! > 0);
    const [selectedGood, setSelectedGood] = useState("");
    const [destination, setDestination] = useState(
        scenario.settlementTileId === tile.id ? "" : scenario.settlementTileId,
    );
    const [mass, setMass] = useState("");
    const goodId = resources.some(([id]) => id === selectedGood)
        ? selectedGood
        : (resources[0]?.[0] ?? "");
    const request = {
        fromTileId: tile.id,
        toTileId: destination,
        goodId,
        quantity: goodId ? Number(mass) / resourceMassKg(goodId) : 0,
    };
    let reason = "";
    let personDays = 0;
    try {
        if (!goodId) reason = "В клетке нет запасов для переноса.";
        else
            personDays = createHaulOrder(request, scenario, 0).work
                .requiredPersonDays;
    } catch (error) {
        reason = error instanceof Error ? error.message : String(error);
    }
    return (
        <div className="cell-stocks">
            <h3>Запасы в этой клетке</h3>
            {resources.length === 0 ? (
                <p className="muted">Запасов нет.</p>
            ) : (
                <ul>
                    {resources.map(([id, quantity]) => (
                        <li key={id}>
                            {resourceName(id)}:{" "}
                            {format(quantity! * resourceMassKg(id))} кг
                        </li>
                    ))}
                </ul>
            )}
            <details>
                <summary>Ресурсы на месте</summary>
                <ul>
                    {Object.entries(local.naturalResources)
                        .filter(([, quantity]) => quantity! > 0)
                        .map(([id, quantity]) => {
                            const entity = physicalEntity(id);
                            return (
                                <li key={id}>
                                    {entity.name}:{" "}
                                    {format(
                                        quantity! * (entity.unitMassKg ?? 1),
                                    )}{" "}
                                    {entity.unitLabel ??
                                        (entity.unitMassKg === null
                                            ? "м²"
                                            : "кг")}
                                </li>
                            );
                        })}
                </ul>
            </details>
            <StockReservations
                scenario={scenario}
                tile={tile}
                state={state}
                onCommand={onCommand}
            />
            {resources.length > 0 && (
                <details>
                    <summary>Перенести в другую клетку</summary>
                    <label>
                        Ресурс
                        <select
                            aria-label="Ресурс для переноса"
                            value={goodId}
                            onChange={(event) =>
                                setSelectedGood(event.target.value)
                            }
                        >
                            {resources.map(([id]) => (
                                <option key={id} value={id}>
                                    {resourceName(id)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Куда
                        <select
                            aria-label="Клетка назначения"
                            value={destination}
                            onChange={(event) =>
                                setDestination(event.target.value)
                            }
                        >
                            <option value="">Выберите клетку</option>
                            {scenario.tiles
                                .filter(
                                    (entry) =>
                                        entry.id !== tile.id &&
                                        entry.terrain !== "river",
                                )
                                .map((entry) => (
                                    <option key={entry.id} value={entry.id}>
                                        {entry.x + 1}:{entry.y + 1}
                                        {entry.id === scenario.settlementTileId
                                            ? " · лагерь"
                                            : state.construction.projects.some(
                                                    (project) =>
                                                        project.tileId ===
                                                            entry.id &&
                                                        project.completedAtWeek ===
                                                            null &&
                                                        !project.cancelled,
                                                )
                                              ? " · стройплощадка"
                                              : ""}
                                    </option>
                                ))}
                        </select>
                    </label>
                    <label>
                        Масса, кг
                        <input
                            type="number"
                            min="0"
                            step="any"
                            aria-label="Масса для переноса, кг"
                            value={mass}
                            onChange={(event) => setMass(event.target.value)}
                        />
                    </label>
                    <p className="muted">
                        {reason ||
                            `Требуется ${format(personDays)} трудодней. При нехватке груза заказ ждёт пополнения.`}
                    </p>
                    <button
                        className="button button-primary"
                        disabled={!!reason}
                        onClick={() =>
                            onCommand({ type: "order-haul", request })
                        }
                    >
                        Заказать перенос
                    </button>
                    <p className="muted">
                        Доставку выполняют работники из общей очереди. Питание
                        из доставленных запасов доступно со следующего хода.
                    </p>
                </details>
            )}
        </div>
    );
}
