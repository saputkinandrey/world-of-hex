import { WORK_TOLERANCE } from "./work-process";

export function assertPortionedQuantity(
    quantity: number,
    step: number | undefined,
    context: string,
): void {
    if (!Number.isFinite(quantity) || quantity < 0)
        throw new Error(
            `Invalid resource quantity for ${context}: ${quantity}`,
        );
    if (
        step !== undefined &&
        (!Number.isFinite(step) ||
            step <= 0 ||
            Math.abs(quantity / step - Math.round(quantity / step)) >
                WORK_TOLERANCE * Math.max(1, quantity / step))
    )
        throw new Error(
            `Resource ${context} requires whole portions of ${step} units; received ${quantity}`,
        );
}

export function wholeQuantity(
    quantity: number,
    step: number | undefined,
): number {
    return step === undefined
        ? quantity
        : Math.floor(quantity / step + WORK_TOLERANCE) * step;
}

interface QuantityLossInput {
    available: number;
    progress: number;
    fraction: number;
    step?: number;
}
export interface QuantityLoss {
    quantity: number;
    progress: number;
}
export function quantityLoss(input: QuantityLossInput): QuantityLoss {
    assertPortionedQuantity(input.available, input.step, "loss stock");
    if (
        !Number.isFinite(input.progress) ||
        input.progress < 0 ||
        input.progress > input.available + WORK_TOLERANCE ||
        !Number.isFinite(input.fraction) ||
        input.fraction < 0 ||
        input.fraction > 1
    )
        throw new Error("Invalid loss progress or fraction.");
    const due =
        input.progress +
        Math.max(0, input.available - input.progress) * input.fraction;
    const quantity = Math.min(input.available, wholeQuantity(due, input.step));
    return { quantity, progress: Math.max(0, due - quantity) };
}
