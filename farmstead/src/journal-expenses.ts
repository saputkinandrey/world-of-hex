import { physicalEntity } from "./physical-entities";
import { resourceMassKg } from "./cell-inventory";
import { resourceIndex } from "./resource-index";
import type { WeekReport } from "./simulation";
import type { MovementPurpose } from "./journal-events";

export type ExpensePurpose = Exclude<
    MovementPurpose,
    "hauling" | "environment"
>;
export interface JournalExpenseEntry {
    purpose: ExpensePurpose;
    quantity: number;
}
export interface JournalExpense {
    resourceId: string;
    entries: JournalExpenseEntry[];
    missing: number;
    remaining: number;
}

// Transfers change location, not settlement-wide consumption.
export function journalExpenses(report: WeekReport): JournalExpense[] {
    const rows = new Map<string, JournalExpense>();
    const index = resourceIndex(report.inventories);
    const row = (resourceId: string): JournalExpense => {
        let value = rows.get(resourceId);
        if (!value) {
            const stocks =
                physicalEntity(resourceId).kind === "good"
                    ? index.stored
                    : index.natural;
            value = {
                resourceId,
                entries: [],
                missing: 0,
                remaining: [...(stocks.get(resourceId)?.values() ?? [])].reduce(
                    (sum, quantity) => sum + quantity,
                    0,
                ),
            };
            rows.set(resourceId, value);
        }
        return value;
    };
    const add = (
        resourceId: string,
        purpose: ExpensePurpose,
        quantity: number,
    ): void => {
        if (quantity <= 0) return;
        const entries = row(resourceId).entries;
        const entry = entries.find((item) => item.purpose === purpose);
        if (entry) entry.quantity += quantity;
        else entries.push({ purpose, quantity });
    };
    for (const line of report.lines) {
        if (line.missing > 0) row(line.goodId).missing += line.missing;
    }
    for (const transaction of report.transactions) {
        if (
            transaction.purpose === "hauling" ||
            transaction.purpose === "environment"
        )
            continue;
        for (const movement of transaction.movements) {
            if (movement.direction === "input")
                add(
                    movement.resourceId,
                    transaction.purpose,
                    movement.quantity,
                );
        }
    }
    return [...rows.values()];
}
