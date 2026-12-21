import { movableEntities } from "../src/physical-entities";
import { useState } from "react";
import type { FarmsteadScenario, MapTile } from "../src/scenario-types";
import type { FarmsteadCommand, FarmsteadState } from "../src/simulation";
import {
    cellInventory,
    resourceMassKg,
    resourceName,
    resourceQuantity,
} from "../src/cell-inventory";
import { TIMBER_ID } from "../src/materials";
import { format } from "./format";

interface StockReservationsProps {
    scenario: FarmsteadScenario;
    tile: MapTile;
    state: FarmsteadState;
    onCommand: (command: FarmsteadCommand) => void;
}
export function StockReservations({
    scenario,
    tile,
    state,
    onCommand,
}: StockReservationsProps) {
    const [goodId, setGoodId] = useState<string>(TIMBER_ID);
    const [target, setTarget] = useState("");
    const goods = movableEntities.map((entity) => entity.id);
    const local = cellInventory(state.inventories, tile.id);
    const reservations = state.reservations.filter(
        (reservation) => reservation.tileId === tile.id,
    );
    const quantity = Number(target);
    if (tile.terrain === "river") return null;
    return (
        <div className="stock-reservations">
            <h3>Целевые резервации склада</h3>
            <p className="muted">
                Запас, который нужно поддерживать в этой клетке. Пополнение
                выполняется по востребованию, перед низким приоритетом.
            </p>
            {reservations.map((reservation) => (
                <p key={reservation.id}>
                    {resourceName(reservation.goodId)}:{" "}
                    {format(
                        resourceQuantity(local, reservation.goodId) *
                            resourceMassKg(reservation.goodId),
                    )}{" "}
                    /{" "}
                    {format(
                        reservation.quantity *
                            resourceMassKg(reservation.goodId),
                    )}{" "}
                    кг{" "}
                    <button
                        className="button button-secondary"
                        onClick={() => {
                            setGoodId(reservation.goodId);
                            setTarget(
                                String(
                                    reservation.quantity *
                                        resourceMassKg(reservation.goodId),
                                ),
                            );
                        }}
                    >
                        Изменить
                    </button>{" "}
                    <button
                        className="button button-secondary"
                        onClick={() =>
                            onCommand({
                                type: "set-stock-reservation",
                                request: {
                                    tileId: tile.id,
                                    goodId: reservation.goodId,
                                    quantity: 0,
                                },
                            })
                        }
                    >
                        Удалить
                    </button>
                </p>
            ))}
            <details>
                <summary>Задать целевой запас</summary>
                <label>
                    Ресурс
                    <select
                        aria-label="Ресурс резервации"
                        value={goodId}
                        onChange={(event) => setGoodId(event.target.value)}
                    >
                        {goods.map((id) => (
                            <option key={id} value={id}>
                                {resourceName(id)}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    Поддерживать, кг
                    <input
                        aria-label="Целевой запас резервации, кг"
                        type="number"
                        min="0"
                        value={target}
                        onChange={(event) => setTarget(event.target.value)}
                    />
                </label>
                <button
                    className="button button-primary"
                    disabled={
                        target === "" ||
                        !Number.isFinite(quantity) ||
                        quantity < 0
                    }
                    onClick={() =>
                        onCommand({
                            type: "set-stock-reservation",
                            request: {
                                tileId: tile.id,
                                goodId,
                                quantity: quantity / resourceMassKg(goodId),
                            },
                        })
                    }
                >
                    Сохранить резервацию
                </button>
            </details>
        </div>
    );
}
