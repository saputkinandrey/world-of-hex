import { initialCellQuality } from "./cell-quality";
import { MINIMUM_PROGRESS_PERSON_DAYS } from "./work-profile";
import { physicalEntity } from "./physical-entities";
import { type ProcessDefinition } from "@wohex/domain-data/economy";
import type { FarmsteadScenario, ForestQuality } from "./scenario-types";
import { TIMBER_ID, OFFCUTS_ID, TIMBER_KG_PER_PERSON_DAY } from "./materials";
import { NATURAL_TIMBER_ID, forestResourceProfile } from "./forest-resources";

// The rounded LTC3 prepared-post rate is the combined reference throughput.
// It is not added to an independent raw-wood rate (which would count work twice).
export function loggingProcess(
    personDays: number,
    quality: ForestQuality = initialCellQuality().forest,
): ProcessDefinition {
    const preparedKg = personDays * TIMBER_KG_PER_PERSON_DAY;
    const recoveryKg =
        quality.timberRecoveryShare *
        forestResourceProfile.timberKgPerCubicMeter;
    if (
        !Number.isFinite(recoveryKg) ||
        recoveryKg <= 0 ||
        quality.timberRecoveryShare > 1
    )
        throw new Error("Logging requires a positive timber recovery share.");
    const rawVolume = preparedKg / recoveryKg;
    const rawKg = rawVolume * forestResourceProfile.timberKgPerCubicMeter;
    return {
        id: "cut-and-shape-wood",
        name: "Заготовка и обработка древесины",
        inputs: [
            {
                entity: physicalEntity(NATURAL_TIMBER_ID),
                quantity: rawVolume,
            },
        ],
        outputs: [
            {
                entity: physicalEntity(TIMBER_ID),
                quantity: preparedKg,
            },
            {
                entity: physicalEntity(OFFCUTS_ID),
                quantity: rawKg - preparedKg,
            },
        ],
        means: ["axe"],
        requiredPersonDays: personDays,
        minimumProgressPersonDays: MINIMUM_PROGRESS_PERSON_DAYS,
        referenceSkill: 12,
        executionMode: "active",
    };
}

export interface LoggingState {
    tileId: string | null;
    active: boolean;
}
export function validateLoggingSite(
    tileId: string,
    scenario: FarmsteadScenario,
): void {
    if (
        !scenario.tiles.some(
            (tile) => tile.id === tileId && tile.terrain === "forest",
        )
    )
        throw new Error("Для заготовки древесины выберите лесную клетку.");
}
