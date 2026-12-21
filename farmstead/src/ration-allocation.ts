import {
    WORK_TOLERANCE,
    type RationAllocation,
    type Stock,
} from "@wohex/domain-data/economy";
import { getFood } from "./catalog";
import { physicalEntity } from "./physical-entities";
import { assertResourceQuantity } from "./resource-portions";
export interface ResidentFoodRequest {
    residentId: string;
    ration: readonly RationAllocation[];
}
// Largest-remainder apportionment preserves portions and proportional claims.
// Equal remainders use stable IDs rather than the order of the roster.
export function allocateRations(
    stock: Stock,
    requests: readonly ResidentFoodRequest[],
): ReadonlyMap<string, Stock> {
    const totals = new Map<string, number>();
    const result = new Map<string, Record<string, number>>();
    for (const request of requests) {
        if (result.has(request.residentId))
            throw new Error(`Duplicate food claimant: ${request.residentId}`);
        result.set(request.residentId, {});
        const seen = new Set<string>();
        for (const line of request.ration) {
            if (seen.has(line.goodId))
                throw new Error(`Duplicate ration good: ${line.goodId}`);
            getFood(line.goodId);
            assertResourceQuantity(line.goodId, line.dailyQuantity);
            seen.add(line.goodId);
            totals.set(
                line.goodId,
                (totals.get(line.goodId) ?? 0) + line.dailyQuantity,
            );
        }
    }
    for (const [goodId, total] of totals) {
        const available = stock[goodId] ?? 0;
        assertResourceQuantity(goodId, available);
        const ratio = total > 0 ? Math.min(1, available / total) : 0;
        const step = physicalEntity(goodId).quantityStep;
        if (step === undefined) {
            for (const request of requests)
                result.get(request.residentId)![goodId] =
                    (request.ration.find((line) => line.goodId === goodId)
                        ?.dailyQuantity ?? 0) * ratio;
            continue;
        }
        const claims = requests.map((request) => {
            const desired =
                request.ration.find((line) => line.goodId === goodId)
                    ?.dailyQuantity ?? 0;
            const exact = (desired * ratio) / step;
            const count = Math.floor(exact + WORK_TOLERANCE);
            return {
                id: request.residentId,
                desired: Math.round(desired / step),
                count,
                remainder: exact - count,
            };
        });
        let remaining =
            Math.floor(Math.min(available, total) / step + WORK_TOLERANCE) -
            claims.reduce((sum, claim) => sum + claim.count, 0);
        const ranked = [...claims].sort((a, b) =>
            Math.abs(b.remainder - a.remainder) > WORK_TOLERANCE
                ? b.remainder - a.remainder
                : a.id < b.id
                  ? -1
                  : a.id > b.id
                    ? 1
                    : 0,
        );
        for (const claim of ranked)
            if (remaining > 0 && claim.count < claim.desired) {
                claim.count++;
                remaining--;
            }
        if (remaining !== 0)
            throw new Error(
                `Unallocated food portions for ${goodId}: ${remaining}`,
            );
        for (const claim of claims)
            result.get(claim.id)![goodId] = claim.count * step;
    }
    return result;
}
