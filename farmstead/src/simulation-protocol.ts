import type { GameCommand } from "./simulation-session";
import type { SnapshotUpdate } from "./snapshot-update";

export interface SimulationRequest {
    id: number;
    command: GameCommand;
}
export interface SimulationFailure {
    name: string;
    message: string;
    stack?: string;
}
export type SimulationResponse =
    | { type: "snapshot"; id: number; update: SnapshotUpdate }
    | { type: "failure"; id: number; error: SimulationFailure };
