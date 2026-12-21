import type { SiteCapabilities } from "./scenario-types";
export function housingIsAvailable(
    capabilities: SiteCapabilities,
    week: number,
): boolean {
    const season = capabilities.housingSeason;
    if (!season) return true;
    if (
        !Number.isInteger(season.firstWeek) ||
        !Number.isInteger(season.lastWeek) ||
        season.firstWeek < 1 ||
        season.lastWeek < season.firstWeek
    )
        throw new Error("Invalid housing season.");
    return week >= season.firstWeek && week <= season.lastWeek;
}
