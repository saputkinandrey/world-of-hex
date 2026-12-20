import { checkSucceeded } from "@wohex/domain-data/rps/combat";
import {
    DAYS_PER_WEEK,
    type ConsumptionLine,
    type FoodStorageLoss,
} from "@wohex/domain-data/economy";
import {
    consumeWeek,
    addLines,
    sumNutrition,
    type WeeklyConsumption,
    type ResidentConsumption,
} from "./weekly-consumption";
import { advanceActor, type MobilityState } from "./mobility";
import {
    cellInventory,
    availableCellFood,
    foodAfterAvailableWithdrawal,
    setCellInventory,
    totalFood,
    type CellInventories,
} from "./cell-inventory";
import { cellFoodStore } from "./local-food-storage";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";
import type { ResidentDiet } from "./resident-diets";
export interface MobileConsumptionInput {
    elapsedDays: number;
    scenario: FarmsteadScenario;
    mobility: MobilityState;
    inventories: CellInventories;
    diets: readonly ResidentDiet[];
    sites: readonly SettlementSite[];
}
export interface MobileConsumptionResult {
    food: WeeklyConsumption;
    mobility: MobilityState;
    inventories: CellInventories;
    movements: FoodMovement[];
    storageMovements: FoodMovement[];
}
export interface FoodMovement {
    tileId: string;
    resourceId: string;
    direction: "input";
    quantity: number;
}
export function consumeMobileWeek(
    input: MobileConsumptionInput,
): MobileConsumptionResult {
    let inventories = input.inventories;
    let mobility = input.mobility;
    const reports = new Map<string, ResidentConsumption>();
    const losses = new Map<string, FoodStorageLoss>();
    const movements: FoodMovement[] = [];
    const storageMovements: FoodMovement[] = [];
    for (let day = 1; day <= DAYS_PER_WEEK; day++) {
        // One meal allocation at the start of each calendar day, then movement.
        // Each resident belongs to exactly one group, including unavailable route/transport.
        const groups = new Map<string, string[]>();
        for (const resident of input.scenario.residents) {
            const actor = mobility.actors.find(
                (actor) => actor.id === resident.id,
            );
            if (!actor)
                throw new Error("Missing resident position: " + resident.id);
            const position = actor.position;
            const key =
                position.kind === "place" && position.spaceId === "farmstead"
                    ? position.placeId
                    : "";
            groups.set(key, [...(groups.get(key) ?? []), resident.id]);
        }
        for (const tileId of Object.keys(inventories))
            if (!groups.has(tileId)) groups.set(tileId, []);
        for (const [tileId, ids] of groups) {
            const inventory = tileId
                ? cellInventory(inventories, tileId)
                : null;
            const scenario = {
                ...input.scenario,
                residents: input.scenario.residents.filter((resident) =>
                    ids.includes(resident.id),
                ),
            };
            const report = consumeWeek({
                scenario,
                days: 1,
                stock: inventory ? availableCellFood(inventory) : {},
                storageLossProgress: inventory?.storageLossProgress,
                diets: input.diets.filter((diet) =>
                    ids.includes(diet.residentId),
                ),
                sites: [...input.sites],
                store: cellFoodStore(
                    input.scenario,
                    input.sites,
                    tileId || input.scenario.settlementTileId,
                    inventory?.food ?? {},
                ),
            });
            if (
                inventory &&
                (report.lines.some((line) => line.consumed > 0) ||
                    Object.keys(inventory.food).length > 0)
            )
                inventories = setCellInventory(inventories, tileId, {
                    ...inventory,
                    food: foodAfterAvailableWithdrawal(inventory, report.stock),
                    storageLossProgress: report.storageLossProgress,
                });
            for (const entry of report.residents) {
                const previous = reports.get(entry.residentId);
                const days = [
                    ...(previous?.days ?? []),
                    { ...entry.days[0], day },
                ];
                const lines: ConsumptionLine[] = [];
                for (const value of days) addLines(lines, value.lines);
                const totals = sumNutrition(days);
                reports.set(entry.residentId, {
                    residentId: entry.residentId,
                    days,
                    lines,
                    ...totals,
                });
            }
            for (const line of report.lines)
                if (line.consumed > 0)
                    movements.push({
                        tileId,
                        resourceId: line.goodId,
                        direction: "input",
                        quantity: line.consumed,
                    });
            for (const loss of report.storageLosses) {
                storageMovements.push({
                    tileId,
                    resourceId: loss.goodId,
                    direction: "input",
                    quantity: loss.quantity,
                });
                const previous = losses.get(loss.goodId);
                losses.set(loss.goodId, {
                    ...loss,
                    quantity: loss.quantity + (previous?.quantity ?? 0),
                    massKg: loss.massKg + (previous?.massKg ?? 0),
                });
            }
        }
        mobility = {
            actors: mobility.actors.map((actor) => {
                if (
                    !actor.profile ||
                    actor.journey?.mode !== "hiking" ||
                    actor.journey.paused
                )
                    return advanceActor(actor, 1);
                const resident = input.scenario.residents.find(
                    (resident) => resident.id === actor.id,
                );
                if (!resident) return advanceActor(actor, 1); // External owner supplies animal skills.
                let seed = Math.floor(input.elapsedDays + day);
                for (const char of actor.id)
                    seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
                let roll = 0;
                for (let die = 0; die < 3; die++) {
                    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                    roll += 1 + Math.floor((seed / 4294967296) * 6);
                }
                return advanceActor(
                    {
                        ...actor,
                        profile: {
                            ...actor.profile,
                            hikingSucceeded: checkSucceeded(
                                roll,
                                resident.attributes.HT - 5,
                            ),
                        },
                    },
                    1,
                );
            }),
        };
    }
    const residents = input.scenario.residents.map(
        (resident) => reports.get(resident.id)!,
    );
    const lines: ConsumptionLine[] = [];
    for (const resident of residents) addLines(lines, resident.lines);
    const days = Array.from({ length: DAYS_PER_WEEK }, (_, index) => ({
        day: index + 1,
        ...sumNutrition(residents.map((resident) => resident.days[index])),
    }));
    return {
        inventories,
        mobility,
        movements,
        storageMovements,
        food: {
            stock: totalFood(inventories),
            residents,
            lines,
            days,
            ...sumNutrition(residents),
            storageLosses: [...losses.values()],
            storageLossProgress:
                cellInventory(inventories, input.scenario.settlementTileId)
                    .storageLossProgress ?? {},
        },
    };
}
