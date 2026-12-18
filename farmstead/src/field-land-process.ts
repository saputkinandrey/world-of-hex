import {
    physicalEntity,
    BUILDABLE_SPACE_ID,
    FIELD_SPACE_ID,
} from "./physical-entities";
import { cellInventory, type CellInventories } from "./cell-inventory";
import { transformCell } from "./process-runtime";
export function releaseFieldSpace(
    inventories: CellInventories,
    tileId: string,
    releasedArea?: number,
): CellInventories {
    const area =
        releasedArea ??
        cellInventory(inventories, tileId).naturalResources[FIELD_SPACE_ID] ??
        0;
    return transformCell({
        id: "release-field-space",
        inventories,
        tileId,
        inputs: [{ entity: physicalEntity(FIELD_SPACE_ID), quantity: area }],
        outputs: [
            { entity: physicalEntity(BUILDABLE_SPACE_ID), quantity: area },
        ],
    });
}
