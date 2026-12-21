import { createProcess } from "@wohex/domain-data/economy";
import { EARTH_ID } from "./materials";
import { physicalEntity } from "./physical-entities";
import {
    resourceQuantity,
    cellInventory,
    type CellInventories,
} from "./cell-inventory";
import { advanceCellProcess } from "./process-runtime";

export function disposeExcavatedEarth(
    inventories: CellInventories,
    tileId: string,
): CellInventories {
    const quantity = resourceQuantity(
        cellInventory(inventories, tileId),
        EARTH_ID,
    );
    if (quantity <= 0)
        throw new Error("В клетке нет выкопанного грунта для утилизации.");
    const result = advanceCellProcess({
        inventories,
        tileId,
        budget: { availablePersonDays: 0, usedPersonDays: 0 },
        labourLimit: 0,
        process: createProcess({
            id: "dispose-excavated-earth",
            name: "Утилизация выкопанного грунта",
            inputs: [{ entity: physicalEntity(EARTH_ID), quantity }],
            outputs: [],
            executionMode: "instant",
            requiredPersonDays: 0,
            referenceSkill: 0,
            means: [],
            massBalance: {
                mode: "open",
                reason: "Disposed excavated earth leaves tracked inventories; terrain changes are intentionally untracked.",
            },
        }),
    });
    if (!result.complete)
        throw new Error("Не удалось завершить утилизацию выкопанного грунта.");
    return result.inventories;
}
