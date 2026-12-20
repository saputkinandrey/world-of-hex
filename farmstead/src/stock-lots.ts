import { WORK_TOLERANCE, type Stock } from "@wohex/domain-data/economy";
import { constructionGood, SACK_ID, type MaterialStock } from "./materials";
import { assertResourceQuantity } from "./resource-portions";
import { validateContainerLoads } from "./container-load";

export interface StockLot {
    storageLossProgress?: number;
    id: string;
    originId: string;
    goodId: string;
    quantity: number;
    containerId: string | null;
    reservations: Readonly<Record<string, number>>;
}
export interface ContainerDefinition {
    id: string;
    name: string;
    tareMassKg: number;
    payloadKg: number;
    capacityLitres: number;
    externalVolumeLitres: number;
    compatibleGoods: readonly string[];
}
export interface StockContainer {
    id: string;
    definition: ContainerDefinition;
    parentId: string | null;
    condition: "usable" | "damaged";
}
export interface PhysicalStock {
    lots?: readonly StockLot[];
    containers?: readonly StockContainer[];
    nextLotId?: number;
    food: Stock;
    materials: MaterialStock;
}
export interface MaterializedStock extends PhysicalStock {
    lots: readonly StockLot[];
    containers: readonly StockContainer[];
    nextLotId: number;
}
export interface LotWithdrawal {
    stock: MaterializedStock;
    portions: StockLot[];
}

export function reservedLotQuantity(lot: StockLot, owner?: string): number {
    return Object.entries(lot.reservations).reduce(
        (sum, [id, quantity]) => sum + (id === owner ? 0 : quantity),
        0,
    );
}
export function looseQuantities(
    lots: readonly StockLot[],
    availableOnly = false,
): Record<string, number> {
    const result: Record<string, number> = {};
    for (const lot of lots) {
        if (lot.containerId !== null) continue;
        result[lot.goodId] =
            (result[lot.goodId] ?? 0) +
            lot.quantity -
            (availableOnly ? reservedLotQuantity(lot) : 0);
    }
    return result;
}
export function projectPhysicalStock<T extends MaterializedStock>(stock: T): T {
    const quantities = looseQuantities(stock.lots);
    const food: Record<string, number> = Object.fromEntries(
        Object.keys(stock.food).map((id) => [id, 0]),
    );
    const materials: Record<string, number> = Object.fromEntries(
        Object.keys(stock.materials).map((id) => [id, 0]),
    );
    for (const [id, quantity] of Object.entries(quantities))
        (constructionGood(id) ? materials : food)[id] = quantity;
    return { ...stock, food, materials };
}
// Cell maps are loose-stock projections. Existing callers write quantity deltas
// through this boundary; lots own identity and quantity after materialization.
export function materializeStock<T extends PhysicalStock>(
    stock: T,
    tileId: string,
): T & MaterializedStock {
    let nextLotId = stock.nextLotId ?? 1;
    let lots = [...(stock.lots ?? [])];
    const before = looseQuantities(lots);
    const desired: Readonly<Record<string, number | undefined>> = {
        ...stock.food,
        ...stock.materials,
    };
    for (const id of new Set([
        ...Object.keys(before),
        ...Object.keys(desired),
    ])) {
        const delta = (desired[id] ?? 0) - (before[id] ?? 0);
        if (id === SACK_ID && Math.abs(delta) > WORK_TOLERANCE)
            throw new Error(
                "Container quantities require the container lifecycle API.",
            );
        assertResourceQuantity(id, desired[id] ?? 0);
        if (delta > WORK_TOLERANCE) {
            const lotId = `lot:${tileId}:${nextLotId++}`;
            lots.push({
                id: lotId,
                originId: lotId,
                goodId: id,
                quantity: delta,
                containerId: null,
                reservations: {},
            });
        } else if (delta < -WORK_TOLERANCE) {
            let remaining = -delta;
            lots = lots.flatMap((lot) => {
                if (
                    lot.goodId !== id ||
                    lot.containerId !== null ||
                    remaining <= WORK_TOLERANCE
                )
                    return [lot];
                const amount = Math.min(
                    remaining,
                    lot.quantity - reservedLotQuantity(lot),
                );
                remaining -= amount;
                return lot.quantity - amount <= WORK_TOLERANCE
                    ? []
                    : [{ ...lot, quantity: lot.quantity - amount }];
            });
            if (remaining > WORK_TOLERANCE)
                throw new Error("Stock is reserved or unavailable: " + id);
        }
    }
    const result = {
        ...stock,
        lots,
        containers: stock.containers ?? [],
        nextLotId,
    };
    validatePhysicalStock(result);
    validateContainerLoads(result);
    return projectPhysicalStock(result);
}
export function validatePhysicalStock(stock: MaterializedStock): void {
    const ids = [...stock.lots, ...stock.containers].map((node) => node.id);
    if (new Set(ids).size !== ids.length)
        throw new Error("Duplicate inventory identity.");
    const containers = new Map(
        stock.containers.map((container) => [container.id, container]),
    );
    for (const container of stock.containers) {
        const definition = container.definition;
        for (const quantity of [
            definition.tareMassKg,
            definition.payloadKg,
            definition.capacityLitres,
            definition.externalVolumeLitres,
        ])
            if (!Number.isFinite(quantity) || quantity < 0)
                throw new Error(
                    "Invalid container dimensions: " + container.id,
                );
        const visited = new Set([container.id]);
        let parentId = container.parentId;
        while (parentId !== null) {
            if (visited.has(parentId))
                throw new Error("Cyclic container nesting: " + container.id);
            visited.add(parentId);
            const parent = containers.get(parentId);
            if (!parent)
                throw new Error("Missing parent container: " + parentId);
            parentId = parent.parentId;
        }
    }
    for (const lot of stock.lots) {
        if (
            lot.storageLossProgress !== undefined &&
            (!Number.isFinite(lot.storageLossProgress) ||
                lot.storageLossProgress < 0)
        )
            throw new Error("Invalid lot storage progress.");
        assertResourceQuantity(lot.goodId, lot.quantity);
        if (!lot.id || !lot.originId || lot.quantity <= 0)
            throw new Error("Invalid lot identity or quantity.");
        if (lot.containerId !== null && !containers.has(lot.containerId))
            throw new Error("Missing lot container.");
        for (const amount of Object.values(lot.reservations))
            assertResourceQuantity(lot.goodId, amount);
        if (reservedLotQuantity(lot) > lot.quantity + WORK_TOLERANCE)
            throw new Error("Lot is over-reserved.");
    }
}
export function splitLot(
    lot: StockLot,
    quantity: number,
    newId: string,
): readonly [StockLot | null, StockLot] {
    assertResourceQuantity(lot.goodId, quantity);
    if (quantity <= 0 || quantity > lot.quantity + WORK_TOLERANCE)
        throw new Error("Invalid lot split quantity.");
    if (Math.abs(quantity - lot.quantity) <= WORK_TOLERANCE) return [null, lot];
    if (!newId || newId === lot.id)
        throw new Error("Split requires a new identity.");
    // Promised portions follow the first split portion, preserving exact quanta.
    let capacity = quantity;
    const taken: Record<string, number> = {},
        retained: Record<string, number> = {};
    for (const [owner, amount] of Object.entries(lot.reservations)) {
        const share = Math.min(capacity, amount);
        if (share > 0) taken[owner] = share;
        if (amount - share > WORK_TOLERANCE) retained[owner] = amount - share;
        capacity -= share;
    }
    const protectedBefore =
        lot.containerId === null ? reservedLotQuantity(lot) : lot.quantity;
    const protectedTaken =
        lot.containerId === null
            ? Object.values(taken).reduce((sum, amount) => sum + amount, 0)
            : quantity;
    const progress =
        (lot.storageLossProgress ?? 0) *
        (protectedBefore > 0 ? protectedTaken / protectedBefore : 0);
    return [
        {
            ...lot,
            quantity: lot.quantity - quantity,
            reservations: retained,
            storageLossProgress: Math.max(
                0,
                (lot.storageLossProgress ?? 0) - progress,
            ),
        },
        {
            ...lot,
            id: newId,
            quantity,
            reservations: taken,
            storageLossProgress: progress,
        },
    ];
}
export function withdrawLooseStock(
    stock: MaterializedStock,
    goodId: string,
    quantity: number,
    tileId: string,
): LotWithdrawal {
    assertResourceQuantity(goodId, quantity);
    let remaining = quantity,
        nextLotId = stock.nextLotId;
    const lots: StockLot[] = [],
        portions: StockLot[] = [];
    for (const lot of stock.lots) {
        if (
            lot.goodId !== goodId ||
            lot.containerId !== null ||
            remaining <= WORK_TOLERANCE
        ) {
            lots.push(lot);
            continue;
        }
        const amount = Math.min(
            remaining,
            lot.quantity - reservedLotQuantity(lot),
        );
        if (amount <= WORK_TOLERANCE) {
            lots.push(lot);
            continue;
        }
        // Transfers without an owner cannot take another consumer's reservation.
        const free: StockLot = {
            ...lot,
            quantity: amount,
            reservations: {},
            storageLossProgress: 0,
        };
        portions.push({
            ...free,
            id:
                amount === lot.quantity
                    ? lot.id
                    : `lot:${tileId}:${nextLotId++}`,
        });
        if (lot.quantity - amount > WORK_TOLERANCE)
            lots.push({ ...lot, quantity: lot.quantity - amount });
        remaining -= amount;
    }
    if (remaining > WORK_TOLERANCE)
        throw new Error("Insufficient available stock: " + goodId);
    return {
        stock: projectPhysicalStock({ ...stock, lots, nextLotId }),
        portions,
    };
}
