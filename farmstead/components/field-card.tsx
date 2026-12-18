import { memo } from "react";
import type { FieldRow } from "../src/field-view-model";
import type { LocateCell } from "./cell-location";
import { cellCoordinates } from "../src/map-coordinates";
import { phaseNames } from "../src/field-phase-labels";
import { HECTARES_PER_ACRE } from "../src/land-units";
import { ProcessProgress } from "./process-progress";
import { SoilFertility } from "./soil-fertility";
import { tradeMassLabel } from "./trade-amount";
import { calendarWeekLabel } from "./calendar-label";
import { format } from "./format";
import { KitButton, Paper } from "./ui-kit";

interface FieldCardProps {
    row: FieldRow;
    grainId: string;
    onLocate: LocateCell;
}
export const FieldCard = memo(function FieldCard({
    row,
    grainId,
    onLocate,
}: FieldCardProps) {
    const { site, tile, plot, nutrients } = row;
    return (
        <Paper>
            <div className="row-between">
                <strong>
                    {site.name} · {cellCoordinates(tile)}
                </strong>
                <KitButton
                    icon={44}
                    aria-label={`Показать ${site.name} · ${cellCoordinates(tile)}`}
                    onClick={() =>
                        onLocate({ tile, tab: "Объекты", objectId: site.id })
                    }
                />
            </div>
            <p>
                {phaseNames[plot.phase]} · зерно{" "}
                {tradeMassLabel(grainId, plot.standingKg)}
            </p>
            <p>
                Посев:{" "}
                {plot.cohorts.length
                    ? plot.cohorts
                          .map(
                              (cohort) =>
                                  `${calendarWeekLabel(cohort.sownAtWeek!)}: ${format(cohort.areaHectares / HECTARES_PER_ACRE)} акр`,
                          )
                          .join(" · ")
                    : "—"}
            </p>
            <SoilFertility resources={nutrients} />
            <ProcessProgress label="Посев" process={plot.sowing} />
            <ProcessProgress label="Уборка" process={row.harvesting} />
        </Paper>
    );
});
