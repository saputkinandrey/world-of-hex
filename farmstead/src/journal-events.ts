import type { ResourceMovement } from "./process-runtime";
import type { WorkKind } from "./work-jobs";

export interface JournalMessage {
    kind: "message";
    message: string;
    tileId?: string;
}
export interface JournalWorkEvent {
    kind: "work";
    jobId: string;
    workKind: WorkKind;
    subject?: string;
    tileId: string;
    fromTileId?: string;
    personDays: number;
    travelPersonDays?: number;
    completed: boolean;
    movements: readonly ResourceMovement[];
}
export type MovementPurpose =
    | WorkKind
    | "food"
    | "storage"
    | "environment"
    | "disposal"
    | "land";
export interface ResourceTransaction {
    purpose: MovementPurpose;
    label: string;
    movements: readonly ResourceMovement[];
}
export interface JournalProcessEvent extends ResourceTransaction {
    kind: "process";
}
export type JournalEvent =
    | JournalMessage
    | JournalWorkEvent
    | JournalProcessEvent;

export function sumResourceMovements(
    movements: readonly ResourceMovement[],
): ResourceMovement[] {
    const totals = new Map<string, ResourceMovement>();
    for (const movement of movements) {
        const key = `${movement.tileId}|${movement.resourceId}|${movement.direction}`;
        const previous = totals.get(key);
        if (previous) previous.quantity += movement.quantity;
        else totals.set(key, { ...movement });
    }
    return [...totals.values()];
}
