import { useState } from "react";
import { WORK_TOLERANCE } from "@wohex/domain-data/economy";
import {
    cellInventory,
    resourceMassKg,
    resourceName,
} from "../src/cell-inventory";
import { materializeStock } from "../src/stock-lots";
import { containerLoad } from "../src/container-inventory";
import {
    orderInventoryOperation,
    type InventoryOperationRequest,
} from "../src/inventory-operations";
import { CLOTH_ID } from "../src/materials";
import { sackDefinition } from "../src/packing-profiles";
import type { MapTile } from "../src/scenario-types";
import {
    PageControls,
    Paper,
    KitButton,
    LocalTabs,
    usePages,
    type GameViewProps,
} from "./ui-kit";
import { TradeAmountControl } from "./trade-amount-control";
import { tradeStockLabel } from "./trade-amount";
import { format } from "./format";

interface ContainerInventoryProps
    extends Pick<GameViewProps, "state" | "scenario" | "onCommand"> {
    tile: MapTile;
}
export function ContainerInventory({
    tile,
    state,
    scenario,
    onCommand,
}: ContainerInventoryProps) {
    const cell = materializeStock(
        cellInventory(state.inventories, tile.id),
        tile.id,
    );
    const [selectedLot, setSelectedLot] = useState("");
    const [selectedContainer, setSelectedContainer] = useState("");
    const [massKg, setMassKg] = useState(0);
    const [destination, setDestination] = useState("");
    const [view, setView] = useState("Содержимое");
    const [parent, setParent] = useState("");
    const lot =
        cell.lots.find((entry) => entry.id === selectedLot) ?? cell.lots[0];
    const container =
        cell.containers.find((entry) => entry.id === selectedContainer) ??
        cell.containers[0];
    const pages = usePages(cell.lots, 1);
    const containers = usePages(cell.containers, 1);
    const quantity = lot ? massKg / resourceMassKg(lot.goodId) : 0;
    const request: InventoryOperationRequest | null =
        lot && (lot.containerId || container)
            ? {
                  action: lot.containerId ? "unpack" : "pack",
                  tileId: tile.id,
                  lotId: lot.id,
                  containerId: lot.containerId ?? container!.id,
                  quantity,
              }
            : null;
    const blocker = (operation: InventoryOperationRequest | null): string => {
        if (!operation) return "Выберите партию и тару";
        try {
            orderInventoryOperation(
                state.work,
                state.inventories,
                scenario,
                operation,
            );
            return "";
        } catch (error) {
            if (!(error instanceof Error)) throw error;
            return error.message;
        }
    };
    const reason = blocker(request);
    return (
        <>
            <LocalTabs
                values={["Содержимое", "Упаковка", "Перенос", "Пошив"]}
                selected={view}
                onSelect={setView}
            />
            {view === "Содержимое" && (
                <>
                    {containers.rows.map((entry) => {
                        const load = containerLoad(cell, entry.id);
                        return (
                            <Paper key={entry.id}>
                                <strong>
                                    {entry.definition.name} · {entry.id}
                                </strong>
                                <p>
                                    Собственная масса {format(load.tareMassKg)}{" "}
                                    кг; содержимое {format(load.contentsMassKg)}{" "}
                                    / {format(entry.definition.payloadKg)} кг;
                                    объём {format(load.contentsVolumeLitres)} /{" "}
                                    {format(entry.definition.capacityLitres)} л.
                                </p>
                                <p>
                                    Состояние:{" "}
                                    {entry.condition === "usable"
                                        ? "пригодна"
                                        : "повреждена"}
                                    .
                                </p>
                            </Paper>
                        );
                    })}
                    <PageControls {...containers} />
                    <h3>Партии</h3>
                    {pages.rows.map((entry) => (
                        <Paper key={entry.id}>
                            <strong>
                                {resourceName(entry.goodId)} ·{" "}
                                {tradeStockLabel(entry.goodId, entry.quantity)}
                            </strong>
                            <p>
                                {entry.containerId
                                    ? `В таре ${entry.containerId}`
                                    : "Вне тары"}
                                . Происхождение: {entry.originId}.
                            </p>
                            <p>
                                Зарезервировано:{" "}
                                {tradeStockLabel(
                                    entry.goodId,
                                    Object.values(entry.reservations).reduce(
                                        (sum, value) => sum + value,
                                        0,
                                    ),
                                )}
                                .
                            </p>
                        </Paper>
                    ))}
                    <PageControls {...pages} />
                </>
            )}
            {view === "Упаковка" && (
                <>
                    <p>
                        Содержимое тары недоступно для расхода до извлечения.
                        Работа выполняется общей очередью.
                    </p>
                    <Paper className="kit-form">
                        <label>
                            Партия
                            <select
                                aria-label="Партия для упаковки"
                                value={lot?.id ?? ""}
                                onChange={(event) => {
                                    setSelectedLot(event.target.value);
                                    setMassKg(0);
                                }}
                            >
                                {cell.lots.map((entry) => (
                                    <option key={entry.id} value={entry.id}>
                                        {resourceName(entry.goodId)} ·{" "}
                                        {entry.id}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Тара
                            <select
                                aria-label="Тара для упаковки"
                                value={container?.id ?? ""}
                                onChange={(event) =>
                                    setSelectedContainer(event.target.value)
                                }
                            >
                                {cell.containers.map((entry) => (
                                    <option key={entry.id} value={entry.id}>
                                        {entry.definition.name} · {entry.id}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {lot && (
                            <TradeAmountControl
                                key={lot.id}
                                goodId={lot.goodId}
                                label="Порция"
                                valueKg={massKg}
                                maxKg={
                                    lot.quantity * resourceMassKg(lot.goodId)
                                }
                                onChangeKg={setMassKg}
                                allowAll
                            />
                        )}
                        <p className="muted">
                            {reason ||
                                "Порция изменит местонахождение после выполнения труда."}
                        </p>
                        <KitButton
                            disabled={!!reason}
                            onClick={() =>
                                request &&
                                onCommand({ type: "order-inventory", request })
                            }
                        >
                            {lot?.containerId
                                ? "Заказать извлечение"
                                : "Заказать упаковку"}
                        </KitButton>
                        <div className="row-between">
                            <KitButton
                                disabled={
                                    !lot ||
                                    quantity <= 0 ||
                                    quantity >
                                        (lot?.quantity ?? 0) + WORK_TOLERANCE
                                }
                                onClick={() =>
                                    lot &&
                                    onCommand({
                                        type: "reserve-lot",
                                        tileId: tile.id,
                                        lotId: lot.id,
                                        owner: "player",
                                        quantity,
                                    })
                                }
                            >
                                Зарезервировать порцию
                            </KitButton>
                            <KitButton
                                disabled={!lot?.reservations.player}
                                onClick={() =>
                                    lot &&
                                    onCommand({
                                        type: "reserve-lot",
                                        tileId: tile.id,
                                        lotId: lot.id,
                                        owner: "player",
                                        quantity: 0,
                                    })
                                }
                            >
                                Снять резерв
                            </KitButton>
                        </div>
                    </Paper>
                </>
            )}
            {view === "Перенос" && (
                <>
                    <Paper className="kit-form">
                        <label>
                            Тара
                            <select
                                value={container?.id ?? ""}
                                onChange={(event) =>
                                    setSelectedContainer(event.target.value)
                                }
                            >
                                {cell.containers.map((entry) => (
                                    <option key={entry.id} value={entry.id}>
                                        {entry.definition.name} · {entry.id}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Куда перенести тару
                            <select
                                aria-label="Назначение тары"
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
                                        </option>
                                    ))}
                            </select>
                        </label>
                        <KitButton
                            disabled={!container || !destination}
                            onClick={() =>
                                container &&
                                onCommand({
                                    type: "order-inventory",
                                    request: {
                                        action: "move",
                                        tileId: tile.id,
                                        toTileId: destination,
                                        containerId: container.id,
                                    },
                                })
                            }
                        >
                            Заказать перенос тары
                        </KitButton>
                        <label>
                            Разместить внутри
                            <select
                                value={parent}
                                onChange={(event) =>
                                    setParent(event.target.value)
                                }
                            >
                                <option value="">Вне тары</option>
                                {cell.containers
                                    .filter(
                                        (entry) => entry.id !== container?.id,
                                    )
                                    .map((entry) => (
                                        <option key={entry.id} value={entry.id}>
                                            {entry.definition.name} · {entry.id}
                                        </option>
                                    ))}
                            </select>
                        </label>
                        <KitButton
                            disabled={
                                !container ||
                                container.parentId === (parent || null)
                            }
                            onClick={() =>
                                container &&
                                onCommand({
                                    type: "order-inventory",
                                    request: {
                                        action: "nest",
                                        tileId: tile.id,
                                        containerId: container.id,
                                        parentId: parent || null,
                                    },
                                })
                            }
                        >
                            Заказать размещение тары
                        </KitButton>
                    </Paper>
                </>
            )}
            {view === "Пошив" && (
                <Paper className="kit-form">
                    <p>
                        Пошив:{" "}
                        {tradeStockLabel(CLOTH_ID, sackDefinition.tareMassKg)}{" "}
                        подготовленной ткани → один мешок. Нитки шва входят в
                        массу ткани; это замкнутое допущение прототипа.
                    </p>
                    <KitButton
                        onClick={() =>
                            onCommand({
                                type: "order-inventory",
                                request: { action: "sew", tileId: tile.id },
                            })
                        }
                    >
                        Заказать пошив мешка
                    </KitButton>
                </Paper>
            )}
        </>
    );
}
