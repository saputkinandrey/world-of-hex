import type { CellInventories, CellInventory } from "./cell-inventory";
import { physicalCellQuantities } from "./cell-inventory";
import { looseQuantities } from "./stock-lots";

export type ResourceLocations = ReadonlyMap<string, number>;
type ResourceBuckets = ReadonlyMap<string, ResourceLocations>;
export interface ResourceIndex {
    stored: ResourceBuckets;
    natural: ResourceBuckets;
}
export interface StockAccessIndex {
    available: ResourceBuckets;
    contained: ResourceBuckets;
}
const accessIndexes = new WeakMap<CellInventories, StockAccessIndex>();
export function stockAccessIndex(
    inventories: CellInventories,
): StockAccessIndex {
    resourceIndex(inventories);
    return accessIndexes.get(inventories)!;
}

// Local derived state, not a second source of stock truth. A new inventory is
// indexed once; all subsequent snapshots inherit and update only changed buckets.
// Weak keys keep old forecasts and their indexes eligible for collection.
const indexes = new WeakMap<CellInventories, ResourceIndex>();
export function inheritResourceIndex(
    previous: CellInventories,
    next: CellInventories,
): void {
    indexes.set(next, resourceIndex(previous));
    accessIndexes.set(next, stockAccessIndex(previous));
}
const EMPTY_STOCK: Readonly<Record<string, number | undefined>> = {};

function storedQuantities(
    cell: CellInventory | undefined,
): Readonly<Record<string, number | undefined>> {
    return cell ? physicalCellQuantities(cell) : EMPTY_STOCK;
}
function availableQuantities(
    cell: CellInventory | undefined,
): Readonly<Record<string, number | undefined>> {
    return cell?.lots
        ? looseQuantities(cell.lots, true)
        : cell
          ? { ...cell.food, ...cell.materials }
          : EMPTY_STOCK;
}
function containedQuantities(
    cell: CellInventory | undefined,
): Readonly<Record<string, number | undefined>> {
    const result: Record<string, number> = {};
    for (const lot of cell?.lots ?? [])
        if (lot.containerId !== null)
            result[lot.goodId] = (result[lot.goodId] ?? 0) + lot.quantity;
    return result;
}

function naturalQuantities(
    cell: CellInventory | undefined,
): Readonly<Record<string, number | undefined>> {
    return cell ? { ...cell.naturalResources } : EMPTY_STOCK;
}

function replaceCell(
    buckets: ResourceBuckets,
    tileId: string,
    before: Readonly<Record<string, number | undefined>>,
    after: Readonly<Record<string, number | undefined>>,
): ResourceBuckets {
    let changed: Map<string, ResourceLocations> | undefined;
    for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
        const previous = before[id] ?? 0;
        const quantity = after[id] ?? 0;
        if (previous === quantity) continue;
        const locations = new Map(buckets.get(id));
        if (quantity > 0) locations.set(tileId, quantity);
        else locations.delete(tileId);
        changed ??= new Map(buckets);
        if (locations.size) changed.set(id, locations);
        else changed.delete(id);
    }
    return changed ?? buckets;
}

export function resourceIndex(inventories: CellInventories): ResourceIndex {
    let index = indexes.get(inventories);
    if (!index) {
        const stored = new Map<string, Map<string, number>>();
        const available = new Map<string, Map<string, number>>();
        const contained = new Map<string, Map<string, number>>();
        const natural = new Map<string, Map<string, number>>();
        for (const [tileId, cell] of Object.entries(inventories)) {
            addInitialCell(stored, tileId, storedQuantities(cell));
            addInitialCell(available, tileId, availableQuantities(cell));
            addInitialCell(contained, tileId, containedQuantities(cell));
            addInitialCell(natural, tileId, naturalQuantities(cell));
        }
        index = { stored, natural };
        accessIndexes.set(inventories, { available, contained });
        indexes.set(inventories, index);
    }
    return index;
}

function addInitialCell(
    buckets: Map<string, Map<string, number>>,
    tileId: string,
    quantities: Readonly<Record<string, number | undefined>>,
): void {
    for (const [id, quantity] of Object.entries(quantities)) {
        if (quantity === undefined) continue;
        if (!Number.isFinite(quantity) || quantity < 0)
            throw new Error(
                "Invalid cell resource quantity: " + tileId + "/" + id,
            );
        if (quantity === 0) continue;
        let locations = buckets.get(id);
        if (!locations) {
            locations = new Map();
            buckets.set(id, locations);
        }
        locations.set(tileId, quantity);
    }
}

export function indexCellChange(
    previous: CellInventories,
    next: CellInventories,
    tileId: string,
): void {
    const index = resourceIndex(previous);
    const before = previous[tileId];
    const after = next[tileId];
    const access = stockAccessIndex(previous);
    accessIndexes.set(next, {
        available: replaceCell(
            access.available,
            tileId,
            availableQuantities(before),
            availableQuantities(after),
        ),
        contained: replaceCell(
            access.contained,
            tileId,
            containedQuantities(before),
            containedQuantities(after),
        ),
    });
    indexes.set(next, {
        stored: replaceCell(
            index.stored,
            tileId,
            storedQuantities(before),
            storedQuantities(after),
        ),
        natural: replaceCell(
            index.natural,
            tileId,
            naturalQuantities(before),
            naturalQuantities(after),
        ),
    });
}
