import type { MapTile } from "./scenario-types";

type CellCoordinates = Pick<MapTile, "x" | "y">;

// Internal IDs remain zero-based. Player-facing coordinates are one-based.
export function cellCoordinates(tile: CellCoordinates): string {
    return `${tile.x + 1}:${tile.y + 1}`;
}
