import { JournalEventContent } from "./journal-event";
import type { FarmsteadScenario } from "../src/scenario-types";
import {
    JOURNAL_WEEK_LIMIT,
    getFood,
    type WeekReport,
} from "../src/simulation";
import { Nutrition, nutritionLabels } from "./provisions";
import { format, DEFICIT_DISPLAY_TOLERANCE } from "./format";

interface JournalProps {
    reports: WeekReport[];
    scenario: FarmsteadScenario;
}
export function Journal({ reports, scenario }: JournalProps) {
    return (
        <section className="panel" id="journal">
            <div className="section-heading">
                <div>
                    <p className="eyebrow">Последствия решений</p>
                    <h2>Хозяйственный журнал</h2>
                </div>
                <span className="small-tag">
                    Последние {JOURNAL_WEEK_LIMIT} недель
                </span>
            </div>
            {!reports.length && (
                <div className="empty-state">
                    <strong>Первая неделя ещё впереди</strong>
                    <p>
                        Нажмите «Завершить ход». Здесь появятся фактический
                        расход, остатки и недополученные показатели.
                    </p>
                </div>
            )}
            {reports.map((report, index) => {
                const hasDeficit = Object.values(report.deficit).some(
                    (value) => value > DEFICIT_DISPLAY_TOLERANCE,
                );
                return (
                    <details
                        key={report.week}
                        className="week-report"
                        open={index === 0}
                    >
                        <summary>
                            <span>
                                <strong>Неделя {report.week}</strong>
                                <span className="muted">
                                    {" "}
                                    · дни {report.fromDay}–{report.toDay}
                                </span>
                            </span>
                            <span
                                className={`status ${hasDeficit ? "status-danger" : "status-good"}`}
                            >
                                {hasDeficit
                                    ? "Есть дефицит"
                                    : "Население обеспечено"}
                            </span>
                        </summary>
                        <div className="week-report-content">
                            <Nutrition report={report} />
                            <h3>Работы и хранение</h3>
                            <p className="muted">
                                Поля: {format(report.usedFieldPersonDays)}{" "}
                                трудодней; заготовка:{" "}
                                {format(report.usedLoggingPersonDays)}; перенос:{" "}
                                {format(report.usedHaulingPersonDays)};
                                строительство:{" "}
                                {format(report.usedConstructionPersonDays)}.
                                Всего:{" "}
                                {format(report.labourBudget.usedPersonDays)} /{" "}
                                {format(
                                    report.labourBudget.availablePersonDays,
                                )}{" "}
                                трудодней.
                            </p>
                            {report.events.map((event, i) => (
                                <p className="pending-event" key={i}>
                                    <JournalEventContent
                                        event={event}
                                        scenario={scenario}
                                    />
                                </p>
                            ))}
                            {report.storageLosses.map((loss) => (
                                <p className="muted" key={loss.goodId}>
                                    Порча: {getFood(loss.goodId).good.name} −
                                    {format(loss.massKg)} кг.
                                </p>
                            ))}
                            <h3>Списано со склада на питание</h3>
                            <div className="expense-list">
                                {report.lines.map((line) => (
                                    <div key={line.goodId}>
                                        <span>
                                            {getFood(line.goodId).good.name}
                                        </span>
                                        <strong>
                                            −{format(line.consumed)}
                                        </strong>
                                    </div>
                                ))}
                            </div>
                            {hasDeficit && (
                                <div className="daily-deficits">
                                    <h3>Когда возник дефицит</h3>
                                    {report.days
                                        .filter((day) =>
                                            Object.values(day.deficit).some(
                                                (value) =>
                                                    value >
                                                    DEFICIT_DISPLAY_TOLERANCE,
                                            ),
                                        )
                                        .map((day) => (
                                            <p key={day.day}>
                                                День{" "}
                                                {report.fromDay + day.day - 1}:{" "}
                                                {Object.entries(day.deficit)
                                                    .filter(
                                                        ([, value]) =>
                                                            value >
                                                            DEFICIT_DISPLAY_TOLERANCE,
                                                    )
                                                    .map(
                                                        ([key, value]) =>
                                                            `${nutritionLabels[key as keyof typeof nutritionLabels]} −${format(value)}`,
                                                    )
                                                    .join("; ")}
                                                .
                                            </p>
                                        ))}
                                </div>
                            )}
                        </div>
                    </details>
                );
            })}
        </section>
    );
}
