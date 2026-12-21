import { housingIsAvailable } from "./site-capabilities";
import type { FarmsteadScenario } from "./scenario-types";
import type { FarmsteadState } from "./simulation";
import { currentWeekOfYear } from "./agriculture";

interface HousingStatus {
    permanentResidents: number;
    seasonalResidents: number;
    unshelteredResidents: number;
}
export function getHousingStatus(
    scenario: FarmsteadScenario,
    state: FarmsteadState,
): HousingStatus {
    const residents = scenario.population.reduce(
        (sum, group) => sum + group.count,
        0,
    );
    for (const site of state.sites)
        if (
            site.capabilities.housingCapacity !== undefined &&
            (!Number.isSafeInteger(site.capabilities.housingCapacity) ||
                site.capabilities.housingCapacity < 0)
        )
            throw new Error(
                "Housing capacity must be a non-negative integer: " + site.id,
            );
    const week = currentWeekOfYear(state.elapsedDays);
    const permanentCapacity = state.sites
        .filter((site) => !site.capabilities.housingSeason)
        .reduce(
            (sum, site) => sum + (site.capabilities.housingCapacity ?? 0),
            0,
        );
    const seasonalCapacity = state.sites
        .filter(
            (site) =>
                site.capabilities.housingSeason &&
                housingIsAvailable(site.capabilities, week),
        )
        .reduce(
            (sum, site) => sum + (site.capabilities.housingCapacity ?? 0),
            0,
        );
    const permanentResidents = Math.min(residents, permanentCapacity);
    const seasonalResidents = Math.min(
        residents - permanentResidents,
        seasonalCapacity,
    );
    return {
        permanentResidents,
        seasonalResidents,
        unshelteredResidents:
            residents - permanentResidents - seasonalResidents,
    };
}
