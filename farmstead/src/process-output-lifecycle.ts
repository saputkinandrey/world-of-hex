import {
    cellInventory,
    setCellInventory,
    type CellInventories,
} from "./cell-inventory";
import { pendingOutputReference } from "./materials";

export interface PendingOutputScope {
    ownerId?: string;
    resourceIds?: readonly string[];
}

// Removing an owner disposes of unfinished output, never finished cell stock.
// Disposed matter crosses the intentionally untracked waste boundary.
export function discardPendingOutputs(
    inventories: CellInventories,
    tileId: string,
    scope: PendingOutputScope,
): CellInventories {
    if (scope.ownerId === undefined && scope.resourceIds === undefined)
        throw new Error(
            "Pending output cleanup requires an owner or resource scope.",
        );
    const cell = cellInventory(inventories, tileId);
    const resources = { ...cell.naturalResources };
    let changed = false;
    for (const id of Object.keys(resources)) {
        const reference = pendingOutputReference(id);
        if (
            !reference ||
            (scope.ownerId !== undefined &&
                reference.ownerId !== scope.ownerId) ||
            (scope.resourceIds !== undefined &&
                !scope.resourceIds.includes(reference.resourceId))
        )
            continue;
        delete resources[id];
        changed = true;
    }
    return changed
        ? setCellInventory(inventories, tileId, {
              ...cell,
              naturalResources: resources,
          })
        : inventories;
}
