import type { MapTile } from "./scenario-types";

const DIRECTIONS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
] as const;

// Tile arrays are immutable snapshots. Stock changes retain the array; terrain
// changes replace it, so routing cannot outlive the topology it describes.
class HaulingPaths {
    private readonly passable: Map<string, MapTile>;
    private readonly stepsByDestination = new Map<
        string,
        Map<string, number>
    >();

    constructor(tiles: readonly MapTile[]) {
        this.passable = new Map(
            tiles
                .filter((tile) => tile.terrain !== "river")
                .map((tile) => [tile.id, tile]),
        );
    }

    distanceInSteps(from: string, to: string): number | null {
        if (!this.passable.has(from) || !this.passable.has(to)) return null;
        let steps = this.stepsByDestination.get(to);
        if (!steps) {
            steps = this.traverse(to);
            this.stepsByDestination.set(to, steps);
        }
        return steps.get(from) ?? null;
    }

    route(from: string, to: string): string[] | null {
        if (this.distanceInSteps(from, to) === null) return null;
        const steps = this.stepsByDestination.get(to)!;
        const result = [from];
        while (result[result.length - 1] !== to) {
            const tile = this.passable.get(result[result.length - 1])!;
            const next = DIRECTIONS.map(
                ([dx, dy]) => `${tile.x + dx}:${tile.y + dy}`,
            ).find((id) => steps.get(id) === steps.get(tile.id)! - 1);
            if (!next) throw new Error("Broken route distance index.");
            result.push(next);
        }
        return result;
    }

    private traverse(destination: string): Map<string, number> {
        const queue = [this.passable.get(destination)!];
        const steps = new Map([[destination, 0]]);
        for (let index = 0; index < queue.length; index++) {
            const tile = queue[index];
            for (const [dx, dy] of DIRECTIONS) {
                const next = this.passable.get(`${tile.x + dx}:${tile.y + dy}`);
                if (next && !steps.has(next.id)) {
                    steps.set(next.id, steps.get(tile.id)! + 1);
                    queue.push(next);
                }
            }
        }
        return steps;
    }
}

const routingByTiles = new WeakMap<readonly MapTile[], HaulingPaths>();
export function haulingSteps(
    tiles: readonly MapTile[],
    from: string,
    to: string,
): number | null {
    let paths = routingByTiles.get(tiles);
    if (!paths) {
        paths = new HaulingPaths(tiles);
        routingByTiles.set(tiles, paths);
    }
    return paths.distanceInSteps(from, to);
}

export function haulingRoute(
    tiles: readonly MapTile[],
    from: string,
    to: string,
): string[] | null {
    haulingSteps(tiles, from, to);
    return routingByTiles.get(tiles)!.route(from, to);
}
