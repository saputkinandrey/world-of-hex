import { DAYS_PER_WEEK } from "@wohex/domain-data/economy";
import { haulingSteps } from "./hauling-paths";
import type { FarmsteadScenario } from "./scenario-types";
import {
    farmsteadRoute,
    segmentMetersPerDay,
    type MobilityState,
    type MobileActor,
} from "./mobility";
export interface LabourSlice {
    productive: number;
    actor?: MobileActor;
    commit: (productive: number) => number;
}
export interface MobileLabour {
    overhead: (tileId: string, productive?: number) => number;
    allocate: (
        tileId: string,
        limit: number,
        eligible?: (actor: MobileActor) => boolean,
        single?: boolean,
    ) => LabourSlice;
}
interface Worker {
    actor: MobileActor;
    factor: number;
    days: number;
    lastTile?: string;
}
interface Portion {
    worker: Worker;
    work: number;
    commute: number;
}
export function createMobileLabour(
    scenario: FarmsteadScenario,
    mobility: MobilityState,
    occupiedDays: ReadonlyMap<string, number> = new Map(),
): MobileLabour {
    const workers: Worker[] = scenario.residents
        .map((resident) => ({
            actor: mobility.actors.find((actor) => actor.id === resident.id)!,
            factor: Math.max(
                0,
                scenario.population.find(
                    (group) => group.id === resident.ageBandId,
                )!.ageBand.workforceMultiplier,
            ),
            days: Math.max(
                0,
                DAYS_PER_WEEK - (occupiedDays.get(resident.id) ?? 0),
            ),
        }))
        .filter(
            (worker) =>
                worker.factor > 0 &&
                worker.actor.position.kind === "place" &&
                !worker.actor.journey,
        );
    const costs = new Map<string, number>();
    const commuteDays = (worker: Worker, tileId: string): number => {
        if (worker.lastTile === tileId) return 0;
        const actor = worker.actor;
        if (
            actor.position.kind !== "place" ||
            actor.position.spaceId !== "farmstead"
        )
            return Infinity;
        if (actor.position.placeId === tileId) return 0;
        const key = `${actor.id}:${tileId}`;
        if (costs.has(key)) return costs.get(key)!;
        if (!actor.profile) return Infinity;
        if (
            haulingSteps(scenario.tiles, actor.position.placeId, tileId) ===
            null
        ) {
            costs.set(key, Infinity);
            return Infinity;
        }
        const route = farmsteadRoute(scenario, actor.position.placeId, tileId);
        const cost = route.reduce(
            (sum, segment) =>
                sum +
                (2 * segment.meters) /
                    segmentMetersPerDay(
                        { ...actor.profile!, hikingSucceeded: false },
                        segment,
                        "hiking",
                    ),
            0,
        );
        costs.set(key, cost);
        return cost;
    };
    const candidates = (tileId: string): Worker[] =>
        workers.filter((worker) => worker.days > commuteDays(worker, tileId));
    return {
        overhead: (tileId, productive = 1) => {
            let remaining = productive,
                travel = 0;
            for (const worker of candidates(tileId)) {
                const commute = commuteDays(worker, tileId);
                const work = Math.min(
                    worker.days - commute,
                    remaining / worker.factor,
                );
                if (work <= 0) continue;
                travel += commute * worker.factor;
                remaining -= work * worker.factor;
                if (remaining <= 1e-9) break;
            }
            return travel;
        },
        allocate: (tileId, limit, eligible, single = false) => {
            let travel = 0,
                productive = 0;
            const portions: Portion[] = [];
            for (const worker of candidates(tileId)) {
                if (eligible && !eligible(worker.actor)) continue;
                const commute = commuteDays(worker, tileId);
                const work = Math.min(
                    worker.days - commute,
                    (limit - productive - travel) / worker.factor - commute,
                );
                if (work <= 0) continue;
                portions.push({ worker, work, commute });
                productive += work * worker.factor;
                travel += commute * worker.factor;
                if (single || productive + travel >= limit - 1e-9) break;
            }
            return {
                productive,
                actor: portions[0]?.worker.actor,
                commit: (used) => {
                    let left = used,
                        chargedTravel = 0;
                    for (const portion of portions) {
                        const work = Math.min(
                            left / portion.worker.factor,
                            portion.work,
                        );
                        if (work > 0) {
                            portion.worker.days -= work + portion.commute;
                            portion.worker.lastTile = tileId;
                            chargedTravel +=
                                portion.commute * portion.worker.factor;
                        }
                        left -= work * portion.worker.factor;
                    }
                    return chargedTravel;
                },
            };
        },
    };
}
