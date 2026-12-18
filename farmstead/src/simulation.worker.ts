import { SimulationSession } from "./simulation-session";
import { snapshotUpdate } from "./snapshot-update";
import type { SimulationSnapshot } from "./simulation-session";
import type {
    SimulationRequest,
    SimulationResponse,
} from "./simulation-protocol";

interface SimulationWorkerScope {
    onmessage: ((event: MessageEvent<SimulationRequest>) => void) | null;
    postMessage(response: SimulationResponse): void;
}
const scope = self as unknown as SimulationWorkerScope;
const session = new SimulationSession();
let previous: SimulationSnapshot | null = null;
scope.onmessage = ({ data }) => {
    try {
        const snapshot = session.dispatch(data.command);
        scope.postMessage({
            type: "snapshot",
            id: data.id,
            update: snapshotUpdate(previous, snapshot),
        });
        previous = snapshot;
    } catch (error) {
        const failure =
            error instanceof Error ? error : new Error(String(error));
        scope.postMessage({
            type: "failure",
            id: data.id,
            error: {
                name: failure.name,
                message: failure.message,
                stack: failure.stack,
            },
        });
    }
};
