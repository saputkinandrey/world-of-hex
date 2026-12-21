import {
    workPriorities,
    type WorkPriority,
    type JobStatus,
} from "../src/work-jobs";
export const workPriorityNames: Readonly<Record<WorkPriority, string>> = {
    [workPriorities.high]: "Высокий",
    [workPriorities.normal]: "Обычный",
    [workPriorities.onDemand]: "По востребованию",
    [workPriorities.low]: "Низкий",
};
export const workStatusNames: Readonly<Record<JobStatus, string>> = {
    ready: "Готово к работе",
    blocked: "Ожидание",
    paused: "Приостановлено",
    completed: "Выполнено",
    cancelled: "Отменено",
};
