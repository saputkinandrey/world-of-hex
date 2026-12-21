import { WORK_TOLERANCE } from "@wohex/domain-data/economy";
import type { MaterializedStock } from "./stock-lots";
import { physicalEntity } from "./physical-entities";
import { packingVolumeLitres } from "./packing-profiles";

export interface ContainerLoad {
    tareMassKg: number;
    contentsMassKg: number;
    totalMassKg: number;
    contentsVolumeLitres: number;
}
function measureContainer(
    stock: MaterializedStock,
    id: string,
    ancestors: ReadonlySet<string>,
): ContainerLoad {
    if (ancestors.has(id)) throw new Error("Cyclic container nesting: " + id);
    const container = stock.containers.find((entry) => entry.id === id);
    if (!container) throw new Error("Container not found: " + id);
    const path = new Set([...ancestors, id]);
    let contentsMassKg = 0,
        contentsVolumeLitres = 0;
    for (const lot of stock.lots.filter((entry) => entry.containerId === id)) {
        const entity = physicalEntity(lot.goodId);
        if (entity.kind !== "good" || entity.unitMassKg === null)
            throw new Error("Not a movable material: " + lot.goodId);
        contentsMassKg += lot.quantity * entity.unitMassKg;
        contentsVolumeLitres += packingVolumeLitres(lot.goodId, lot.quantity);
    }
    for (const child of stock.containers.filter(
        (entry) => entry.parentId === id,
    )) {
        contentsMassKg += measureContainer(stock, child.id, path).totalMassKg;
        contentsVolumeLitres += child.definition.externalVolumeLitres;
    }
    return {
        tareMassKg: container.definition.tareMassKg,
        contentsMassKg,
        totalMassKg: container.definition.tareMassKg + contentsMassKg,
        contentsVolumeLitres,
    };
}
export function containerLoad(
    stock: MaterializedStock,
    id: string,
): ContainerLoad {
    return measureContainer(stock, id, new Set());
}
export function validateContainerLoads(stock: MaterializedStock): void {
    for (const container of stock.containers) {
        const load = containerLoad(stock, container.id);
        if (
            load.contentsMassKg >
                container.definition.payloadKg + WORK_TOLERANCE ||
            load.contentsVolumeLitres >
                container.definition.capacityLitres + WORK_TOLERANCE
        )
            throw new Error("Container capacity exceeded: " + container.id);
        for (const lot of stock.lots.filter(
            (entry) => entry.containerId === container.id,
        ))
            if (!container.definition.compatibleGoods.includes(lot.goodId))
                throw new Error(
                    "Incompatible container contents: " + lot.goodId,
                );
    }
}
