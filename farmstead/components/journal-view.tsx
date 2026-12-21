import { useMemo, useState } from "react";
import { journalExpenses, type ExpensePurpose } from "../src/journal-expenses";
import { resourceName } from "../src/cell-inventory";
import { JournalEventContent } from "./journal-event";
import { resourceAmountLabel } from "./resource-amount";
import { ResidentNutritionView } from "./resident-nutrition-view";
import { ResourceLabel } from "./resource-label";
import { reportPeriodLabel } from "./calendar-label";
import { formatPersonDays, DEFICIT_DISPLAY_TOLERANCE } from "./format";
import { MeasuredList } from "./measured-list";
import {
    Empty,
    LocalTabs,
    Paper,
    PageControls,
    usePages,
    usePagination,
    type GameViewProps,
} from "./ui-kit";

const expenseLabels: Record<ExpensePurpose, string> = {
    food: "Питание",
    storage: "Порча",
    field: "Полевые работы",
    construction: "Строительство",
    inventory: "Инвентарь и тара",
    production: "Производство",
    disposal: "Утилизация",
    land: "Использование участка",
};
export function JournalView({ state, scenario }: GameViewProps) {
    const [tab, setTab] = useState("События");
    const reports = usePages(state.journal, 1);
    const report = reports.rows[0];
    const nutrition = usePagination(1);
    const expenses = useMemo(
        () => (report ? journalExpenses(report) : []),
        [report],
    );
    if (!report)
        return (
            <>
                <Empty>
                    Первый ход ещё впереди. Здесь появятся результаты недели.
                </Empty>
                <PageControls {...reports} />
            </>
        );
    return (
        <>
            <LocalTabs
                values={["События", "Питание", "Расходы"]}
                selected={tab}
                onSelect={setTab}
            />
            <Paper>
                <h3>{reportPeriodLabel(report)}</h3>
                <p>
                    Труд {formatPersonDays(report.labourBudget.usedPersonDays)}{" "}
                    /{" "}
                    {formatPersonDays(report.labourBudget.availablePersonDays)}{" "}
                    трудодней
                </p>
                <p>
                    {Object.values(report.deficit).some(
                        (value) => value > DEFICIT_DISPLAY_TOLERANCE,
                    )
                        ? "Есть дефицит питания"
                        : "Потребность в питании обеспечена"}
                </p>
            </Paper>
            {tab === "События" ? (
                <Paper className="journal-reading-surface">
                    <MeasuredList
                        key={`events:${report.week}`}
                        items={report.events}
                        empty="За эту неделю нет событий работ. Расходы на питание и хранение — во вкладке «Расходы»."
                        renderItem={(event) => (
                            <div className="journal-entry">
                                <JournalEventContent
                                    event={event}
                                    scenario={scenario}
                                />
                            </div>
                        )}
                    />
                </Paper>
            ) : tab === "Питание" ? (
                <>
                    <ResidentNutritionView
                        scenario={scenario}
                        report={report}
                    />
                    <PageControls {...nutrition} />
                </>
            ) : (
                <MeasuredList
                    key={`expenses:${report.week}`}
                    items={expenses}
                    empty="За эту неделю расходов нет."
                    renderItem={(expense) => (
                        <Paper>
                            <h3>
                                <ResourceLabel id={expense.resourceId}>
                                    {resourceName(expense.resourceId)}
                                </ResourceLabel>
                            </h3>
                            {expense.entries.map((entry) => (
                                <p key={entry.purpose}>
                                    {expenseLabels[entry.purpose]}:{" "}
                                    {resourceAmountLabel(
                                        expense.resourceId,
                                        entry.quantity,
                                    )}
                                </p>
                            ))}
                            <p>
                                Осталось:{" "}
                                {resourceAmountLabel(
                                    expense.resourceId,
                                    expense.remaining,
                                )}
                                {expense.missing > 0 && (
                                    <>
                                        {" "}
                                        · Нехватка на питание:{" "}
                                        {resourceAmountLabel(
                                            expense.resourceId,
                                            expense.missing,
                                        )}
                                    </>
                                )}
                            </p>
                        </Paper>
                    )}
                />
            )}
            <div className="journal-weeks">
                <span>Неделя журнала</span>
                <PageControls {...reports} />
            </div>
        </>
    );
}
