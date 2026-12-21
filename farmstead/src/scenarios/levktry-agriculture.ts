import { tradeUnit } from "../trade-units";
import { GRAIN_QUANTUM_KG } from "../trade-standards";
import { HECTARES_PER_ACRE } from "../land-units";
import {
    MINIMUM_PROGRESS_PERSON_DAYS,
    MINIMUM_SOWING_AREA_ACRES,
} from "../work-profile";
import type { GrainCrop, CropSeason } from "@wohex/domain-data/economy";

// roleplaying-systems.xlsx / PRODUCTION TABLES, TL2 column E:
// gross E8 = 705 lb/acre; seed E20 = 264 lb/acre;
// sowing E3 = 2.5 person-days/acre; harvesting E4 = 6.
// M4 explicitly uses 500 g/lb in this source. This conversion is local
// to importing its yields, not a redefinition of physical pounds elsewhere.
const SOURCE_KG_PER_POUND = 0.5;
const SEED_KG_PER_ACRE_FROM_SOURCE = 264 * SOURCE_KG_PER_POUND;
const CHOINIX_KG = tradeUnit("choinix").kilograms;
// User amendment: round the seed norm for 0.1 acre to the nearest whole
// choinix (21.12 -> 21). All seed demands derive from this adjusted norm.
const SEED_CHOINIX_PER_SOWING_PORTION = Math.round(
    (SEED_KG_PER_ACRE_FROM_SOURCE * MINIMUM_SOWING_AREA_ACRES) / CHOINIX_KG,
);
export const fieldAreaAcres = 2;
export const levktryBarley: GrainCrop = {
    grainQuantityStepKg: GRAIN_QUANTUM_KG,
    minimumSowingAreaHectares: MINIMUM_SOWING_AREA_ACRES * HECTARES_PER_ACRE,
    minimumProgressPersonDays: MINIMUM_PROGRESS_PERSON_DAYS,
    goodId: "research-barley",
    name: "Яровой ячмень · ТУ 2",
    grossYieldKgPerHectare: (705 * SOURCE_KG_PER_POUND) / HECTARES_PER_ACRE,
    seedKgPerHectare:
        (SEED_CHOINIX_PER_SOWING_PORTION * CHOINIX_KG) /
        (MINIMUM_SOWING_AREA_ACRES * HECTARES_PER_ACRE),
    sowingPersonDaysPerHectare: 2.5 / HECTARES_PER_ACRE,
    harvestingPersonDaysPerHectare: 6 / HECTARES_PER_ACRE,
    // FAO Ecocrop: spring barley 90-120 Earth days. 120/365 of the
    // 90-day Hex year is about 30 days: sowing + growing = 6 weeks.
    // Harvest is spread over at least three weeks; available labour can
    // extend the campaign. Seasonal and standing-loss rules are below.
    phases: { sowingWeeks: 1, growingWeeks: 5, harvestingWeeks: 3 },
    harvestsPerYear: 1,
};

export const grainPlanning = {
    areaStepHectares: HECTARES_PER_ACRE,
    surplusMultiplier: 1.5,
};

// Explicit local climate and loss assumptions, not universal biome norms.
export const levktryCropSeason: CropSeason = {
    firstWeek: 4,
    lastWeek: 13,
    standingGraceWeeks: 1,
    weeklyStandingLossRate: 0.05,
};

// Fixed scenario terrain, not a world generator. Physical extent: 2 x 2 km.
// Meadow cells are candidates; field count and placement are calculated from demand.
export const terrainRows = [
    "FFFFFFFFFFFFFFRFFFFF",
    "FFFFFFFFFFFFFFRFFFFF",
    "FFFFFMMMMMMMMMRFFFFF",
    "FFFFMMMMMMMMMMRFFFFF",
    "FFFMMMMMMMMMMMRFFFFF",
    "FFMMMMMMMMMMMMRFFFFF",
    "FFMMMMMMMMMMMMRFFFFF",
    "FFMMMMMMMMMMMMRFFFFF",
    "FFMMMMMMMMMMMMRFFFFF",
    "FFMMMMMMMMMMMMRFFFFF",
    "FFMMMMMMMMSMMMRFFFFF",
    "FFMMMMMMMMMMMMRFFFFF",
    "FFMMMMMMMMMMMMRFFFFF",
    "FFFMMMMMMMMMMMRFFFFF",
    "FFFFMMMMMMMMMMRFFFFF",
    "FFFFFMMMMMMMMMRFFFFF",
    "HHHFFFFFFFFFFFRFFFFF",
    "HHHHFFFFFFFFFFRFFFFF",
    "HHHHHFFFFFFFFFRFFFFF",
    "HHHHHHFFFFFFFFRFFFFF",
];
