import { quantityLoss } from "./quantities";
import type { FlowEntityDefinition } from "../projects";
import { WORK_TOLERANCE } from "./work-process";
import { createProcess, advanceProcess } from "../projects";
import type { Stock } from "./types";

export interface FoodStore {
    entities?: Readonly<Record<string, FlowEntityDefinition>>;
    capacityKg: number;
    monthlyLossRate: number;
    daysPerMonth: number;
    massKgPerUnit: Readonly<Record<string, number>>;
    quantitySteps?: Readonly<Record<string, number>>;
}
export interface FoodStorageLoss {
    goodId: string;
    quantity: number;
    massKg: number;
}
export type FoodStorageProgress = Readonly<Record<string, number>>;

export interface FoodStorageResult {
    stock: Stock;
    losses: FoodStorageLoss[];
    progress: FoodStorageProgress;
}

export function storedFoodMassKg(stock: Stock, store: FoodStore): number {
    return Object.entries(store.massKgPerUnit).reduce(
        (sum, [id, mass]) => sum + (stock[id] ?? 0) * mass,
        0,
    );
}

export function applyFoodStorageLoss(
    stock: Stock,
    store: FoodStore,
    days: number,
    progress: FoodStorageProgress = {},
): FoodStorageResult {
    if (
        !Number.isFinite(days) ||
        days < 0 ||
        !Number.isFinite(store.daysPerMonth) ||
        store.daysPerMonth <= 0 ||
        !Number.isFinite(store.monthlyLossRate) ||
        store.monthlyLossRate < 0 ||
        store.monthlyLossRate > 1
    )
        throw new Error("Invalid food storage loss period or rate.");
    const remainingFactor =
        (1 - store.monthlyLossRate) ** (days / store.daysPerMonth);
    const nextStock = { ...stock };
    const losses: FoodStorageLoss[] = [];
    const nextProgress: Record<string, number> = {};
    if (days === 0) return { stock, losses, progress };
    for (const [goodId, mass] of Object.entries(store.massKgPerUnit)) {
        if (!Number.isFinite(mass) || mass <= 0)
            throw new Error(`Invalid food unit mass: ${goodId}`);
        const available = stock[goodId] ?? 0;
        const step = store.quantitySteps?.[goodId];
        const loss = quantityLoss({
            available,
            step,
            progress: progress[goodId] ?? 0,
            fraction: 1 - remainingFactor,
        });
        const quantity = loss.quantity;
        const remainder = loss.progress;
        if (remainder > WORK_TOLERANCE) nextProgress[goodId] = remainder;
        if (quantity === 0) continue;
        const result = advanceProcess({
            process: createProcess({
                id: "spoil-" + goodId,
                name: "Food spoilage",
                inputs: [
                    {
                        entity: store.entities?.[goodId] ?? {
                            id: goodId,
                            name: goodId,
                            kind: "good",
                            locationScope: "cell",
                            unitMassKg: mass,
                            ...(step === undefined
                                ? {}
                                : { quantityStep: step }),
                        },
                        quantity,
                    },
                ],
                outputs: [],
                massBalance: {
                    mode: "open",
                    reason: "Spoiled food is intentionally outside the tracked stock model.",
                },
                means: [],
                executionMode: "passive",
                requiredPersonDays: 0,
                durationDays: days,
                referenceSkill: 0,
            }),
            budget: { availablePersonDays: 0, usedPersonDays: 0 },
            labourLimit: 0,
            elapsedDays: days,
            available: new Map([[goodId, stock[goodId] ?? 0]]),
        });
        const consumed = result.inputs[0].quantity;
        nextStock[goodId] = (stock[goodId] ?? 0) - consumed;
        losses.push({ goodId, quantity: consumed, massKg: consumed * mass });
    }
    return { stock: nextStock, losses, progress: nextProgress };
}

// Pending spoilage follows the same share of a pile as a withdrawal.
// It is process progress, not already removed physical food.
export function storageProgressAfterWithdrawal(
    progress: FoodStorageProgress,
    goodId: string,
    before: number,
    after: number,
): FoodStorageProgress {
    if (!(progress[goodId] > 0)) return progress;
    if (before <= 0 || after < 0 || after > before + WORK_TOLERANCE)
        throw new Error(`Invalid withdrawal for storage progress: ${goodId}`);
    const next = { ...progress };
    if (after <= WORK_TOLERANCE) delete next[goodId];
    else next[goodId] *= after / before;
    return next;
}
