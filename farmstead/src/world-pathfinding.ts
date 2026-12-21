import gridCodes from "./world-grid.json";
import {
    segmentMetersPerDay,
    type MovementProfile,
    type RouteSegment,
} from "./mobility";
import {
    worldTargets,
    worldCity,
    WORLD_METERS_PER_PIXEL,
    type MapPoint,
} from "./world-map-data";
import type { WorldLeg, RouteForecast } from "./world-routing";
import {
    COUNT,
    COLS,
    ROWS,
    STEP,
    pointAt,
    terrainAt,
    worldLandEdge,
} from "./world-grid-survey";
export { worldLandEdge, worldWater } from "./world-grid-survey";
import survey from "./world-water-mask.json";
const p = (x: number, y: number): MapPoint => ({ x, y });
interface GridEdge {
    to: number;
    meters: number;
    terrain: RouteSegment["terrain"];
    bridge: boolean;
}
function gridEdges(id: number): GridEdge[] {
    if (id === CITY) return bridgeEdges;
    const deltas = [
        1,
        COLS,
        COLS + 1,
        COLS - 1,
        -1,
        -COLS,
        -COLS - 1,
        -COLS + 1,
    ];
    const kinds: RouteSegment["terrain"][] = [
        "average",
        "bad",
        "veryBad",
        "good",
    ];
    const edges: GridEdge[] = [];
    for (let d = 0; d < 8; d++) {
        const code = (gridCodes[id] >>> (d * 3)) & 7;
        if (!code) continue;
        const to = id + deltas[d],
            a = pointAt(id),
            b = pointAt(to);
        edges.push({
            to,
            meters: Math.hypot(b.x - a.x, b.y - a.y) * WORLD_METERS_PER_PIXEL,
            terrain: kinds[code - 1],
            bridge: false,
        });
    }
    return edges;
}
function nearestLand(point: MapPoint): number | null {
    let found: number | null = null,
        best = 12;
    const cx = Math.round((point.x - survey.x) / STEP),
        cy = Math.round((point.y - survey.y) / STEP);
    for (let y = cy - 2; y <= cy + 2; y++)
        for (let x = cx - 2; x <= cx + 2; x++) {
            if (x < 0 || x >= COLS || y < 0 || y >= ROWS) continue;
            const id = y * COLS + x,
                q = pointAt(id),
                distance = Math.hypot(q.x - point.x, q.y - point.y);
            if (gridCodes[id] && distance < best && worldLandEdge(point, q)) {
                found = id;
                best = distance;
            }
        }
    return found;
}
// Explicit confluence bridge endpoints. The city hub alone may cross water;
// painted bridges elsewhere are water in the survey mask.
export const cityBridgeBanks = [
    p(2700, 2370),
    p(2640, 2370),
    p(2705, 2420),
    p(2650, 2420),
];
const CITY = COUNT;
const bridgeEdges: GridEdge[] = [];
for (const bank of cityBridgeBanks) {
    const id = nearestLand(bank);
    if (id === null) continue;
    const meters =
        Math.hypot(pointAt(id).x - worldCity.x, pointAt(id).y - worldCity.y) *
        WORLD_METERS_PER_PIXEL;
    bridgeEdges.push({ to: id, meters, terrain: "average", bridge: true });
}
interface HeapItem {
    id: number;
    cost: number;
}
function push(heap: HeapItem[], item: HeapItem): void {
    let i = heap.length;
    heap.push(item);
    while (i > 0) {
        const parent = (i - 1) >> 1;
        if (heap[parent].cost <= item.cost) break;
        heap[i] = heap[parent];
        i = parent;
    }
    heap[i] = item;
}
function pop(heap: HeapItem[]): HeapItem {
    const result = heap[0],
        last = heap.pop()!;
    if (!heap.length) return result;
    let i = 0;
    while (i * 2 + 1 < heap.length) {
        let c = i * 2 + 1;
        if (c + 1 < heap.length && heap[c + 1].cost < heap[c].cost) c++;
        if (heap[c].cost >= last.cost) break;
        heap[i] = heap[c];
        i = c;
    }
    heap[i] = last;
    return result;
}
const position = (id: string): RouteSegment["from"] => ({
    kind: "place",
    spaceId: "world",
    placeId: id,
});
export function findWorldRoute(
    targetId: string,
    profile: MovementProfile,
): RouteForecast {
    const target = worldTargets.find((t) => t.id === targetId)!;
    const end = nearestLand(target);
    if (end === null)
        return {
            route: null,
            error: "Место отделено водой от разведанной суши; подход без переправы не найден.",
        };
    const dist = new Float64Array(COUNT + 1);
    dist.fill(Infinity);
    dist[CITY] = 0;
    const previous = new Int32Array(COUNT + 1);
    previous.fill(-1);
    const chosen = new Map<number, GridEdge>();
    const heap: HeapItem[] = [];
    push(heap, { id: CITY, cost: 0 });
    const rate = (terrain: RouteSegment["terrain"]) =>
        segmentMetersPerDay(
            profile,
            {
                from: position("a"),
                to: position("b"),
                meters: 1,
                terrain,
                weatherFactor: 1,
            },
            "hiking",
        );
    const rates = {
        average: rate("average"),
        bad: rate("bad"),
        veryBad: rate("veryBad"),
        good: rate("good"),
    };
    while (heap.length) {
        const current = pop(heap);
        if (current.cost !== dist[current.id]) continue;
        if (current.id === end) break;
        for (const edge of gridEdges(current.id)) {
            const cost = current.cost + edge.meters / rates[edge.terrain];
            if (cost >= dist[edge.to]) continue;
            dist[edge.to] = cost;
            previous[edge.to] = current.id;
            chosen.set(edge.to, edge);
            push(heap, { id: edge.to, cost });
        }
    }
    if (!Number.isFinite(dist[end]))
        return {
            route: null,
            error: "Нет сухопутного пути: море и русла пересекаются только по мостам Алкиополиса.",
        };
    const ids: number[] = [];
    for (let id = end; id !== CITY; id = previous[id]) ids.push(id);
    ids.reverse();
    const legs: WorldLeg[] = [];
    let from = CITY;
    for (const to of ids) {
        const edge = chosen.get(to)!;
        const a = from === CITY ? worldCity : pointAt(from),
            b = pointAt(to);
        legs.push({
            from: position(from === CITY ? "city" : String(from)),
            to: position(String(to)),
            meters: edge.meters,
            terrain: edge.terrain,
            weatherFactor: 1,
            bridge: edge.bridge,
            points: [a, b],
            days: edge.meters / rates[edge.terrain],
        });
        from = to;
    }
    const a = pointAt(end),
        meters =
            Math.hypot(target.x - a.x, target.y - a.y) * WORLD_METERS_PER_PIXEL;
    if (meters > 0)
        legs.push({
            from: position(String(end)),
            to: position(targetId),
            meters,
            terrain: terrainAt(target),
            weatherFactor: 1,
            bridge: false,
            points: [a, target],
            days: meters / rates[terrainAt(target)],
        });
    return {
        route: {
            targetId,
            legs,
            meters: legs.reduce((s, l) => s + l.meters, 0),
            days: legs.reduce((s, l) => s + l.days, 0),
        },
        error: null,
    };
}
