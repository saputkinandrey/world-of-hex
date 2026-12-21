import { useState } from "react";
import type { SettlementSite } from "../src/scenario-types";
import type { FarmsteadCommand } from "../src/simulation";
import { currentWeekOfYear } from "../src/agriculture";
import { housingIsAvailable } from "../src/site-capabilities";
import { BuildingArt } from "./building-art";
import { siteArea, sitePurpose } from "./site-description";
import { format } from "./format";
import { KitButton, Paper } from "./ui-kit";
interface SiteCardProps {
    initialExpanded?: boolean;
    site: SettlementSite;
    elapsedDays: number;
    onCommand: (command: FarmsteadCommand) => void;
    onOpenStocks: () => void;
}
export function SiteCard({
    site,
    elapsedDays,
    onCommand,
    onOpenStocks,
    initialExpanded = false,
}: SiteCardProps) {
    const [expanded, setExpanded] = useState(initialExpanded);
    const { capabilities } = site;
    const season = capabilities.housingSeason;
    const storage = capabilities.foodStorage;
    return (
        <Paper>
            <KitButton
                aria-label={`Объект: ${site.name}`}
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
            >
                <span className="building-title">
                    <BuildingArt artId={site.artId} />
                    {site.name}
                </span>
            </KitButton>
            <p>
                {sitePurpose(capabilities)}
                {site.areaSquareMeters > 0 &&
                    ` · ${siteArea(capabilities, site.areaSquareMeters)}`}
            </p>
            {expanded && (
                <>
                    {capabilities.housingCapacity !== undefined && (
                        <p>
                            Жильё: {capabilities.housingCapacity} мест ·{" "}
                            {housingIsAvailable(
                                capabilities,
                                currentWeekOfYear(elapsedDays),
                            )
                                ? "доступно"
                                : "недоступно в текущем сезоне"}
                            .
                            {season &&
                                ` Недели ${season.firstWeek}–${season.lastWeek}.`}
                        </p>
                    )}
                    {storage && (
                        <>
                            <p>
                                Хранилище: {format(storage.capacityKg)} кг.
                                Порча: {format(storage.monthlyLossRate * 100)}%
                                за месяц.
                            </p>
                            <KitButton icon={7} onClick={onOpenStocks}>
                                Запасы клетки
                            </KitButton>
                        </>
                    )}
                </>
            )}
            {capabilities.cultivatedAreaHectares !== undefined && (
                <KitButton
                    icon={76}
                    aria-label={`Упразднить: ${site.name}`}
                    onClick={() =>
                        onCommand({ type: "remove-field", fieldId: site.id })
                    }
                >
                    Упразднить поле
                </KitButton>
            )}
        </Paper>
    );
}
