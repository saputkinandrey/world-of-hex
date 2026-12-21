import survey from "./world-water-mask.json";
import type { RouteSegment } from "./mobility";
import {
    worldTargets,
    worldCity,
    WORLD_METERS_PER_PIXEL,
    type MapPoint,
} from "./world-map-data";

// Five original-image pixels (375 m). Water is checked at every original pixel,
// including both orthogonal neighbours of a diagonal step.
export const STEP = 5;
export const COLS = Math.floor((survey.width - 1) / STEP) + 1;
export const ROWS = Math.floor((survey.height - 1) / STEP) + 1;
export const COUNT = COLS * ROWS;
interface TerrainZone {
    terrain: RouteSegment["terrain"];
    polygon: MapPoint[];
}
const p = (x: number, y: number): MapPoint => ({ x, y });
// Hand-surveyed relief zones from necropolis.png; no editor or inferred roads.
export const terrainZones: TerrainZone[] = [
    {
        terrain: "veryBad",
        polygon: [
            p(2270, 2050),
            p(2670, 2050),
            p(2790, 2180),
            p(2680, 2280),
            p(2640, 2320),
            p(2580, 2280),
            p(2450, 2240),
            p(2370, 2300),
            p(2270, 2250),
        ],
    },
    {
        terrain: "veryBad",
        polygon: [
            p(2380, 2320),
            p(2460, 2300),
            p(2560, 2380),
            p(2640, 2420),
            p(2600, 2490),
            p(2520, 2530),
            p(2440, 2480),
            p(2350, 2430),
        ],
    },
    {
        terrain: "bad",
        polygon: [
            p(2270, 2250),
            p(2370, 2250),
            p(2450, 2310),
            p(2410, 2410),
            p(2270, 2460),
        ],
    },
    {
        terrain: "bad",
        polygon: [
            p(2750, 2340),
            p(2910, 2340),
            p(2910, 2650),
            p(2500, 2650),
            p(2500, 2530),
            p(2720, 2480),
        ],
    },
];
function inPolygon(point: MapPoint, polygon: MapPoint[]): boolean {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i],
            b = polygon[j];
        if (
            a.y > point.y !== b.y > point.y &&
            point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
        )
            inside = !inside;
    }
    return inside;
}
export function worldWater(point: MapPoint): boolean {
    const x = Math.round(point.x) - survey.x,
        y = Math.round(point.y) - survey.y;
    if (x < 0 || y < 0 || x >= survey.width || y >= survey.height) return true;
    const row = survey.rows[y];
    for (let i = 0; i < row.length; i += 2)
        if (x >= row[i] && x <= row[i + 1]) return true;
    return false;
}
export function worldLandEdge(a: MapPoint, b: MapPoint): boolean {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
    for (let i = 0; i <= n; i++)
        if (
            worldWater(
                p(
                    a.x + ((b.x - a.x) * i) / Math.max(1, n),
                    a.y + ((b.y - a.y) * i) / Math.max(1, n),
                ),
            )
        )
            return false;
    return true;
}
export function terrainAt(point: MapPoint): RouteSegment["terrain"] {
    // The painted green markers cover surveyed valley clearings.
    if (worldTargets.some((t) => Math.hypot(t.x - point.x, t.y - point.y) < 23))
        return "average";
    return (
        terrainZones.find((z) => inPolygon(point, z.polygon))?.terrain ??
        "average"
    );
}
export const pointAt = (id: number): MapPoint =>
    p(survey.x + (id % COLS) * STEP, survey.y + Math.floor(id / COLS) * STEP);

interface GridEdge {
    to: number;
    meters: number;
    terrain: RouteSegment["terrain"];
    bridge: boolean;
}
export function surveyWorldGrid(): number[] {
    const graph: GridEdge[][] = Array.from({ length: COUNT }, () => []);
    for (let id = 0; id < COUNT; id++) {
        const a = pointAt(id);
        if (worldWater(a)) continue;
        for (const [dx, dy] of [
            [1, 0],
            [0, 1],
            [1, 1],
            [-1, 1],
        ]) {
            const x = (id % COLS) + dx,
                y = Math.floor(id / COLS) + dy;
            if (x < 0 || x >= COLS || y >= ROWS) continue;
            const to = y * COLS + x,
                b = pointAt(to);
            if (!worldLandEdge(a, b)) continue;
            if (
                dx &&
                dy &&
                (!worldLandEdge(a, p(b.x, a.y)) ||
                    !worldLandEdge(a, p(a.x, b.y)) ||
                    !worldLandEdge(p(b.x, a.y), b) ||
                    !worldLandEdge(p(a.x, b.y), b))
            )
                continue;
            const terrain = terrainAt(p((a.x + b.x) / 2, (a.y + b.y) / 2));
            const meters =
                Math.hypot(b.x - a.x, b.y - a.y) * WORLD_METERS_PER_PIXEL;
            graph[id].push({ to, meters, terrain, bridge: false });
            graph[to].push({ to: id, meters, terrain, bridge: false });
        }
    }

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
    const kinds = ["average", "bad", "veryBad", "good"];
    return graph.map((edges, id) =>
        edges.reduce(
            (code, e) =>
                code |
                ((kinds.indexOf(e.terrain) + 1) <<
                    (deltas.indexOf(e.to - id) * 3)),
            0,
        ),
    );
}
