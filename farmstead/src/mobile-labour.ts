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
    commit: (productive: number) => number;
}
export interface MobileLabour {
    overhead: (tileId: string) => number;
    allocate: (tileId: string, limit: number) => LabourSlice;
}
interface Worker {
    actor: MobileActor;
    factor: number;
    days: number;
}
interface Portion {
    worker: Worker;
    work: number;
    commute: number;
}
export function createMobileLabour(
    scenario: FarmsteadScenario,
    mobility: MobilityState,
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
            days: DAYS_PER_WEEK,
        }))
        .filter(
            (worker) =>
                worker.factor > 0 &&
                worker.actor.position.kind === "place" &&
                !worker.actor.journey,
        );
    const costs = new Map<string, number>();
    const commuteDays = (worker: Worker, tileId: string): number => {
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
                    segmentMetersPerDay(actor.profile!, segment, "hiking"),
            0,
        );
        costs.set(key, cost);
        return cost;
    };
    const candidates = (tileId: string): Worker[] =>
        workers.filter((worker) => worker.days > commuteDays(worker, tileId));
    return {
        overhead: (tileId) =>
            candidates(tileId).reduce(
                (sum, worker) =>
                    sum + commuteDays(worker, tileId) * worker.factor,
                0,
            ),
        allocate: (tileId, limit) => {
            let travel = 0,
                productive = 0;
            const portions: Portion[] = [];
            for (const worker of candidates(tileId)) {
                const commute = commuteDays(worker, tileId);
                const work = Math.min(
                    worker.days - commute,
                    (limit - productive - travel) / worker.factor - commute,
                );
                if (work <= 0) continue;
                portions.push({ worker, work, commute });
                productive += work * worker.factor;
                travel += commute * worker.factor;
                if (productive + travel >= limit - 1e-9) break;
            }
            return {
                productive,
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
