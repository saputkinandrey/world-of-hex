import type { CellInventories, CellInventory } from "./cell-inventory";
import { physicalCellQuantities } from "./cell-inventory";
import { inheritResourceIndex } from "./resource-index";
import { sumResourceMovements } from "./journal-events";

export interface ResourceMovement {
    tileId: string;
    resourceId: string;
    direction: "input" | "output";
    quantity: number;
}
interface InventoryListener {
    record: (movement: ResourceMovement) => void;
    versions: Set<CellInventories>;
}
const listeners = new WeakMap<CellInventories, InventoryListener>();

// Observation metadata belongs to an execution transaction, never to saved cells.
export class InventoryObservation {
    readonly inventories: CellInventories;
    private readonly movements: ResourceMovement[] = [];
    private readonly listener: InventoryListener;
    constructor(inventories: CellInventories) {
        this.inventories = { ...inventories };
        inheritResourceIndex(inventories, this.inventories);
        this.listener = {
            record: (movement) => this.movements.push(movement),
            versions: new Set([this.inventories]),
        };
        listeners.set(this.inventories, this.listener);
    }
    mark(): number {
        return this.movements.length;
    }
    since(mark: number): ResourceMovement[] {
        return sumResourceMovements(this.movements.slice(mark));
    }
    close(): void {
        for (const version of this.listener.versions) listeners.delete(version);
        this.listener.versions.clear();
    }
}
function quantities(
    cell: CellInventory | undefined,
): Readonly<Record<string, number | undefined>> {
    return cell
        ? { ...physicalCellQuantities(cell), ...cell.naturalResources }
        : {};
}
export function observeCellChange(
    previous: CellInventories,
    next: CellInventories,
    tileId: string,
): void {
    const listener = listeners.get(previous);
    if (!listener) return;
    listener.versions.add(next);
    listeners.set(next, listener);
    const before = quantities(previous[tileId]),
        after = quantities(next[tileId]);
    for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
        const delta = (after[id] ?? 0) - (before[id] ?? 0);
        if (delta !== 0)
            listener.record({
                tileId,
                resourceId: id,
                direction: delta < 0 ? "input" : "output",
                quantity: Math.abs(delta),
            });
    }
}
