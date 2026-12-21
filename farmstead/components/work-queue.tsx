import {
    workPriorityNames as priorityNames,
    workStatusNames as statusNames,
} from "./work-labels";
import type {
    WeekReport,
    FarmsteadState,
    FarmsteadCommand,
} from "../src/simulation";
import {
    isActiveJob,
    workPriorityOrder,
    type WorkKind,
    type WorkPriority,
} from "../src/work-jobs";
import { format } from "./format";

interface WorkQueueProps {
    forecast: WeekReport;
    state: FarmsteadState;
    onCommand: (command: FarmsteadCommand) => void;
}
const workNames: Record<WorkKind, string> = {
    inventory: "Инвентарь и тара",
    production: "Производство",
    hauling: "Доставка",
    construction: "Строительство",
    field: "Полевые работы",
};
export function WorkQueue({ forecast, state, onCommand }: WorkQueueProps) {
    const budget = forecast.labourBudget;
    return (
        <section className="panel work-queue" id="work-queue">
            <p className="eyebrow">Общий труд поселения</p>
            <h2>Очередь работ</h2>
            <p>
                На следующий ход: {format(budget.usedPersonDays)} /{" "}
                {format(budget.availablePersonDays)} трудодней. Свободно:{" "}
                {format(budget.availablePersonDays - budget.usedPersonDays)}.
            </p>
            <p className="muted">
                Сначала выполняются доступные задания с более высоким
                приоритетом. Внутри одного уровня работы чередуются. Добыча и
                доставка наследуют приоритет стройки. Задания без ресурсов ждут
                без расхода труда. «По востребованию» выполняется перед низким
                приоритетом и пополняет только потребности потребителей и
                резервации складов.
            </p>
            <div className="overview-strip">
                {(Object.keys(workNames) as WorkKind[]).map((kind) => (
                    <div key={kind}>
                        <span>{workNames[kind]}</span>
                        <strong>
                            {format(
                                forecast.workAllocations
                                    .filter((entry) => entry.task.kind === kind)
                                    .reduce(
                                        (sum, entry) => sum + entry.personDays,
                                        0,
                                    ),
                            )}
                            <small> трудодней</small>
                        </strong>
                    </div>
                ))}
            </div>
            <div className="table-scroll">
                <table>
                    <thead>
                        <tr>
                            <th>Задание</th>
                            <th>Приоритет</th>
                            <th>Зависимости</th>
                            <th>Труд за следующий ход</th>
                            <th>После хода</th>
                        </tr>
                    </thead>
                    <tbody>
                        {state.work.jobs.filter(isActiveJob).map((job) => {
                            const predicted = forecast.work.jobs.find(
                                (entry) => entry.id === job.id,
                            )!;
                            return (
                                <tr key={job.id}>
                                    <td>
                                        {job.name}
                                        {job.kind === "construction" && (
                                            <button
                                                className="button button-secondary"
                                                aria-label={`Отменить: ${job.name}`}
                                                onClick={() =>
                                                    onCommand({
                                                        type: "cancel-construction",
                                                        projectId: job.entityId,
                                                    })
                                                }
                                            >
                                                Отменить стройку
                                            </button>
                                        )}
                                        {job.parentId && (
                                            <small>
                                                Для:{" "}
                                                {
                                                    state.work.jobs.find(
                                                        (entry) =>
                                                            entry.id ===
                                                            job.parentId,
                                                    )?.name
                                                }
                                            </small>
                                        )}
                                    </td>
                                    <td>
                                        {job.parentId ||
                                        job.stockReservationId ? (
                                            <span>
                                                {job.stockReservationId
                                                    ? "Резервация · "
                                                    : "Наследуется · "}
                                                {priorityNames[job.priority]}
                                            </span>
                                        ) : (
                                            <select
                                                aria-label={`Приоритет: ${job.name}`}
                                                value={job.priority}
                                                onChange={(event) =>
                                                    onCommand({
                                                        type: "set-work-priority",
                                                        jobId: job.id,
                                                        priority: Number(
                                                            event.target.value,
                                                        ) as WorkPriority,
                                                    })
                                                }
                                            >
                                                {workPriorityOrder.map(
                                                    (priority) => (
                                                        <option
                                                            key={priority}
                                                            value={priority}
                                                        >
                                                            {
                                                                priorityNames[
                                                                    priority
                                                                ]
                                                            }
                                                        </option>
                                                    ),
                                                )}
                                            </select>
                                        )}
                                    </td>
                                    <td>
                                        {job.dependencies
                                            .map(
                                                (dependency) =>
                                                    state.work.jobs.find(
                                                        (entry) =>
                                                            entry.id ===
                                                            dependency.jobId,
                                                    )?.name,
                                            )
                                            .join("; ") || "—"}
                                    </td>
                                    <td>
                                        {format(
                                            forecast.workAllocations.find(
                                                (entry) =>
                                                    entry.task.id === job.id,
                                            )?.personDays ?? 0,
                                        )}
                                    </td>
                                    <td>
                                        {statusNames[predicted.status]}
                                        {predicted.blockedReason && (
                                            <small>
                                                {predicted.blockedReason}
                                            </small>
                                        )}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            {state.work.jobs.filter(isActiveJob).length === 0 && (
                <p className="muted">
                    Заданий нет. Закажите строительство, заготовку или доставку.
                </p>
            )}
            <details>
                <summary>История заданий</summary>
                {state.work.jobs
                    .filter((job) => !isActiveJob(job))
                    .slice(-10)
                    .map((job) => (
                        <p key={job.id}>
                            {job.name} · {statusNames[job.status]} ·{" "}
                            {format(job.usedPersonDays)} трудодней
                        </p>
                    ))}
            </details>
        </section>
    );
}
