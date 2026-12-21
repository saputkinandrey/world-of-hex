export const WORK_TOLERANCE = 1e-8;

export interface LabourBudget {
    availablePersonDays: number;
    usedPersonDays: number;
}

export interface WorkProcess {
    minimumProgressPersonDays?: number;
    id: string;
    requiredPersonDays: number;
    completedPersonDays: number;
    requiredInput: number;
    totalOutput: number;
}

interface WorkInput {
    process: WorkProcess;
    budget: LabourBudget;
    labourLimit: number;
    availableInput: number;
    outputCapacity: number;
}

export interface WorkResult {
    process: WorkProcess;
    budget: LabourBudget;
    usedPersonDays: number;
    consumedInput: number;
    producedOutput: number;
    complete: boolean;
}

// All resource bounds are applied before any work is committed. Passing the
// returned budget to the next process prevents spending the same labour twice.
export function performWork(input: WorkInput): WorkResult {
    const { process, budget } = input;
    if (
        [process.requiredPersonDays, process.totalOutput].some(
            (value) => !Number.isFinite(value) || value <= 0,
        ) ||
        [
            process.completedPersonDays,
            process.requiredInput,
            budget.availablePersonDays,
            budget.usedPersonDays,
            input.labourLimit,
            input.availableInput,
            input.outputCapacity,
        ].some((value) => !Number.isFinite(value) || value < 0) ||
        process.completedPersonDays >
            process.requiredPersonDays + WORK_TOLERANCE ||
        budget.usedPersonDays > budget.availablePersonDays + WORK_TOLERANCE
    )
        throw new Error("Invalid work process or labour/resource budget.");
    const remaining = Math.max(
        0,
        process.requiredPersonDays - process.completedPersonDays,
    );
    const inputPerDay = process.requiredInput / process.requiredPersonDays;
    const outputPerDay = process.totalOutput / process.requiredPersonDays;
    const availablePersonDays = Math.min(
        remaining,
        Math.max(0, budget.availablePersonDays - budget.usedPersonDays),
        input.labourLimit,
        inputPerDay > 0 ? input.availableInput / inputPerDay : remaining,
        input.outputCapacity / outputPerDay,
    );
    const step = process.minimumProgressPersonDays ?? 0;
    if (!Number.isFinite(step) || step < 0)
        throw new Error("Invalid minimum process progress.");
    // A final remainder is an indivisible operation too. It may finish, but
    // cannot be split further when the remaining labour or resources are short.
    const quantizedPersonDays =
        step === 0
            ? availablePersonDays
            : availablePersonDays + WORK_TOLERANCE >= remaining
              ? remaining
              : Math.floor((availablePersonDays + WORK_TOLERANCE) / step) *
                step;
    const usedPersonDays = Math.min(availablePersonDays, quantizedPersonDays);
    const complete = remaining - usedPersonDays < WORK_TOLERANCE;
    return {
        process: {
            ...process,
            completedPersonDays: complete
                ? process.requiredPersonDays
                : process.completedPersonDays + usedPersonDays,
        },
        budget: {
            ...budget,
            usedPersonDays: budget.usedPersonDays + usedPersonDays,
        },
        usedPersonDays,
        consumedInput: usedPersonDays * inputPerDay,
        producedOutput: usedPersonDays * outputPerDay,
        complete,
    };
}
