import type { JournalEvent } from "../src/journal-events";
import type { FarmsteadScenario } from "../src/scenario-types";
import type { WorkKind } from "../src/work-jobs";
import { cellCoordinates } from "../src/map-coordinates";
import { resourceName } from "../src/cell-inventory";
import { resourceAmountLabel } from "./resource-amount";
import { formatPersonDays } from "./format";

const workLabels: Record<WorkKind, string> = {
    inventory: "Инвентарь и тара",
    production: "Производство",
    construction: "Строительство",
    field: "Полевые работы",
    hauling: "Доставка",
};
interface JournalEventProps {
    event: JournalEvent;
    scenario: FarmsteadScenario;
}
export function JournalEventContent({ event, scenario }: JournalEventProps) {
    const coordinates = (id: string): string => {
        const tile = scenario.tiles.find((entry) => entry.id === id);
        if (!tile) throw new Error("Journal references missing cell: " + id);
        return cellCoordinates(tile);
    };
    if (event.kind === "message")
        return (
            <>
                {event.tileId && <>Клетка {coordinates(event.tileId)}: </>}
                {event.message}
            </>
        );
    if (event.kind === "process")
        return (
            <>
                <h3>{event.label}</h3>
                <p>
                    Клетки:{" "}
                    {[...new Set(event.movements.map((entry) => entry.tileId))]
                        .map(coordinates)
                        .join(", ")}
                </p>
                <ResourceMovementSummary movements={event.movements} />
            </>
        );
    return (
        <>
            <h3>
                {workLabels[event.workKind]}
                {event.subject && <> · {event.subject}</>}
            </h3>
            <p>
                {event.fromTileId && <>{coordinates(event.fromTileId)} → </>}
                Клетка {coordinates(event.tileId)}
                {" · "}
                {formatPersonDays(event.personDays)} трудодня
                {!!event.travelPersonDays && (
                    <>
                        {" "}
                        · дорога {formatPersonDays(event.travelPersonDays)}{" "}
                        трудодня
                    </>
                )}
                {event.completed && " · завершено"}
            </p>
            <ResourceMovementSummary movements={event.movements} />
        </>
    );
}
import type { ResourceMovement } from "../src/inventory-observation";
interface ResourceMovementSummaryProps {
    movements: readonly ResourceMovement[];
}
function ResourceMovementSummary({
    movements: entries,
}: ResourceMovementSummaryProps) {
    return (
        <>
            {(["input", "output"] as const).map((direction) => {
                const movements = entries.filter(
                    (entry) => entry.direction === direction,
                );
                return (
                    movements.length > 0 && (
                        <p key={direction}>
                            {direction === "input" ? "Списано" : "Поступило"}:{" "}
                            {movements
                                .map(
                                    (entry) =>
                                        `${resourceName(entry.resourceId)} — ${resourceAmountLabel(entry.resourceId, entry.quantity)}`,
                                )
                                .join("; ")}
                            .
                        </p>
                    )
                );
            })}
        </>
    );
}
