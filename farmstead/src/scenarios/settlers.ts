import { granaryDefinition } from "@wohex/domain-data/economy";
import { createAlkiopolisFamilies } from "./alkiopolis-families";
import { initialCellQuality, initialRiverFlow } from "../cell-quality";
import {
    calculateFieldPlan,
    DAYS_PER_WEEK,
    KILOGRAMS_PER_POUND,
    MONTHS_PER_YEAR,
    WEEKS_PER_MONTH,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario, Household, MapTile } from "../scenario-types";
import { levktry } from "./levktry";
import { weeklyGrainRequirementKg } from "../grain-ration";
import { getGoodMassKg } from "../catalog";
import { quoteExpedition, WAGON_PAYLOAD_KG } from "../expedition";
import type { ExpeditionOrder } from "../expedition";

const STARTING_GRAIN_STEP_KG = 10;
// Deterministic per seed; the UI supplies a fresh seed for each new game.
function randomSource(seed: number): () => number {
    let value = seed >>> 0;
    return () => {
        value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
        return value / 4294967296;
    };
}

export interface CaravanSelection {
    worldRoute?: import("../world-routing").WorldRoute;
    householdIds: readonly string[];
    grainKg?: number;
    order?: ExpeditionOrder;
}

export function createSettlerScenario(
    seed: number,
    selection?: CaravanSelection,
): FarmsteadScenario {
    if (!Number.isSafeInteger(seed)) throw new Error("Invalid scenario seed.");
    const random = randomSource(seed);
    const integer = (min: number, max: number) =>
        min + Math.floor(random() * (max - min + 1));
    const families = createAlkiopolisFamilies(seed);
    let households = families.households;
    const allHouseholds = households;
    const availableResidents = families.residents;
    if (selection) {
        const ids = new Set(selection.householdIds);
        if (
            !ids.size ||
            ids.size !== selection.householdIds.length ||
            [...ids].some(
                (id) => !households.some((family) => family.id === id),
            )
        )
            throw new Error("Invalid caravan households.");
        households = households.filter((family) => ids.has(family.id));
    }
    const population = levktry.population.map((group) => ({
        ...group,
        count: households.reduce(
            (sum, family) => sum + family.members[group.id],
            0,
        ),
    }));
    const startX = integer(6, 13);
    const startY = integer(6, 13);
    const startId = `${startX}:${startY}`;
    const tiles: MapTile[] = Array.from(
        { length: levktry.mapWidth * levktry.mapHeight },
        (_, index) => {
            const x = index % levktry.mapWidth;
            const y = Math.floor(index / levktry.mapWidth);
            return {
                id: `${x}:${y}`,
                x,
                y,
                quality: initialCellQuality(),
                riverFlow: x === startX + 3 ? initialRiverFlow() : undefined,
                terrain:
                    x === startX + 3
                        ? "river"
                        : x < startX
                          ? "forest"
                          : Math.abs(x - startX - 1) <= 1 &&
                              Math.abs(y - startY - 3) <= 1
                            ? "hills"
                            : "meadow",
            };
        },
    );
    const residents = availableResidents.filter((resident) =>
        households.some((family) => family.id === resident.householdId),
    );
    const weeklyNeed = weeklyGrainRequirementKg(
        population,
        levktry.crop.goodId,
        residents,
    );
    const halfYearKg = (weeklyNeed * WEEKS_PER_MONTH * MONTHS_PER_YEAR) / 2;
    const fieldPlan = calculateFieldPlan({
        ...levktry.grainPlanning,
        weeklyConsumptionKg: weeklyNeed,
        weeksPerYear: WEEKS_PER_MONTH * MONTHS_PER_YEAR,
        crop: levktry.crop,
        season: levktry.cropSeason,
        fields: [],
    });
    const seedKg =
        fieldPlan.requiredAreaHectares * levktry.crop.seedKgPerHectare;
    const requiredGrainKg =
        Math.ceil((halfYearKg + seedKg) / STARTING_GRAIN_STEP_KG) *
        STARTING_GRAIN_STEP_KG;
    const initialGrainKg = selection?.grainKg ?? requiredGrainKg;
    if (!Number.isFinite(initialGrainKg) || initialGrainKg < requiredGrainKg)
        throw new Error(
            "Caravan grain is below the required food and seed reserve.",
        );
    const order = selection?.order;
    const quote = order
        ? quoteExpedition(
              allHouseholds,
              selection!.householdIds,
              requiredGrainKg,
              order,
          )
        : null;
    if (quote?.errors.length) throw new Error(quote.errors.join(" "));
    if (order && order.grainKg !== initialGrainKg)
        throw new Error("Grain and order disagree.");
    const wagons = order?.wagons.length ?? 0;
    return {
        ...levktry,
        expedition:
            order && quote
                ? {
                      worldRoute: selection?.worldRoute,
                      founderIds: allHouseholds.map((f) => f.id),
                      capital: quote.capital,
                      spent: quote.total,
                      money: quote.remaining,
                      order,
                  }
                : undefined,
        id: `settlers-${seed}`,
        version: "0.3.0",
        name: "Новый хутор",
        settlementTileId: startId,
        population,
        households,
        residents,
        fields: [],
        tiles,
        sites: [
            {
                id: "starting-caravan",
                name: `Обоз · ${wagons} повозок`,
                kind: "caravan",
                artId: "caravan",
                tileId: startId,
                // Mobile shelter does not claim construction land in this prototype.
                areaSquareMeters: 0,
                capabilities: {
                    housingCapacity: residents.length,
                    housingSeason: {
                        firstWeek: levktry.cropSeason.firstWeek,
                        lastWeek: levktry.cropSeason.lastWeek,
                    },
                    foodStorage: {
                        capacityKg: wagons * WAGON_PAYLOAD_KG,
                        monthlyLossRate:
                            granaryDefinition.grainStorage.monthlyLossRate,
                    },
                },
            },
        ],
        initialElapsedDays: (levktry.cropSeason.firstWeek - 1) * DAYS_PER_WEEK,
        initialStock: {
            [levktry.crop.goodId]:
                initialGrainKg / getGoodMassKg(levktry.crop.goodId),
        },
        initialRation: levktry.initialRation.filter(
            (line) =>
                line.goodId === levktry.crop.goodId ||
                line.goodId === "resource-water",
        ),
    };
}
