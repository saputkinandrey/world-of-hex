import { assertResourceQuantity } from "./resource-portions";
import { getFieldPlan } from "./agriculture";
import { getGoodMassKg } from "./catalog";
import type { FarmsteadScenario } from "./scenario-types";
import { resourceMassKg } from "./cell-inventory";
import { physicalEntity } from "./physical-entities";
import { WORK_TOLERANCE } from "@wohex/domain-data/economy";

export interface StockReservation {
    purpose?: "sowing";
    id: string;
    tileId: string;
    goodId: string;
    quantity: number;
}
export interface StockReservationRequest {
    tileId: string;
    goodId: string;
    quantity: number;
}
export function initialStockReservations(
    scenario: FarmsteadScenario,
): StockReservation[] {
    const seedKg = getFieldPlan(scenario).seedKg;
    return seedKg > 0
        ? [
              {
                  purpose: "sowing",
                  id: `stock:${scenario.settlementTileId}:${scenario.crop.goodId}`,
                  tileId: scenario.settlementTileId,
                  goodId: scenario.crop.goodId,
                  quantity: seedKg / getGoodMassKg(scenario.crop.goodId),
              },
          ]
        : [];
}
export function setStockReservation(
    reservations: readonly StockReservation[],
    scenario: FarmsteadScenario,
    request: StockReservationRequest,
): StockReservation[] {
    if (
        !scenario.tiles.some(
            (tile) => tile.id === request.tileId && tile.terrain !== "river",
        )
    )
        throw new Error("Stock reservation requires a dry-land cell.");
    resourceMassKg(request.goodId);
    if (!Number.isFinite(request.quantity) || request.quantity < 0)
        throw new Error("Invalid stock reservation quantity.");
    assertResourceQuantity(request.goodId, request.quantity);
    const id = `stock:${request.tileId}:${request.goodId}`;
    const existing = reservations.find((reservation) => reservation.id === id);
    if (
        (!existing && request.quantity === 0) ||
        (existing &&
            !existing.purpose &&
            existing.quantity === request.quantity)
    )
        return reservations as StockReservation[];
    const rest = reservations.filter((reservation) => reservation.id !== id);
    return request.quantity === 0 ? rest : [...rest, { ...request, id }];
}

export function syncSowingReservation(
    reservations: readonly StockReservation[],
    before: FarmsteadScenario,
    after: FarmsteadScenario,
): StockReservation[] {
    const managed = reservations.find(
        (reservation) => reservation.purpose === "sowing",
    );
    if (managed)
        return [
            ...reservations.filter(
                (reservation) => reservation.id !== managed.id,
            ),
            ...initialStockReservations(after),
        ];
    const manual = reservations.some(
        (reservation) =>
            reservation.tileId === after.settlementTileId &&
            reservation.goodId === after.crop.goodId,
    );
    return !manual && before.fields.length === 0 && after.fields.length > 0
        ? [...reservations, ...initialStockReservations(after)]
        : [...reservations];
}
