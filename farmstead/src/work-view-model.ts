import {
    isActiveJob,
    orderWorkJobs,
    type WorkJob,
    type WorkState,
    type JobDependency,
} from "./work-jobs";
import type { WorkAllocation } from "./work-queue";
import type { StockReservation } from "./stock-reservations";

export interface WorkDependencyView extends JobDependency {
    name: string;
}
export interface WorkPriorityOwner {
    kind: "job" | "reservation";
    id: string;
    name: string;
}
export interface WorkRow {
    job: WorkJob;
    current?: WorkJob;
    predicted?: WorkJob;
    personDays: number;
    owner?: WorkPriorityOwner;
    dependencies: readonly WorkDependencyView[];
}
export interface WorkViewModel {
    queue: WorkRow[];
    history: WorkRow[];
}
interface WorkViewInput {
    current: WorkState;
    predicted: WorkState;
    allocations: readonly WorkAllocation[];
    reservations: readonly StockReservation[];
}
// A read model joins two times without changing either simulation snapshot.
// Forecast allocations are authoritative for planned labour and first execution.
export function workViewModel(input: WorkViewInput): WorkViewModel {
    const current = new Map(input.current.jobs.map((job) => [job.id, job]));
    const predicted = new Map(input.predicted.jobs.map((job) => [job.id, job]));
    const all = new Map([...predicted, ...current]);
    const labour = new Map<string, number>();
    for (const entry of input.allocations) {
        if (!predicted.has(entry.task.id))
            throw new Error("Missing forecast work job: " + entry.task.id);
        labour.set(
            entry.task.id,
            (labour.get(entry.task.id) ?? 0) + entry.personDays,
        );
    }
    const resolve = (id: string): WorkJob => {
        const job = all.get(id);
        if (!job) throw new Error("Missing related work job: " + id);
        return job;
    };
    const row = (job: WorkJob): WorkRow => {
        let owner: WorkPriorityOwner | undefined;
        if (job.parentId)
            owner = {
                kind: "job",
                id: job.parentId,
                name: resolve(job.parentId).name,
            };
        else if (job.stockReservationId) {
            const reservation = input.reservations.find(
                (entry) => entry.id === job.stockReservationId,
            );
            owner = {
                kind: "reservation",
                id: job.stockReservationId,
                name: reservation ? reservation.tileId : "цель снята",
            };
        }
        return {
            job,
            current: current.get(job.id),
            predicted: predicted.get(job.id),
            personDays: labour.get(job.id) ?? 0,
            owner,
            dependencies: job.dependencies.map((dependency) => ({
                ...dependency,
                name: resolve(dependency.jobId).name,
            })),
        };
    };
    const queue = new Map(
        input.current.jobs.filter(isActiveJob).map((job) => [job.id, job]),
    );
    for (const job of input.predicted.jobs)
        if (!current.has(job.id) && (isActiveJob(job) || labour.has(job.id)))
            queue.set(job.id, job);
    const execution = new Map(
        [...labour.keys()].map((id, index) => [id, index]),
    );
    const ordered = orderWorkJobs([...queue.values()], input.current.order);
    ordered.sort(
        (a, b) =>
            (execution.get(a.id) ?? execution.size) -
            (execution.get(b.id) ?? execution.size),
    );
    return {
        queue: ordered.map(row),
        history: input.current.jobs.filter((job) => !isActiveJob(job)).map(row),
    };
}
