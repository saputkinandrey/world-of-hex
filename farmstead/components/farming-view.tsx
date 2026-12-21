import { useMemo, useState } from "react";
import { getFieldPlan, fieldStartBlocker } from "../src/agriculture";
import { fieldRows } from "../src/field-view-model";
import { resourceIndex } from "../src/resource-index";
import { HECTARES_PER_ACRE } from "../src/land-units";
import { fieldDevelopment } from "../src/field-development-profile";
import { barleyFertilityProfile } from "../src/crop-biology";
import { FieldCard } from "./field-card";
import { ExplainedAction } from "./explained-action";
import { TradeAmount, tradeMassLabel } from "./trade-amount";
import { soilChannelLabel } from "./soil-fertility";
import { MeasuredList } from "./measured-list";
import { LocalTabs, Paper } from "./ui-kit";
import { format } from "./format";
import type { LocatedViewProps } from "./cell-location";

export function FarmingView({
    scenario,
    state,
    forecast,
    onCommand,
    onLocate,
}: LocatedViewProps) {
    const [tab, setTab] = useState("Поля");
    const plan = useMemo(
        () => getFieldPlan(scenario),
        [
            scenario.population,
            scenario.residents,
            scenario.fields,
            scenario.crop,
            scenario.cropSeason,
            scenario.grainPlanning,
        ],
    );
    const natural = resourceIndex(state.inventories).natural;
    const rows = useMemo(
        () =>
            fieldRows({
                definitions: scenario.fields,
                plots: state.fields.plots,
                sites: state.sites,
                tiles: scenario.tiles,
                natural,
            }),
        [
            scenario.fields,
            state.fields.plots,
            state.sites,
            scenario.tiles,
            natural,
        ],
    );
    const actions = useMemo(
        () => ({
            sowing: fieldStartBlocker(state, scenario, "sowing"),
            harvest: fieldStartBlocker(state, scenario, "harvesting"),
        }),
        [
            state.fields,
            state.territory,
            state.elapsedDays,
            scenario.crop,
            scenario.cropSeason,
        ],
    );
    return (
        <>
            <LocalTabs
                values={["Поля", "План"]}
                selected={tab}
                onSelect={setTab}
            />
            <div className="kit-stats">
                <Paper>
                    <strong>
                        {format(plan.areaHectares / HECTARES_PER_ACRE)}
                    </strong>
                    <span>акров пашни</span>
                </Paper>
                <Paper>
                    <TradeAmount
                        goodId={scenario.crop.goodId}
                        massKg={forecast.harvestedKg}
                    />
                    <span>сбор на следующий ход</span>
                </Paper>
                <Paper>
                    <TradeAmount
                        goodId={scenario.crop.goodId}
                        massKg={forecast.seedConsumedKg}
                    />
                    <span>семена на следующий ход</span>
                </Paper>
            </div>
            {tab === "Поля" ? (
                <>
                    <div className="kit-action-row">
                        <ExplainedAction
                            primary
                            icon={77}
                            reason={actions.sowing}
                            onClick={() => onCommand({ type: "start-sowing" })}
                        >
                            Начать посев
                        </ExplainedAction>
                        <ExplainedAction
                            icon={26}
                            reason={actions.harvest}
                            onClick={() => onCommand({ type: "start-harvest" })}
                        >
                            Начать сбор
                        </ExplainedAction>
                    </div>
                    <MeasuredList
                        items={rows}
                        empty={
                            <>
                                Полей нет. Выберите луг на карте и постройте
                                поле на {fieldDevelopment.areaAcres} акр.
                            </>
                        }
                        renderItem={(row) => (
                            <FieldCard
                                key={row.site.id}
                                row={row}
                                grainId={scenario.crop.goodId}
                                onLocate={onLocate}
                            />
                        )}
                    />
                </>
            ) : (
                <div className="kit-list">
                    <Paper>
                        <h3>Годовая потребность</h3>
                        <p>
                            {tradeMassLabel(
                                scenario.crop.goodId,
                                plan.annualNeedKg,
                            )}{" "}
                            · цель ×{scenario.grainPlanning.surplusMultiplier}:{" "}
                            {tradeMassLabel(
                                scenario.crop.goodId,
                                plan.targetKg,
                            )}
                        </p>
                        <p>
                            Требуется{" "}
                            {format(
                                plan.requiredAreaHectares / HECTARES_PER_ACRE,
                            )}{" "}
                            акров.
                        </p>
                    </Paper>
                    <Paper>
                        <h3>Сезон и работа</h3>
                        <p>
                            Рост: недели {scenario.cropSeason.firstWeek}–
                            {scenario.cropSeason.lastWeek}. Один урожай в год.
                        </p>
                        <p>
                            При достаточном труде: посев —{" "}
                            {scenario.crop.phases.sowingWeeks} нед., рост —{" "}
                            {scenario.crop.phases.growingWeeks}, сбор — от{" "}
                            {scenario.crop.phases.harvestingWeeks}. На модуль в{" "}
                            {fieldDevelopment.areaAcres} акр:{" "}
                            {format(
                                fieldDevelopment.areaAcres *
                                    HECTARES_PER_ACRE *
                                    scenario.crop.sowingPersonDaysPerHectare,
                            )}{" "}
                            трудодня посева и{" "}
                            {format(
                                fieldDevelopment.areaAcres *
                                    HECTARES_PER_ACRE *
                                    scenario.crop
                                        .harvestingPersonDaysPerHectare,
                            )}{" "}
                            уборки.
                        </p>
                    </Paper>
                    <Paper>
                        <h3>Плодородие</h3>
                        <p>
                            Профиль питания культуры:{" "}
                            {barleyFertilityProfile.nutrients
                                .filter((nutrient) => nutrient.required > 0)
                                .map(
                                    (nutrient) =>
                                        `${soilChannelLabel(nutrient.id)} — ${format(nutrient.required)}%`,
                                )
                                .join(" · ")}
                            .
                        </p>
                        <p>
                            Расход зависит от засеянной площади. Дефицит
                            уменьшает урожай. Пар восстанавливает почву.
                        </p>
                    </Paper>
                </div>
            )}
        </>
    );
}
