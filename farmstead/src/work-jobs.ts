import { WORK_TOLERANCE } from "@wohex/domain-data/economy";
import type { InventoryOperation } from "./inventory-operations";

export type WorkKind =
    | "field"
    | "production"
    | "hauling"
    | "construction"
    | "inventory";
export const workPriorities = {
    low: 1,
    onDemand: 1.5,
    normal: 2,
    high: 3,
} as const;
export type WorkPriority = (typeof workPriorities)[keyof typeof workPriorities];
export const workPriorityOrder: readonly WorkPriority[] = Object.values(
    workPriorities,
).sort((a, b) => b - a);

export type JobStatus =
    | "ready"
    | "blocked"
    | "paused"
    | "completed"
    | "cancelled";
export interface JobDependency {
    jobId: string;
    condition: "completed" | "output";
}
export interface WorkJob {
    inventoryOperation?: InventoryOperation;
    minimumProgressPersonDays?: number;
    demandPriority?: WorkPriority;
    id: string;
    kind: WorkKind;
    entityId: string;
    name: string;
    priority: WorkPriority;
    status: JobStatus;
    parentId: string | null;
    stockReservationId?: string;
    outputGoodId?: string;
    dependencies: JobDependency[];
    dependencyMode: "all" | "any";
    blockedReason: string | null;
    requestedOutput: number | null;
    producedOutput: number;
    usedPersonDays: number;
    travelPersonDays?: number;
}
export interface WorkState {
    jobs: WorkJob[];
    order: string[];
    nextId: number;
}
export type JobDefinition = Omit<
    WorkJob,
    "priority" | "producedOutput" | "usedPersonDays"
>;
export const isActiveJob = (job: WorkJob): boolean =>
    !["completed", "cancelled"].includes(job.status);
export const effectivePriority = (job: WorkJob): WorkPriority =>
    Math.max(job.priority, job.demandPriority ?? job.priority) as WorkPriority;
export function defineJob(
    definition: JobDefinition,
    previous?: WorkJob,
): WorkJob {
    return {
        ...definition,
        priority:
            previous?.priority ??
            (definition.kind === "production" && definition.parentId === null
                ? workPriorities.onDemand
                : workPriorities.normal),
        producedOutput: previous?.producedOutput ?? 0,
        usedPersonDays: previous?.usedPersonDays ?? 0,
        ...(previous?.travelPersonDays
            ? { travelPersonDays: previous.travelPersonDays }
            : {}),
    };
}
export function dependencyBlocker(
    job: WorkJob,
    jobs: ReadonlyMap<string, WorkJob>,
): string | null {
    if (job.dependencies.length === 0) return null;
    const satisfied = job.dependencies.map((dependency) => {
        const source = jobs.get(dependency.jobId);
        if (!source)
            throw new Error("Missing job dependency: " + dependency.jobId);
        return dependency.condition === "completed"
            ? source.status === "completed"
            : source.producedOutput > WORK_TOLERANCE;
    });
    return (
        job.dependencyMode === "any"
            ? satisfied.some(Boolean)
            : satisfied.every(Boolean)
    )
        ? null
        : "Ожидает выполнения зависимых работ";
}
export function validateJobGraph(jobs: readonly WorkJob[]): void {
    const byId = new Map(jobs.map((job) => [job.id, job]));
    if (byId.size !== jobs.length) throw new Error("Duplicate work job ID.");
    const done = new Set<string>();
    const visiting = new Set<string>();
    const visit = (id: string): void => {
        if (visiting.has(id)) throw new Error("Cyclic work dependency: " + id);
        if (done.has(id)) return;
        const job = byId.get(id);
        if (!job) throw new Error("Missing job dependency: " + id);
        visiting.add(id);
        for (const dependency of job.dependencies) visit(dependency.jobId);
        visiting.delete(id);
        done.add(id);
    };
    for (const job of jobs) visit(job.id);
}
export function setJobPriority(
    work: WorkState,
    jobId: string,
    priority: WorkPriority,
): WorkState {
    if (!Object.values(workPriorities).includes(priority))
        throw new Error("Invalid work priority.");
    const job = work.jobs.find((entry) => entry.id === jobId);
    if (!job || !isActiveJob(job))
        throw new Error("Active work job not found: " + jobId);
    if (job.stockReservationId)
        throw new Error("Stock reservation work uses on-demand priority.");
    if (job.parentId !== null)
        throw new Error("Dependent work inherits its parent priority.");
    if (job.priority === priority) return work;
    const ids = new Set([jobId]);
    let added = true;
    while (added) {
        added = false;
        for (const entry of work.jobs)
            if (
                entry.parentId &&
                ids.has(entry.parentId) &&
                !ids.has(entry.id)
            ) {
                ids.add(entry.id);
                added = true;
            }
    }
    return {
        ...work,
        jobs: work.jobs.map((entry) =>
            ids.has(entry.id) ? { ...entry, priority } : entry,
        ),
    };
}

// Priority and the persistent round-robin position define the same order for
// labour execution, supply claims, and presentation of waiting work.
export function orderWorkJobs(
    jobs: readonly WorkJob[],
    order: readonly string[],
): WorkJob[] {
    const positions = new Map(order.map((id, index) => [id, index]));
    for (const job of jobs)
        if (!positions.has(job.id)) positions.set(job.id, positions.size);
    return [...jobs].sort(
        (a, b) =>
            effectivePriority(b) - effectivePriority(a) ||
            positions.get(a.id)! - positions.get(b.id)!,
    );
}
