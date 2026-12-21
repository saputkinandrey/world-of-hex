import type { FarmsteadScenario } from "./scenario-types";
import type { FarmsteadState, WeekReport } from "./simulation";
import {
    defaultEconomyConfig,
    WORK_TOLERANCE,
} from "@wohex/domain-data/economy";
import {
    cellInventory,
    resourceQuantity,
    resourceMassKg,
} from "./cell-inventory";
import { getFood } from "./catalog";

const edibleGoodIds = new Set(
    defaultEconomyConfig.goods
        .filter((good) =>
            defaultEconomyConfig.goodProfiles.some(
                (profile) =>
                    profile.goodType === good.goodType && profile.edible,
            ),
        )
        .map((good) => good.id),
);

export interface FoodInventoryLine {
    goodId: string;
    name: string;
    unit: "кг";
    stored: number;
    availableForFood: number;
    outsideFoodLocation: number;
    food: number;
    seeds: number;
    spoilage: number;
    expense: number;
    incoming: number;
    remaining: number;
    missingFood: number;
    reservationTarget: number;
    reserved: number;
    reservationMissing: number;
    free: number;
}

interface InventoryInput {
    scenario: FarmsteadScenario;
    state: FarmsteadState;
    forecast: WeekReport;
}

export function foodInventoryForecast({
    scenario,
    state,
    forecast,
}: InventoryInput): FoodInventoryLine[] {
    const ids = new Set([
        ...Object.keys(state.stock),
        ...Object.keys(forecast.stock),
        ...state.diets.flatMap((diet) =>
            diet.ration.map((line) => line.goodId),
        ),
        ...state.reservations.map((line) => line.goodId),
        ...forecast.reservations.map((line) => line.goodId),
    ]);
    return [...ids]
        .filter((id) => edibleGoodIds.has(id))
        .map((goodId) => {
            const unitSize = resourceMassKg(goodId);
            const ration = forecast.lines.find(
                (line) => line.goodId === goodId,
            );
            const food = (ration?.consumed ?? 0) * unitSize;
            const seeds =
                goodId === scenario.crop.goodId ? forecast.seedConsumedKg : 0;
            const spoilage = forecast.storageLosses
                .filter((loss) => loss.goodId === goodId)
                .reduce((sum, loss) => sum + loss.quantity * unitSize, 0);
            const stored = (state.stock[goodId] ?? 0) * unitSize;
            const remaining = (forecast.stock[goodId] ?? 0) * unitSize;
            const expense = food + seeds + spoilage;
            // Internal deliveries cancel at the settlement boundary. Production
            // is the mass entering storage, regardless of the producing process.
            const incoming = remaining + expense - stored;
            if (
                incoming <
                -WORK_TOLERANCE * Math.max(1, stored, expense, remaining)
            )
                throw new Error(
                    `Unaccounted food outflow for ${goodId}: ${-incoming} kg`,
                );
            const reservations = forecast.reservations.filter(
                (line) => line.goodId === goodId,
            );
            const reservationTarget = reservations.reduce(
                (sum, line) => sum + line.quantity * unitSize,
                0,
            );
            const reserved = reservations.reduce(
                (sum, line) =>
                    sum +
                    Math.min(
                        line.quantity,
                        resourceQuantity(
                            cellInventory(forecast.inventories, line.tileId),
                            goodId,
                        ),
                    ) *
                        unitSize,
                0,
            );
            const availableForFood =
                resourceQuantity(
                    cellInventory(state.inventories, scenario.settlementTileId),
                    goodId,
                ) * unitSize;
            return {
                goodId,
                name: getFood(goodId).good.name,
                unit: "кг",
                stored,
                availableForFood,
                outsideFoodLocation: Math.max(0, stored - availableForFood),
                food,
                seeds,
                spoilage,
                expense,
                incoming: incoming > WORK_TOLERANCE ? incoming : 0,
                remaining,
                reservationTarget,
                reserved,
                reservationMissing: reservationTarget - reserved,
                free: Math.max(0, remaining - reserved),
                missingFood: (ration?.missing ?? 0) * unitSize,
            };
        });
}
