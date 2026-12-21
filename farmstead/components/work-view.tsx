import { formatPersonDays } from "./format";
import { useMemo, useState } from "react";
import { workViewModel } from "../src/work-view-model";
import { MeasuredList } from "./measured-list";
import { WorkJobCard } from "./work-job-card";
import { LocalTabs, Meter, Paper, type GameViewProps } from "./ui-kit";
import { format } from "./format";

export function WorkView({ state, forecast, onCommand }: GameViewProps) {
    const [tab, setTab] = useState("Очередь");
    const model = useMemo(
        () =>
            workViewModel({
                current: state.work,
                predicted: forecast.work,
                allocations: forecast.workAllocations,
                reservations: state.reservations,
            }),
        [
            state.work,
            forecast.work,
            forecast.workAllocations,
            state.reservations,
        ],
    );
    const history = tab === "История";
    return (
        <>
            <LocalTabs
                values={["Очередь", "История"]}
                selected={tab}
                onSelect={setTab}
            />
            <Paper className="summary-paper">
                <strong>
                    {formatPersonDays(forecast.labourBudget.usedPersonDays)} /{" "}
                    {formatPersonDays(
                        forecast.labourBudget.availablePersonDays,
                    )}{" "}
                    трудодней
                </strong>
                <span>План на следующую неделю · один общий запас труда</span>
                {forecast.usedTravelPersonDays > 0 && (
                    <span>
                        В том числе дорога к работам:{" "}
                        {formatPersonDays(forecast.usedTravelPersonDays)}{" "}
                        трудодня
                    </span>
                )}
                <Meter
                    value={forecast.labourBudget.usedPersonDays}
                    max={forecast.labourBudget.availablePersonDays}
                    label="Занятый труд"
                />
            </Paper>
            <MeasuredList
                items={history ? model.history : model.queue}
                empty={
                    history
                        ? "Завершённых и отменённых заданий пока нет."
                        : "Заданий пока нет. Выберите участок на карте и закажите работу."
                }
                renderItem={(row) => (
                    <WorkJobCard
                        key={row.job.id}
                        row={row}
                        history={history}
                        onCommand={onCommand}
                    />
                )}
            />
        </>
    );
}
