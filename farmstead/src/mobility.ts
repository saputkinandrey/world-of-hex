import { KILOGRAMS_PER_POUND } from "@wohex/domain-data/economy";
import { haulingRoute } from "./hauling-paths";
import type { FarmsteadScenario } from "./scenario-types";

export interface PlacePosition {
    kind: "place";
    spaceId: string;
    placeId: string;
}
export interface RouteSegment {
    from: PlacePosition;
    to: PlacePosition;
    meters: number;
    terrain: "veryBad" | "bad" | "average" | "good";
    weatherFactor: number;
}
export interface RoutePosition {
    kind: "route";
    spaceId: string;
    routeId: string;
    segmentIndex: number;
    progressMeters: number;
}
export interface TransportPosition {
    kind: "transport";
    transportId: string;
}
export type ActorPosition = PlacePosition | RoutePosition | TransportPosition;
export interface MovementProfile {
    basicMove: number;
    basicLiftKg: number;
    loadKg: number;
    // Supplied by the owner of injury/fatigue state; not physiology simulated here.
    conditionFactor: number;
    hikingSucceeded: boolean;
}
export interface Journey {
    id: string;
    segments: readonly RouteSegment[];
    mode: "local" | "hiking";
    paused: boolean;
}
export interface MobileActor {
    id: string;
    position: ActorPosition;
    profile: MovementProfile | null;
    journey: Journey | null;
    spentDays: number;
    travelledMeters: number;
}
export interface MobilityState {
    actors: readonly MobileActor[];
}
export type TransportLocator = (transportId: string) => ActorPosition;
export const METERS_PER_YARD = 0.9144;
export const METERS_PER_MILE = 1609.344;
const SECONDS_PER_DAY = 86400;
const terrainFactors = { veryBad: 0.2, bad: 0.5, average: 1, good: 1.25 };
const encumbranceLimits = [1, 2, 3, 6, 10];
const encumbranceFactors = [1, 0.8, 0.6, 0.4, 0.2];
export const farmsteadPlace = (placeId: string): PlacePosition => ({
    kind: "place",
    spaceId: "farmstead",
    placeId,
});
export function mobileActor(state: MobilityState, id: string): MobileActor {
    const actor = state.actors.find((actor) => actor.id === id);
    if (!actor) throw new Error("Unknown mobile actor: " + id);
    return actor;
}
export function consumerLocation(
    state: MobilityState,
    id: string,
    locateTransport?: TransportLocator,
): ActorPosition {
    const position = mobileActor(state, id).position;
    if (position.kind !== "transport") return position;
    if (!locateTransport)
        throw new Error(
            "Transport location adapter is required: " + position.transportId,
        );
    const resolved = locateTransport(position.transportId);
    if (resolved.kind === "transport")
        throw new Error(
            "Transport location must resolve to a physical position.",
        );
    return resolved;
}
export function effectiveMove(profile: MovementProfile): number {
    if (
        ![
            profile.basicMove,
            profile.basicLiftKg,
            profile.loadKg,
            profile.conditionFactor,
        ].every(Number.isFinite) ||
        profile.basicMove < 0 ||
        profile.basicLiftKg <= 0 ||
        profile.loadKg < 0 ||
        profile.conditionFactor < 0 ||
        profile.conditionFactor > 1
    )
        throw new Error("Invalid movement profile.");
    const level = encumbranceLimits.findIndex(
        (limit) => profile.loadKg <= limit * profile.basicLiftKg,
    );
    if (level < 0 || profile.basicMove === 0 || profile.conditionFactor === 0)
        return 0;
    // Basic Set p.17: drop fractions, minimum 1 for an otherwise mobile actor.
    return (
        Math.max(1, Math.floor(profile.basicMove * encumbranceFactors[level])) *
        profile.conditionFactor
    );
}
export function segmentMetersPerDay(
    profile: MovementProfile,
    segment: RouteSegment,
    mode: Journey["mode"],
): number {
    if (
        !Number.isFinite(segment.weatherFactor) ||
        segment.weatherFactor <= 0 ||
        segment.weatherFactor > 1
    )
        throw new Error("Invalid weather factor.");
    const move = effectiveMove(profile);
    // B351: daily distance includes preparation and rest. Linear fractional-day allocation is the calendar adapter, not continuous walking.
    if (mode === "hiking")
        return (
            move *
            10 *
            METERS_PER_MILE *
            terrainFactors[segment.terrain] *
            segment.weatherFactor *
            (profile.hikingSucceeded ? 1.2 : 1)
        );
    // B354 local bad footing: half speed. No sustained hiking bonus in local mode.
    return (
        move *
        METERS_PER_YARD *
        SECONDS_PER_DAY *
        (segment.terrain === "bad" || segment.terrain === "veryBad" ? 0.5 : 1) *
        segment.weatherFactor
    );
}
export function replaceActor(
    state: MobilityState,
    actor: MobileActor,
): MobilityState {
    mobileActor(state, actor.id);
    return {
        actors: state.actors.map((entry) =>
            entry.id === actor.id ? actor : entry,
        ),
    };
}
export function setMovementProfile(
    state: MobilityState,
    id: string,
    profile: MovementProfile,
): MobilityState {
    effectiveMove(profile);
    const actor = mobileActor(state, id);
    return replaceActor(state, { ...actor, profile });
}
export function startJourney(
    state: MobilityState,
    id: string,
    journey: Journey,
): MobilityState {
    const actor = mobileActor(state, id);
    if (!actor.profile || effectiveMove(actor.profile) <= 0)
        throw new Error("Участник сейчас не может двигаться.");
    if (!["local", "hiking"].includes(journey.mode))
        throw new Error("Unsupported movement mode.");
    if (actor.position.kind !== "place")
        throw new Error(
            "Сначала завершите текущий путь или покиньте транспорт.",
        );
    if (!journey.segments.length) throw new Error("Empty journey.");
    let previous = actor.position;
    for (const segment of journey.segments) {
        if (
            segment.from.spaceId !== previous.spaceId ||
            segment.from.placeId !== previous.placeId ||
            segment.to.spaceId !== previous.spaceId ||
            !Number.isFinite(segment.meters) ||
            segment.meters <= 0
        )
            throw new Error("Invalid or disconnected route.");
        segmentMetersPerDay(actor.profile, segment, journey.mode);
        previous = segment.to;
    }
    return replaceActor(state, {
        ...actor,
        journey,
        position: {
            kind: "route",
            spaceId: actor.position.spaceId,
            routeId: journey.id,
            segmentIndex: 0,
            progressMeters: 0,
        },
    });
}
export function pauseJourney(
    state: MobilityState,
    id: string,
    paused: boolean,
): MobilityState {
    const actor = mobileActor(state, id);
    if (!actor.journey || actor.position.kind !== "route")
        throw new Error("Нет незавершённого пути.");
    return replaceActor(state, {
        ...actor,
        journey: { ...actor.journey, paused },
    });
}
export function advanceActor(actor: MobileActor, days: number): MobileActor {
    if (!Number.isFinite(days) || days < 0)
        throw new Error("Invalid movement interval.");
    if (
        !actor.journey ||
        actor.journey.paused ||
        actor.position.kind !== "route"
    )
        return actor;
    if (!actor.profile) throw new Error("Journey has no movement profile.");
    let position: ActorPosition = { ...actor.position };
    let remaining = days,
        spent = 0,
        distance = 0;
    while (remaining > 0 && position.kind === "route") {
        const segment: RouteSegment =
            actor.journey.segments[position.segmentIndex];
        if (
            !segment ||
            position.routeId !== actor.journey.id ||
            position.progressMeters < 0 ||
            position.progressMeters >= segment.meters
        )
            throw new Error("Invalid journey progress.");
        const rate = segmentMetersPerDay(
            actor.profile,
            segment,
            actor.journey.mode,
        );
        if (rate === 0) break;
        const needed = (segment.meters - position.progressMeters) / rate;
        const time = Math.min(remaining, needed);
        const meters = Math.min(
            segment.meters - position.progressMeters,
            time * rate,
        );
        spent += time;
        distance += meters;
        remaining -= time;
        if (time >= needed)
            position =
                position.segmentIndex + 1 === actor.journey.segments.length
                    ? segment.to
                    : {
                          ...position,
                          segmentIndex: position.segmentIndex + 1,
                          progressMeters: 0,
                      };
        else {
            position = {
                ...position,
                progressMeters: position.progressMeters + meters,
            };
            break;
        }
    }
    return {
        ...actor,
        position,
        spentDays: actor.spentDays + spent,
        travelledMeters: actor.travelledMeters + distance,
        journey: position.kind === "place" ? null : actor.journey,
    };
}
export function initialMobility(scenario: FarmsteadScenario): MobilityState {
    return {
        actors: scenario.residents.map((resident) => ({
            id: resident.id,
            position: farmsteadPlace(scenario.settlementTileId),
            profile: {
                basicMove: Math.floor(
                    (resident.attributes.DX + resident.attributes.HT) / 4,
                ),
                basicLiftKg:
                    (resident.attributes.ST ** 2 / 5) * KILOGRAMS_PER_POUND,
                loadKg: 0,
                conditionFactor: 1,
                hikingSucceeded: false,
            },
            journey: null,
            spentDays: 0,
            travelledMeters: 0,
        })),
    };
}
// Space adapter only; physical movement above has no dependency on tile topology.
export function farmsteadRoute(
    scenario: FarmsteadScenario,
    from: string,
    to: string,
): RouteSegment[] {
    const tiles = new Map(
        scenario.tiles
            .filter((tile) => tile.terrain !== "river")
            .map((tile) => [tile.id, tile]),
    );
    if (!tiles.has(from) || !tiles.has(to) || from === to)
        throw new Error("Выберите разные доступные сухопутные клетки.");
    const ids = haulingRoute(scenario.tiles, from, to);
    if (!ids)
        throw new Error("Нет сухопутного пути. Переправы не поддерживаются.");
    return ids.slice(1).map((id, index) => ({
        from: farmsteadPlace(ids[index]),
        to: farmsteadPlace(id),
        meters: scenario.tileSideMeters,
        terrain: tiles.get(id)!.terrain === "forest" ? "bad" : "average",
        weatherFactor: 1,
    }));
}
