export interface WorkProgress {
    completedPersonDays: number;
    requiredPersonDays: number;
}

export function summarizeWorkProgress(
    processes: readonly WorkProgress[],
): WorkProgress {
    return processes.reduce(
        (sum, process) => ({
            completedPersonDays:
                sum.completedPersonDays + process.completedPersonDays,
            requiredPersonDays:
                sum.requiredPersonDays + process.requiredPersonDays,
        }),
        { completedPersonDays: 0, requiredPersonDays: 0 },
    );
}
