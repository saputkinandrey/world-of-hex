import type { GameViewProps } from "./ui-kit";
import type { MapTile } from "../src/scenario-types";
import type { CellTab } from "./cell-inspector";

interface CellTabTarget {
    tab: Exclude<CellTab, "Объекты">;
}
interface CellObjectTarget {
    tab: "Объекты";
    objectId?: string;
}
export type CellInspectorTarget = CellTabTarget | CellObjectTarget;
export type CellLocation = CellInspectorTarget & { tile: MapTile };
export type LocateCell = (location: CellLocation) => void;

export interface LocatedViewProps extends GameViewProps {
    onLocate: LocateCell;
}
