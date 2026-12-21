import { physicalEntity } from "../src/physical-entities";
import { format, formatMass } from "./format";
import { tradeStockLabel } from "./trade-amount";

// Quantities stay in the entity's native units; only this boundary formats them.
export function resourceAmountLabel(id: string, quantity: number): string {
    const entity = physicalEntity(id);
    if (entity.kind === "good") return tradeStockLabel(id, quantity);
    if (entity.unitMassKg === null)
        return `${format(quantity)} ${entity.unitLabel ?? "м²"}`;
    return `${formatMass(quantity * entity.unitMassKg)} ${entity.unitLabel ?? "кг"}`;
}
