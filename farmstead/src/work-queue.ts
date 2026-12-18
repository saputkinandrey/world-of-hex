import { WORK_TOLERANCE, type LabourBudget } from "@wohex/domain-data/economy";

export const WORK_QUANTUM_PERSON_DAYS = 1;
import {
    dependencyBlocker,
    orderWorkJobs,
    isActiveJob,
    validateJobGraph,
    type WorkJob,
} from "./work-jobs";
export interface WorkAllocation {
    task: WorkJob;
    personDays: number;
}
export interface WorkExecutionInput {
    task: WorkJob;
    budget: LabourBudget;
    labourLimit: number;
}
type TaskProvider = (order: readonly string[]) => WorkJob[];
type TaskExecutor = (input: WorkExecutionInput) => LabourBudget;
interface WorkQueueInput {
    overhead?: (task: WorkJob) => number;
    order: readonly string[];
    budget: LabourBudget;
    tasks: TaskProvider;
    execute: TaskExecutor;
}
export interface WorkQueueResult {
    order: string[];
    budget: LabourBudget;
    allocations: WorkAllocation[];
    pending: WorkJob[];
}
// Round-robin retains its position across turns. No job class owns a share of
// the workforce; completed and newly unblocked jobs are refreshed after work.
export function runWorkQueue(input: WorkQueueInput): WorkQueueResult {
    let order = [...input.order];
    let budget = input.budget;
    const allocations = new Map<string, WorkAllocation>();
    const refresh = (): WorkJob[] => {
        const tasks = input.tasks(order);
        const ids = new Set(tasks.filter(isActiveJob).map((task) => task.id));
        order = order.filter((id) => ids.has(id));
        const queued = new Set(order);
        for (const task of tasks)
            if (isActiveJob(task) && !queued.has(task.id)) {
                order.push(task.id);
                queued.add(task.id);
            }
        return tasks;
    };
    let tasks = refresh();
    let byId = new Map(tasks.map((task) => [task.id, task]));
    validateJobGraph(tasks);
    const stalled = new Set<string>();
    while (
        order.length > 0 &&
        budget.availablePersonDays - budget.usedPersonDays > WORK_TOLERANCE
    ) {
        const ready = order
            .map((id) => byId.get(id)!)
            .filter(
                (task) =>
                    isActiveJob(task) &&
                    task.status !== "paused" &&
                    task.blockedReason === null &&
                    dependencyBlocker(task, byId) === null &&
                    !stalled.has(task.id),
            );
        if (!ready.length) break;
        const task = orderWorkJobs(ready, order)[0];
        const limit = Math.min(
            Math.max(
                WORK_QUANTUM_PERSON_DAYS,
                task.minimumProgressPersonDays ?? 0,
            ) + (input.overhead?.(task) ?? 0),
            budget.availablePersonDays - budget.usedPersonDays,
        );
        const next = input.execute({ task, budget, labourLimit: limit });
        const used = next.usedPersonDays - budget.usedPersonDays;
        if (
            !Number.isFinite(used) ||
            used < 0 ||
            used > limit + WORK_TOLERANCE ||
            next.availablePersonDays !== budget.availablePersonDays
        )
            throw new Error(
                "Task exceeded the shared labour allocation: " + task.id,
            );
        budget = next;
        if (used > 0) {
            order = [...order.filter((id) => id !== task.id), task.id];
            allocations.set(task.id, {
                task,
                personDays: (allocations.get(task.id)?.personDays ?? 0) + used,
            });
            stalled.clear();
        } else stalled.add(task.id);
        tasks = refresh();
        byId = new Map(tasks.map((task) => [task.id, task]));
    }
    tasks = refresh();
    byId = new Map(tasks.map((task) => [task.id, task]));
    return {
        order,
        budget,
        allocations: [...allocations.values()],
        pending: order.map((id) => byId.get(id)!),
    };
}
