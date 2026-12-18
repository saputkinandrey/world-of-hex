import { MeasuredList } from "./measured-list";
import { useMemo, useState } from "react";
import { resourceIndex } from "../src/resource-index";
import { resourceName } from "../src/cell-inventory";
import { cellCoordinates } from "../src/map-coordinates";
import {
    resourceSources,
    resourceStocks,
    type ResourceRow,
} from "../src/resource-view-model";
import { resourceAmountLabel } from "./resource-amount";
import { ResourceLabel } from "./resource-label";
import { format } from "./format";
import { KitButton, LocalTabs, Paper } from "./ui-kit";
import type { LocatedViewProps } from "./cell-location";

export function ResourceView({ scenario, state, onLocate }: LocatedViewProps) {
    const [tab, setTab] = useState("Запасы");
    const index = resourceIndex(state.inventories);
    const tiles = useMemo(
        () => new Map(scenario.tiles.map((tile) => [tile.id, tile])),
        [scenario.tiles],
    );
    const stored = useMemo(
        () => resourceStocks(tiles, index.stored),
        [tiles, index.stored],
    );
    const natural = useMemo(
        () => resourceSources(scenario, index.natural),
        [scenario.tiles, index.natural],
    );
    const isStocks = tab === "Запасы";
    const rows: readonly ResourceRow[] = isStocks ? stored : natural;
    return (
        <>
            <LocalTabs
                values={["Запасы", "Источники"]}
                selected={tab}
                onSelect={setTab}
            />
            <p className="kit-caption">
                Все запасы находятся в клетках. Для доставки задайте резервацию
                в клетке назначения.
            </p>
            <MeasuredList
                key={tab}
                items={rows}
                empty={isStocks ? "Запасов нет." : "Источников ресурсов нет."}
                renderItem={(line) => (
                    <Paper key={line.id}>
                        <div className="row-between">
                            <div>
                                <h3>
                                    <ResourceLabel id={line.resourceId}>
                                        {resourceName(line.resourceId)}
                                    </ResourceLabel>
                                </h3>
                                <p>
                                    Клетка {cellCoordinates(line.tile)} ·{" "}
                                    {resourceAmountLabel(
                                        line.resourceId,
                                        line.quantity,
                                    )}
                                </p>
                                {line.kind === "source" &&
                                    line.recoveries.map((recovery) => (
                                        <p key={recovery.goodId}>
                                            Выход:{" "}
                                            {resourceName(recovery.goodId)} ·{" "}
                                            {format(recovery.share * 100)}%
                                        </p>
                                    ))}
                                {line.kind === "source" && line.exchange && (
                                    <p>
                                        Приток:{" "}
                                        {resourceAmountLabel(
                                            line.resourceId,
                                            line.exchange.inflowPerWeek,
                                        )}
                                        /нед. · номинальный отток:{" "}
                                        {resourceAmountLabel(
                                            line.resourceId,
                                            line.exchange.nominalOutflowPerWeek,
                                        )}
                                        /нед.
                                    </p>
                                )}
                            </div>
                            <KitButton
                                icon={44}
                                aria-label={`Показать ${isStocks ? "запас" : "источник"} ${cellCoordinates(line.tile)}`}
                                onClick={() =>
                                    onLocate({
                                        tile: line.tile,
                                        tab: isStocks ? "Запасы" : "Участок",
                                    })
                                }
                            />
                        </div>
                    </Paper>
                )}
            />
        </>
    );
}
