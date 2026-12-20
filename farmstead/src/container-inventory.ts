import { WORK_TOLERANCE } from "@wohex/domain-data/economy";
import {
    cellInventory,
    setCellInventory,
    resourceQuantity,
    type CellInventories,
    type CellInventory,
} from "./cell-inventory";
import {
    materializeStock,
    projectPhysicalStock,
    splitLot,
    reservedLotQuantity,
    type StockContainer,
    type StockLot,
    type MaterializedStock,
} from "./stock-lots";
export { containerLoad, type ContainerLoad } from "./container-load";

export interface StockPosition {
    kind: "place";
    spaceId: string;
    placeId: string;
}
export interface UnavailableStockPosition {
    kind: "route" | "transport";
}
export interface StockAccessRequest {
    goodId: string;
    quantity: number;
    consumerPosition: StockPosition | UnavailableStockPosition;
    reservationId?: string;
}
export interface StockPortionRequest {
    tileId: string;
    lotId: string;
    quantity: number;
    consumerPosition: StockPosition | UnavailableStockPosition;
    reservationId?: string;
}
export interface StockAccessPortion {
    lotId: string;
    tileId: string;
    quantity: number;
    containerIds: string[];
}
export interface StockAccess {
    physicalQuantity: number;
    availableQuantity: number;
    portions: StockAccessPortion[];
    requiredActions: readonly string[];
}
function containerIn(stock: MaterializedStock, id: string): StockContainer {
    const container = stock.containers.find((entry) => entry.id === id);
    if (!container) throw new Error("Container not found: " + id);
    return container;
}
function writeStock(
    inventories: CellInventories,
    tileId: string,
    stock: CellInventory & MaterializedStock,
): CellInventories {
    const next = materializeStock(projectPhysicalStock(stock), tileId);
    return setCellInventory(inventories, tileId, next);
}
export function queryStockAccess(
    inventories: CellInventories,
    request: StockAccessRequest,
): StockAccess {
    if (!Number.isFinite(request.quantity) || request.quantity < 0)
        throw new Error("Invalid access quantity.");
    const portions: StockAccessPortion[] = [];
    const actions = new Set<string>();
    let physicalQuantity = 0,
        availableQuantity = 0;
    for (const [tileId, inventory] of Object.entries(inventories)) {
        const stock = materializeStock(inventory, tileId);
        for (const lot of stock.lots.filter(
            (entry) => entry.goodId === request.goodId,
        )) {
            physicalQuantity += lot.quantity;
            const containerIds: string[] = [];
            let parentId = lot.containerId;
            while (parentId !== null) {
                containerIds.push(parentId);
                parentId = containerIn(stock, parentId).parentId;
            }
            const quantity = Math.max(
                0,
                lot.quantity - reservedLotQuantity(lot, request.reservationId),
            );
            const local =
                request.consumerPosition.kind === "place" &&
                request.consumerPosition.spaceId === "farmstead" &&
                request.consumerPosition.placeId === tileId;
            if (quantity <= WORK_TOLERANCE) continue;
            if (!local) actions.add("relocate-consumer-or-deliver");
            if (containerIds.length) actions.add("unpack");
            if (local && !containerIds.length) availableQuantity += quantity;
            portions.push({ lotId: lot.id, tileId, quantity, containerIds });
        }
    }
    return {
        physicalQuantity,
        availableQuantity,
        portions,
        requiredActions: [...actions],
    };
}
export function addStockContainer(
    inventories: CellInventories,
    tileId: string,
    container: StockContainer,
): CellInventories {
    for (const cell of Object.values(inventories))
        if (
            cell.containers?.some((entry) => entry.id === container.id) ||
            cell.lots?.some((entry) => entry.id === container.id)
        )
            throw new Error("Duplicate inventory identity.");
    const stock = materializeStock(cellInventory(inventories, tileId), tileId);
    return writeStock(inventories, tileId, {
        ...stock,
        containers: [...stock.containers, container],
    });
}
export function relocateLot(
    inventories: CellInventories,
    tileId: string,
    lotId: string,
    quantity: number,
    containerId: string | null,
): CellInventories {
    const stock = materializeStock(cellInventory(inventories, tileId), tileId);
    const lot = stock.lots.find((entry) => entry.id === lotId);
    if (!lot) throw new Error("Lot not found: " + lotId);
    if (lot.containerId === containerId)
        throw new Error("Lot already has the requested location.");
    if (containerId !== null) {
        const target = containerIn(stock, containerId);
        if (target.condition !== "usable")
            throw new Error("Container is damaged.");
        if (target.parentId !== null)
            throw new Error("Extract the enclosing container first.");
    }
    if (
        lot.containerId !== null &&
        containerIn(stock, lot.containerId).parentId !== null
    )
        throw new Error("Extract the enclosing container first.");
    const newId = `lot:${tileId}:${stock.nextLotId}`;
    const [retained, split] = splitLot(lot, quantity, newId);
    const portion = { ...split };
    const storageLossProgress = { ...stock.storageLossProgress };
    const free = portion.quantity - reservedLotQuantity(portion);
    if (containerId !== null) {
        const available = resourceQuantity(stock, lot.goodId);
        const carried =
            available > 0
                ? ((storageLossProgress[lot.goodId] ?? 0) * free) / available
                : 0;
        storageLossProgress[lot.goodId] = Math.max(
            0,
            (storageLossProgress[lot.goodId] ?? 0) - carried,
        );
        portion.storageLossProgress =
            (portion.storageLossProgress ?? 0) + carried;
    } else {
        const released =
            ((portion.storageLossProgress ?? 0) * free) / portion.quantity;
        storageLossProgress[lot.goodId] =
            (storageLossProgress[lot.goodId] ?? 0) + released;
        portion.storageLossProgress = Math.max(
            0,
            (portion.storageLossProgress ?? 0) - released,
        );
    }
    return writeStock(inventories, tileId, {
        ...stock,
        storageLossProgress,
        nextLotId: stock.nextLotId + (retained ? 1 : 0),
        lots: [
            ...stock.lots.filter((entry) => entry.id !== lotId),
            ...(retained ? [retained] : []),
            { ...portion, containerId },
        ],
    });
}
export function nestStockContainer(
    inventories: CellInventories,
    tileId: string,
    id: string,
    parentId: string | null,
): CellInventories {
    const stock = materializeStock(cellInventory(inventories, tileId), tileId);
    containerIn(stock, id);
    if (
        parentId !== null &&
        containerIn(stock, parentId).condition !== "usable"
    )
        throw new Error("Container is damaged.");
    return writeStock(inventories, tileId, {
        ...stock,
        containers: stock.containers.map((entry) =>
            entry.id === id ? { ...entry, parentId } : entry,
        ),
    });
}
export function moveStockContainer(
    inventories: CellInventories,
    fromTileId: string,
    toTileId: string,
    id: string,
): CellInventories {
    if (fromTileId === toTileId) return inventories;
    const source = materializeStock(
        cellInventory(inventories, fromTileId),
        fromTileId,
    );
    const target = materializeStock(
        cellInventory(inventories, toTileId),
        toTileId,
    );
    if (containerIn(source, id).parentId !== null)
        throw new Error("Extract the enclosing container first.");
    const descendants = new Set([id]);
    let added = true;
    while (added) {
        added = false;
        for (const entry of source.containers)
            if (
                entry.parentId !== null &&
                descendants.has(entry.parentId) &&
                !descendants.has(entry.id)
            ) {
                descendants.add(entry.id);
                added = true;
            }
    }
    const containers = source.containers.filter((entry) =>
        descendants.has(entry.id),
    );
    const lots = source.lots.filter(
        (entry) =>
            entry.containerId !== null && descendants.has(entry.containerId),
    );
    // Validate both snapshots before publishing either cell/index/observation.
    const nextSource = materializeStock(
        projectPhysicalStock({
            ...source,
            containers: source.containers.filter(
                (entry) => !descendants.has(entry.id),
            ),
            lots: source.lots.filter((entry) => !lots.includes(entry)),
        }),
        fromTileId,
    );
    const nextTarget = materializeStock(
        projectPhysicalStock({
            ...target,
            containers: [...target.containers, ...containers],
            lots: [...target.lots, ...lots],
        }),
        toTileId,
    );
    return setCellInventory(
        setCellInventory(inventories, fromTileId, nextSource),
        toTileId,
        nextTarget,
    );
}
export function reserveLot(
    inventories: CellInventories,
    tileId: string,
    lotId: string,
    owner: string,
    quantity: number,
): CellInventories {
    if (!owner) throw new Error("Reservation requires an owner.");
    const stock = materializeStock(cellInventory(inventories, tileId), tileId);
    if (!stock.lots.some((lot) => lot.id === lotId))
        throw new Error("Lot not found.");
    const storageLossProgress = { ...stock.storageLossProgress };
    return writeStock(inventories, tileId, {
        ...stock,
        storageLossProgress,
        lots: stock.lots.map((lot) => {
            if (lot.id !== lotId) return lot;
            const reservations = { ...lot.reservations };
            if (quantity === 0) delete reservations[owner];
            else reservations[owner] = quantity;
            let progress = lot.storageLossProgress ?? 0;
            if (lot.containerId === null) {
                const before = reservedLotQuantity(lot);
                const after = Object.values(reservations).reduce(
                    (sum, amount) => sum + amount,
                    0,
                );
                const delta = after - before;
                const available = resourceQuantity(stock, lot.goodId);
                if (delta > 0 && available > 0) {
                    const carried =
                        ((storageLossProgress[lot.goodId] ?? 0) * delta) /
                        available;
                    progress += carried;
                    storageLossProgress[lot.goodId] = Math.max(
                        0,
                        (storageLossProgress[lot.goodId] ?? 0) - carried,
                    );
                } else if (delta < 0 && before > 0) {
                    const released = (progress * -delta) / before;
                    progress -= released;
                    storageLossProgress[lot.goodId] =
                        (storageLossProgress[lot.goodId] ?? 0) + released;
                }
            }
            return { ...lot, reservations, storageLossProgress: progress };
        }),
    });
}
export function removeStockContainer(
    inventories: CellInventories,
    tileId: string,
    id: string,
): CellInventories {
    const stock = materializeStock(cellInventory(inventories, tileId), tileId);
    containerIn(stock, id);
    if (
        stock.lots.some((lot) => lot.containerId === id) ||
        stock.containers.some((entry) => entry.parentId === id)
    )
        throw new Error("Cannot remove a non-empty container.");
    return writeStock(inventories, tileId, {
        ...stock,
        containers: stock.containers.filter((entry) => entry.id !== id),
    });
}
export function consumeAvailablePortion(
    inventories: CellInventories,
    request: StockPortionRequest,
): CellInventories {
    const { tileId, lotId, quantity, reservationId, consumerPosition } =
        request;
    if (
        consumerPosition.kind !== "place" ||
        consumerPosition.spaceId !== "farmstead" ||
        consumerPosition.placeId !== tileId
    )
        throw new Error("Consumer cannot access this stock location.");
    const stock = materializeStock(cellInventory(inventories, tileId), tileId);
    const lot = stock.lots.find((entry) => entry.id === lotId);
    if (
        !lot ||
        lot.containerId !== null ||
        quantity <= 0 ||
        quantity >
            lot.quantity -
                reservedLotQuantity(lot, reservationId) +
                WORK_TOLERANCE
    )
        throw new Error("Portion is not available to this consumer.");
    const reservations = { ...lot.reservations };
    if (reservationId) {
        const remaining = Math.max(
            0,
            (reservations[reservationId] ?? 0) - quantity,
        );
        if (remaining > 0) reservations[reservationId] = remaining;
        else delete reservations[reservationId];
    }
    const lots: StockLot[] = stock.lots.flatMap((entry) =>
        entry.id !== lotId
            ? [entry]
            : entry.quantity - quantity <= WORK_TOLERANCE
              ? []
              : [
                    {
                        ...entry,
                        quantity: entry.quantity - quantity,
                        reservations,
                        storageLossProgress:
                            reservedLotQuantity(lot) > 0
                                ? ((lot.storageLossProgress ?? 0) *
                                      Object.values(reservations).reduce(
                                          (sum, amount) => sum + amount,
                                          0,
                                      )) /
                                  reservedLotQuantity(lot)
                                : 0,
                    },
                ],
    );
    return writeStock(inventories, tileId, { ...stock, lots });
}
