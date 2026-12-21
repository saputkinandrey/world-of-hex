import { findWorldRoute } from "./world-pathfinding";
import {
    segmentMetersPerDay,
    type MovementProfile,
    type RouteSegment,
} from "./mobility";
import { WAGON_PAYLOAD_KG } from "./expedition";
import type { ExpeditionOrder } from "./expedition";
import type { Resident } from "./scenario-types";

import { worldTargets } from "./world-map-data";
import type { MapPoint } from "./world-map-data";
export {
    worldTargets,
    worldCity,
    WORLD_METERS_PER_PIXEL,
} from "./world-map-data";
export type { MapPoint } from "./world-map-data";
export interface WorldLeg extends RouteSegment {
    points: MapPoint[];
    bridge: boolean;
    days: number;
}
export interface WorldRoute {
    targetId: string;
    legs: WorldLeg[];
    meters: number;
    days: number;
}
export interface RouteForecast {
    route: WorldRoute | null;
    error: string | null;
}
// Prototype: walking families and healthy ox wagons, Move capped at 2;
// no hiking roll, fair weather. Terrain factors and daily rest use mobility.ts.
export function caravanRoute(
    targetId: string,
    residents: readonly Resident[],
    order: ExpeditionOrder,
): RouteForecast {
    if (!worldTargets.some((t) => t.id === targetId))
        return { route: null, error: "Выберите разведанное место." };
    if (!residents.length)
        return { route: null, error: "Выберите семьи для расчёта скорости." };
    if (
        !order.wagons.length ||
        order.wagons.some(
            (w) =>
                w.oxIds.length !== 2 ||
                w.oxIds.some((id) => !order.oxen.some((o) => o.id === id)),
        )
    )
        return {
            route: null,
            error: "Нет проходимого обоза: назначьте упряжи.",
        };
    const move = Math.min(
        2,
        ...residents.map((r) =>
            Math.floor((r.attributes.DX + r.attributes.HT) / 4),
        ),
    );
    if (move <= 0) return { route: null, error: "Состав не может двигаться." };
    const profile: MovementProfile = {
        basicMove: move,
        basicLiftKg: 100,
        loadKg: 0,
        conditionFactor: Math.max(
            0.1,
            1 -
                (0.25 * order.grainKg) /
                    (order.wagons.length * WAGON_PAYLOAD_KG),
        ),
        hikingSucceeded: false,
    };
    return findWorldRoute(targetId, profile);
}
