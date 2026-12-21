import type { FarmsteadScenario } from "./scenario-types";
import type { MobileActor } from "./mobility";
import { farmsteadRoute, segmentMetersPerDay } from "./mobility";
import { haulingRules, type HaulOrder } from "./hauling";

// Converts reference work units of an existing aggregate order to actual crew time.
// Load and handling size remain the explicit hauling prototype assumptions.
export function haulingWorkRate(
    actor: MobileActor,
    order: HaulOrder,
    scenario: FarmsteadScenario,
): number {
    if (!actor.profile) return 0;
    const route = farmsteadRoute(scenario, order.fromTileId, order.toTileId);
    const loaded = {
        ...actor.profile,
        loadKg: actor.profile.loadKg + haulingRules.loadKg,
        hikingSucceeded: false,
    };
    const unloaded = { ...actor.profile, hikingSucceeded: false };
    let days = haulingRules.handlingMinutes / 60 / haulingRules.hoursPerDay;
    for (const segment of route) {
        const loadedRate = segmentMetersPerDay(loaded, segment, "hiking");
        const emptyRate = segmentMetersPerDay(unloaded, segment, "hiking");
        if (loadedRate <= 0 || emptyRate <= 0) return 0;
        days += segment.meters / loadedRate + segment.meters / emptyRate;
    }
    const referenceDays =
        ((2 * order.distanceMeters) / haulingRules.metersPerHour +
            haulingRules.handlingMinutes / 60) /
        haulingRules.hoursPerDay;
    return referenceDays / days;
}
