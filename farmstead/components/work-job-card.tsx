import { formatPersonDays } from "./format";
import type { FarmsteadCommand } from "../src/simulation";
import type { WorkRow } from "../src/work-view-model";
import {
    effectivePriority,
    isActiveJob,
    workPriorityOrder,
    type WorkJob,
    type WorkPriority,
} from "../src/work-jobs";
import { workPriorityNames, workStatusNames } from "./work-labels";
import { KitButton, Paper } from "./ui-kit";
import { format } from "./format";
interface WorkJobCardProps {
    row: WorkRow;
    history: boolean;
    onCommand: (command: FarmsteadCommand) => void;
}
function statusText(job: WorkJob): string {
    return (
        workStatusNames[job.status] +
        (job.blockedReason ? `: ${job.blockedReason}` : "")
    );
}
export function WorkJobCard({ row, history, onCommand }: WorkJobCardProps) {
    const { job, current, predicted, owner } = row;
    const editable = current && isActiveJob(current) && !owner;
    return (
        <Paper className="job-item">
            <div className="row-between">
                <strong>{job.name}</strong>
                {current?.kind === "inventory" && isActiveJob(current) && (
                    <KitButton
                        icon={76}
                        aria-label={`Отменить: ${job.name}`}
                        onClick={() =>
                            onCommand({
                                type: "cancel-inventory",
                                jobId: current.id,
                            })
                        }
                    />
                )}
                {current?.kind === "construction" && isActiveJob(current) && (
                    <KitButton
                        icon={76}
                        aria-label={`Отменить: ${job.name}`}
                        onClick={() =>
                            onCommand({
                                type: "cancel-construction",
                                projectId: current.entityId,
                            })
                        }
                    />
                )}
            </div>
            <p>{current ? statusText(current) : "Появится в течение хода"}</p>
            {!history &&
                predicted &&
                (!current ||
                    predicted.status !== current.status ||
                    predicted.blockedReason !== current.blockedReason) && (
                    <p>После хода: {statusText(predicted)}</p>
                )}
            {owner && (
                <p>
                    {owner.kind === "job" ? "Для" : "Резервация склада"}:{" "}
                    {owner.name}. Приоритет наследуется.
                </p>
            )}
            {row.dependencies.length > 0 && (
                <p>
                    {job.dependencyMode === "any"
                        ? "Требуется результат любой работы"
                        : "Требуются результаты всех работ"}
                    :{" "}
                    {row.dependencies
                        .map(
                            (dependency) =>
                                `${dependency.name} (${dependency.condition === "output" ? "выпуск" : "завершение"})`,
                        )
                        .join("; ")}
                    .
                </p>
            )}
            <div className="row-between">
                {editable ? (
                    <label>
                        Приоритет{" "}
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
                            {workPriorityOrder.map((value) => (
                                <option value={value} key={value}>
                                    {workPriorityNames[value]}
                                </option>
                            ))}
                        </select>
                    </label>
                ) : (
                    <span>Приоритет: {workPriorityNames[job.priority]}</span>
                )}
                {effectivePriority(job) !== job.priority && (
                    <span>
                        По потребности:{" "}
                        {workPriorityNames[effectivePriority(job)]}
                    </span>
                )}
                <span
                    title={`Уже выполнено: ${formatPersonDays(job.usedPersonDays)} трудодней`}
                >
                    {formatPersonDays(
                        history ? job.usedPersonDays : row.personDays,
                    )}{" "}
                    {history ? "тр.-дн." : "тр.-дн./ход"}
                </span>
            </div>
        </Paper>
    );
}
