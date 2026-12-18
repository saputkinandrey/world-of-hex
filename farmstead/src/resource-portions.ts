import { assertPortionedQuantity } from "@wohex/domain-data/economy";
import { resourceQuantityStep } from "./physical-entities";
export function assertResourceQuantity(goodId: string, quantity: number): void {
    assertPortionedQuantity(quantity, resourceQuantityStep(goodId), goodId);
}
