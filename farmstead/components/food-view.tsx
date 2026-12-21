import { useMemo, useState } from "react";
import { foodInventoryForecast } from "../src/inventory-forecast";
import { reportPeriodLabel } from "./calendar-label";
import { Nutrition } from "./nutrition-summary";
import { TradeAmount, TradeAmountGroup, tradeMassLabel } from "./trade-amount";
import { ResourceLabel } from "./resource-label";
import { MeasuredList } from "./measured-list";
import {
    LocalTabs,
    Paper,
    PageControls,
    usePagination,
    type GameViewProps,
} from "./ui-kit";
export function FoodView({ scenario, state, forecast }: GameViewProps) {
    const [tab, setTab] = useState("Запасы");
    const inventory = useMemo(
        () => foodInventoryForecast({ scenario, state, forecast }),
        [
            scenario.crop.goodId,
            scenario.settlementTileId,
            state.inventories,
            state.diets,
            state.reservations,
            forecast,
        ],
    );
    const needs = usePagination(1);
    return (
        <>
            <LocalTabs
                values={["Запасы", "Питание"]}
                selected={tab}
                onSelect={setTab}
            />
            <p className="kit-caption">
                Прогноз следующего хода: {reportPeriodLabel(forecast)}.
            </p>
            {tab === "Запасы" ? (
                <>
                    <div className="food-legend">
                        <span>Чёрный — резервации</span>
                        <span>Зелёный — свободно</span>
                        <span>Красный — расход</span>
                    </div>
                    <MeasuredList
                        items={inventory}
                        empty="Запасов продовольствия нет."
                        renderItem={(line) => {
                            const width = (amount: number) =>
                                `${line.stored + line.incoming > 0 ? (amount / (line.stored + line.incoming)) * 100 : 0}%`;
                            return (
                                <Paper key={line.goodId} className="food-card">
                                    <div className="row-between">
                                        <h3>
                                            <ResourceLabel id={line.goodId}>
                                                {line.name}
                                            </ResourceLabel>
                                        </h3>
                                        <strong>
                                            <small>Всего сейчас</small>
                                            <TradeAmount
                                                goodId={line.goodId}
                                                massKg={line.stored}
                                            />
                                        </strong>
                                    </div>
                                    <p>
                                        Для питания сейчас (лагерь):{" "}
                                        {tradeMassLabel(
                                            line.goodId,
                                            line.availableForFood,
                                        )}{" "}
                                        · в остальных клетках:{" "}
                                        {tradeMassLabel(
                                            line.goodId,
                                            line.outsideFoodLocation,
                                        )}
                                        .
                                    </p>

                                    <div
                                        className="food-balance"
                                        role="img"
                                        aria-label={`${line.name}: запас сейчас ${tradeMassLabel(line.goodId, line.stored)}, поступит ${tradeMassLabel(line.goodId, line.incoming)}, расход за следующий ход ${tradeMassLabel(line.goodId, line.expense)}, резервация после хода ${tradeMassLabel(line.goodId, line.reserved)}`}
                                    >
                                        <i
                                            className="reserved"
                                            style={{
                                                width: width(line.reserved),
                                            }}
                                        />
                                        <i
                                            className="free"
                                            style={{ width: width(line.free) }}
                                        />
                                        <i
                                            className="expense"
                                            style={{
                                                width: width(line.expense),
                                            }}
                                        />
                                    </div>
                                    <TradeAmountGroup
                                        items={[
                                            {
                                                label: "Расход за ход",
                                                goodId: line.goodId,
                                                massKg: line.expense,
                                            },
                                            {
                                                label: "Поступит",
                                                goodId: line.goodId,
                                                massKg: line.incoming,
                                            },
                                            {
                                                label: "После хода",
                                                goodId: line.goodId,
                                                massKg: line.remaining,
                                            },
                                        ]}
                                    />
                                    {line.reservationTarget > 0 && (
                                        <p>
                                            Резерв после хода:{" "}
                                            <TradeAmount
                                                goodId={line.goodId}
                                                massKg={line.reserved}
                                            />{" "}
                                            /{" "}
                                            <TradeAmount
                                                goodId={line.goodId}
                                                massKg={line.reservationTarget}
                                            />
                                        </p>
                                    )}
                                    <TradeAmountGroup
                                        items={[
                                            {
                                                label: "Еда",
                                                goodId: line.goodId,
                                                massKg: line.food,
                                            },
                                            {
                                                label: "Посев",
                                                goodId: line.goodId,
                                                massKg: line.seeds,
                                            },
                                            {
                                                label: "Порча",
                                                goodId: line.goodId,
                                                massKg: line.spoilage,
                                            },
                                        ]}
                                    />
                                    {line.missingFood > 0 && (
                                        <p>
                                            Не хватает для питания:{" "}
                                            {tradeMassLabel(
                                                line.goodId,
                                                line.missingFood,
                                            )}
                                            .
                                        </p>
                                    )}
                                </Paper>
                            );
                        }}
                    />
                </>
            ) : (
                <div className="kit-list">
                    <Nutrition report={forecast} />
                    <PageControls {...needs} />
                </div>
            )}
        </>
    );
}
