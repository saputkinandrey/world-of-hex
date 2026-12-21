import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const base = "../../tmp/commonjs/farmstead/src/";
const { createSettlerScenario } = require(base + "scenarios/settlers.js");
const { WAGON_PAYLOAD_KG } = require(base + "expedition.js");
const { getGoodMassKg } = require(base + "catalog.js");

// Ten families give roughly the 29 residents the settlement tests need.
const FAMILY_COUNT = 10;
const OXEN_PER_WAGON = 2;
// Required grain is a multiple of this step; rounding removes unit-conversion noise.
const GRAIN_STEP_KG = 10;

/** A valid purchase for the first families: required grain and enough teams. */
export function caravanSelection(seed, familyCount = FAMILY_COUNT) {
    const householdIds = createSettlerScenario(seed)
        .households.slice(0, familyCount)
        .map((family) => family.id);
    const { crop, initialStock } = createSettlerScenario(seed, {
        householdIds,
    });
    const grainKg =
        Math.round(
            (initialStock[crop.goodId] * getGoodMassKg(crop.goodId)) /
                GRAIN_STEP_KG,
        ) * GRAIN_STEP_KG;
    const wagons = Array.from(
        { length: Math.ceil(grainKg / WAGON_PAYLOAD_KG) },
        (_, wagon) => ({
            id: `wagon-${wagon + 1}`,
            oxIds: Array.from(
                { length: OXEN_PER_WAGON },
                (_, ox) => `ox-${wagon * OXEN_PER_WAGON + ox + 1}`,
            ),
        }),
    );
    const oxen = wagons.flatMap((wagon) =>
        wagon.oxIds.map((id) => ({ id, condition: "healthy" })),
    );
    return { householdIds, grainKg, order: { grainKg, wagons, oxen } };
}

export function createCaravanScenario(seed, familyCount) {
    return createSettlerScenario(seed, caravanSelection(seed, familyCount));
}
