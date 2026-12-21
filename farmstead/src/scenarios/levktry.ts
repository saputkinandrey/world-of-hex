import { areaFoodStorage } from "../site-storage";
import { tradeUnit } from "../trade-units";
import { WATER_NUTRITION_UNIT_LITRES } from "../trade-standards";
import { createResidents } from "../residents";
import { HECTARES_PER_ACRE } from "../land-units";
import { initialCellQuality, initialRiverFlow } from "../cell-quality";
import {
    defaultEconomyConfig,
    granaryDefinition,
    summarizePopulation,
    DAYS_PER_WEEK,
    WEEKS_PER_MONTH,
    MONTHS_PER_YEAR,
    SQUARE_METERS_PER_HECTARE,
    calculateFieldPlan,
} from "@wohex/domain-data/economy";
import familySource from "../../../project-sources/palladia-families.json";
import coefficientsSource from "../../../domain-admin/config/reference/palladia-family-approximation.json";
import type { FarmsteadScenario, Terrain, MapTile } from "../scenario-types";
import {
    levktryBarley,
    levktryCropSeason,
    grainPlanning,
    terrainRows,
    fieldAreaAcres,
} from "./levktry-agriculture";
import { getGoodMassKg } from "../catalog";
import { weeklyGrainRequirementKg } from "../grain-ration";

const consumer = defaultEconomyConfig.consumers.find(
    (entry) => entry.id === "consumer-domestic-work",
);
if (!consumer) throw new Error("Levktry requires consumer-domestic-work.");

const AGE_BANDS = [
    { key: "senior", band: "Senior", label: "Пожилые", ageFrom: 60, ageTo: 99 },
    { key: "adults", band: "Adult", label: "Взрослые", ageFrom: 16, ageTo: 59 },
    {
        key: "infants",
        band: "Infant",
        label: "Дети 0–5 лет",
        ageFrom: 0,
        ageTo: 5,
    },
    {
        key: "children",
        band: "Child",
        label: "Дети 6–11 лет",
        ageFrom: 6,
        ageTo: 11,
    },
    {
        key: "teenagers",
        band: "Teenager",
        label: "Подростки",
        ageFrom: 12,
        ageTo: 15,
    },
];

const population = AGE_BANDS.map((band) => {
    const source = familySource.clanRandomizer.categories.find(
        (entry) => entry.key === band.key,
    );
    const coefficients = coefficientsSource.bands.find(
        (entry) => entry.band === band.band,
    );
    if (!source || !coefficients)
        throw new Error(`Missing population source: ${band.key}`);
    return {
        id: band.key,
        count: source.levktry.value,
        consumer,
        ageBand: {
            band: band.label,
            ageFrom: band.ageFrom,
            ageTo: band.ageTo,
            workforceMultiplier: coefficients.workforceMultiplier,
            consumptionMultiplier: coefficients.consumptionMultiplier,
        },
    };
});
const terrainKeys: Record<string, Terrain> = {
    F: "forest",
    M: "meadow",
    S: "settlement",
    R: "river",
    H: "hills",
};
const tileSideMeters = 100;
const terrainTiles: MapTile[] = terrainRows.flatMap((row, y) =>
    [...row].map((key, x) => {
        const terrain = terrainKeys[key];
        if (!terrain || row.length !== terrainRows[0].length)
            throw new Error("Invalid Levktry terrain row.");
        return {
            id: `${x}:${y}`,
            x,
            y,
            terrain,
            quality: initialCellQuality(),
            riverFlow: terrain === "river" ? initialRiverFlow() : undefined,
        };
    }),
);
const households = [
    {
        id: "household-1",
        name: "Домохозяйство I",
        members: { adults: 4, infants: 10, children: 2, teenagers: 2 },
    },
    {
        id: "household-2",
        name: "Домохозяйство II",
        members: { adults: 4, infants: 10, children: 2, teenagers: 2 },
    },
    {
        id: "household-3",
        name: "Домохозяйство III",
        members: { adults: 4, infants: 9, children: 2, teenagers: 2 },
    },
    {
        id: "household-4",
        name: "Домохозяйство IV",
        members: { adults: 4, infants: 9, children: 1, teenagers: 2 },
    },
];

const residents = createResidents(households, 0);
const fieldAreaHectares = fieldAreaAcres * HECTARES_PER_ACRE;
const tileAreaHectares = tileSideMeters ** 2 / SQUARE_METERS_PER_HECTARE;
if (fieldAreaHectares > tileAreaHectares)
    throw new Error("The field does not fit inside its terrain cell.");
const requiredFieldCount = Math.ceil(
    calculateFieldPlan({
        ...grainPlanning,
        weeklyConsumptionKg: weeklyGrainRequirementKg(
            population,
            levktryBarley.goodId,
            residents,
        ),
        weeksPerYear: WEEKS_PER_MONTH * MONTHS_PER_YEAR,
        crop: levktryBarley,
        season: levktryCropSeason,
        fields: [],
    }).requiredAreaHectares / fieldAreaHectares,
);
const settlementTile = terrainTiles.find(
    (tile) => tile.terrain === "settlement",
);
if (!settlementTile) throw new Error("Levktry requires a settlement cell.");
const distanceSquared = (tile: MapTile): number =>
    (tile.x - settlementTile.x) ** 2 + (tile.y - settlementTile.y) ** 2;
const candidates = terrainTiles
    .filter((tile) => tile.terrain === "meadow")
    .sort(
        (a, b) =>
            distanceSquared(a) - distanceSquared(b) || a.y - b.y || a.x - b.x,
    );
if (candidates.length < requiredFieldCount)
    throw new Error(
        "Not enough suitable meadow cells for the required fields.",
    );
const selectedFields = new Set(
    candidates.slice(0, requiredFieldCount).map((tile) => tile.id),
);
const tiles: MapTile[] = terrainTiles.map((tile) =>
    selectedFields.has(tile.id)
        ? { ...tile, terrain: "field", fieldId: `field-${tile.x}-${tile.y}` }
        : tile,
);
const fields = tiles
    .filter((tile) => tile.fieldId)
    .map((tile) => ({
        id: tile.fieldId!,
        tileId: tile.id,
        areaHectares: fieldAreaHectares,
    }));
const initialSeedKg =
    fields.reduce((sum, field) => sum + field.areaHectares, 0) *
    levktryBarley.seedKgPerHectare;
const initialFoodGrainKg =
    weeklyGrainRequirementKg(population, levktryBarley.goodId, residents) *
    WEEKS_PER_MONTH *
    MONTHS_PER_YEAR;
const grainUnitMassKg = getGoodMassKg(levktryBarley.goodId);

// Existing prototype granary footprint; storage is derived from this same area.
const GRANARY_AREA_SQUARE_METERS = 14;

export const levktry: FarmsteadScenario = {
    id: "levktry",
    version: "0.2.0",
    name: "Левктры",
    settlementTileId: settlementTile.id,
    biomeId: "temperate-mixed-forest",
    mapWidth: terrainRows[0].length,
    mapHeight: terrainRows.length,
    tileSideMeters,
    crop: levktryBarley,
    cropSeason: levktryCropSeason,
    grainPlanning,
    fields,
    tiles,
    population,
    households,
    residents,
    sites: [
        {
            id: "house-1",
            name: "Жилой дом I",
            kind: "house",
            tileId: settlementTile.id,
            capabilities: { housingCapacity: 18 },
            areaSquareMeters: 36,
        },
        {
            id: "house-2",
            name: "Жилой дом II",
            kind: "house",
            tileId: settlementTile.id,
            capabilities: { housingCapacity: 18 },
            areaSquareMeters: 36,
        },
        {
            id: "house-3",
            name: "Жилой дом III",
            kind: "house",
            tileId: settlementTile.id,
            capabilities: { housingCapacity: 17 },
            areaSquareMeters: 34,
        },
        {
            id: "house-4",
            name: "Жилой дом IV",
            kind: "house",
            tileId: settlementTile.id,
            capabilities: { housingCapacity: 16 },
            areaSquareMeters: 32,
        },
        {
            id: "storehouse-1",
            name: "Общий склад",
            kind: "storehouse",
            capabilities: {},
            areaSquareMeters: 16,
            tileId: settlementTile.id,
        },
        {
            id: "granary-1",
            name: granaryDefinition.name,
            kind: "granary",
            tileId: settlementTile.id,
            capabilities: {
                foodStorage: areaFoodStorage(
                    granaryDefinition,
                    GRANARY_AREA_SQUARE_METERS,
                ),
            },
            areaSquareMeters: GRANARY_AREA_SQUARE_METERS,
            reserveYears: 3,
        },
    ],
    initialStock: {
        [levktryBarley.goodId]:
            (initialSeedKg + initialFoodGrainKg) / grainUnitMassKg,
        "food-peas": 1200,
        "food-cabbage": 800,
        "food-apples": 600,
        "resource-water": 80000,
    },
    initialRation: [
        { goodId: levktryBarley.goodId, dailyQuantity: 0 },
        { goodId: "food-peas", dailyQuantity: 3 },
        { goodId: "food-cabbage", dailyQuantity: 3 },
        { goodId: "food-apples", dailyQuantity: 2 },
        {
            goodId: "resource-water",
            dailyQuantity:
                (Math.round(
                    (consumer.targetWater * WATER_NUTRITION_UNIT_LITRES) /
                        tradeUnit("chous").litres!,
                ) *
                    tradeUnit("chous").litres!) /
                WATER_NUTRITION_UNIT_LITRES,
        },
    ],
};
