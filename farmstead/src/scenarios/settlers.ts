import { granaryDefinition } from "@wohex/domain-data/economy";
import { createResidents } from "../residents";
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
import vehiclesSource from "../../../project-sources/vehicles.json";

const MIN_FAMILIES = 1;
const MAX_FAMILIES = 5;
const STARTING_GRAIN_STEP_KG = 10;
const SOURCE_POUNDS_PER_TON = 2000;
const wagon = vehiclesSource.vehicles.find(
    (vehicle) => vehicle.name === "Wagon",
);
if (!wagon) throw new Error("Missing Wagon source definition.");
const WAGON_PAYLOAD_KG =
    Number(wagon.load) * SOURCE_POUNDS_PER_TON * KILOGRAMS_PER_POUND;

// Deterministic per seed; the UI supplies a fresh seed for each new game.
function randomSource(seed: number): () => number {
    let value = seed >>> 0;
    return () => {
        value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
        return value / 4294967296;
    };
}

const INFANT_REDISTRIBUTION_BANDS = [
    "infants",
    "children",
    "teenagers",
] as const;

function redistributeInfants(households: readonly Household[]): Household[] {
    let assigned = 0;
    return households.map((household) => {
        const members: Household["members"] = {
            ...household.members,
            infants: 0,
        };
        for (let index = 0; index < household.members.infants; index++) {
            const band =
                INFANT_REDISTRIBUTION_BANDS[
                    assigned % INFANT_REDISTRIBUTION_BANDS.length
                ];
            members[band]++;
            assigned++;
        }
        return { ...household, members };
    });
}

export function createSettlerScenario(seed: number): FarmsteadScenario {
    if (!Number.isSafeInteger(seed)) throw new Error("Invalid scenario seed.");
    const random = randomSource(seed);
    const integer = (min: number, max: number) =>
        min + Math.floor(random() * (max - min + 1));
    const sourceAdults = levktry.population.find(
        (group) => group.id === "adults",
    )!.count;
    const households: Household[] = redistributeInfants(
        Array.from(
            { length: integer(MIN_FAMILIES, MAX_FAMILIES) },
            (_, index) => {
                // Household size is a prototype assumption; age proportions and
                // labour/consumption coefficients come from the Levktry snapshot.
                const adults = integer(2, 4);
                return {
                    id: `household-${index + 1}`,
                    name: `Семья ${index + 1}`,
                    members: Object.fromEntries(
                        levktry.population.map((group) => {
                            const expected =
                                (adults * group.count) / sourceAdults;
                            return [
                                group.id,
                                group.id === "adults"
                                    ? adults
                                    : Math.floor(expected) +
                                      (random() < expected % 1 ? 1 : 0),
                            ];
                        }),
                    ),
                };
            },
        ),
    );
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
    const residents = createResidents(households, seed);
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
    const initialGrainKg =
        Math.ceil((halfYearKg + seedKg) / STARTING_GRAIN_STEP_KG) *
        STARTING_GRAIN_STEP_KG;
    const wagons = Math.max(
        households.length,
        Math.ceil(initialGrainKg / WAGON_PAYLOAD_KG),
    );
    return {
        ...levktry,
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
