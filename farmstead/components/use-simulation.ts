"use client";

import {
    useCallback,
    useEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import { ObservableValue } from "../src/observable";
import { mergeSnapshot } from "../src/snapshot-update";
import type {
    GameCommand,
    SimulationSnapshot,
} from "../src/simulation-session";
import type {
    SimulationRequest,
    SimulationResponse,
} from "../src/simulation-protocol";

// UI selections never enter this protocol. The worker receives game commands
// and publishes a coherent state/forecast pair in command order.
export function useSimulation() {
    const workerRef = useRef<Worker | null>(null);
    const nextId = useRef(0);
    const pending = useRef(new Set<number>());
    const [values] = useState(() => ({
        snapshot: new ObservableValue<SimulationSnapshot | null>(null),
        busy: new ObservableValue(true),
        error: new ObservableValue<Error | null>(null),
    }));
    const snapshot = useSyncExternalStore(
        values.snapshot.subscribe,
        values.snapshot.getSnapshot,
        values.snapshot.getSnapshot,
    );
    const busy = useSyncExternalStore(
        values.busy.subscribe,
        values.busy.getSnapshot,
        values.busy.getSnapshot,
    );
    const error = useSyncExternalStore(
        values.error.subscribe,
        values.error.getSnapshot,
        values.error.getSnapshot,
    );
    const setBusy = useCallback(
        (value: boolean) => values.busy.set(value),
        [values],
    );
    const setError = useCallback(
        (value: Error | null) => values.error.set(value),
        [values],
    );

    const dispatch = useCallback(
        (command: GameCommand) => {
            const worker = workerRef.current;
            if (!worker) {
                setError(
                    new Error(
                        "Воркер симуляции недоступен. Перезагрузите страницу.",
                    ),
                );
                return;
            }
            const id = nextId.current++;
            pending.current.add(id);
            setBusy(true);
            const request: SimulationRequest = { id, command };
            try {
                worker.postMessage(request);
            } catch (failure) {
                pending.current.delete(id);
                setBusy(pending.current.size > 0);
                setError(
                    failure instanceof Error
                        ? failure
                        : new Error(String(failure)),
                );
            }
        },
        [setBusy, setError],
    );

    useEffect(() => {
        const worker = new Worker(
            new URL("../src/simulation.worker.ts", import.meta.url),
            { type: "module" },
        );
        workerRef.current = worker;
        worker.onmessage = ({ data }: MessageEvent<SimulationResponse>) => {
            if (
                workerRef.current !== worker ||
                !pending.current.delete(data.id)
            )
                return;
            setBusy(pending.current.size > 0);
            if (data.type === "snapshot") {
                values.snapshot.set(
                    mergeSnapshot(values.snapshot.getSnapshot(), data.update),
                );
                setError(null);
            } else {
                const failure = new Error(data.error.message);
                failure.name = data.error.name;
                failure.stack = data.error.stack;
                setError(failure);
            }
        };
        worker.onerror = (event) => {
            if (workerRef.current !== worker) return;
            setError(
                event.error instanceof Error
                    ? event.error
                    : new Error(
                          `${event.message} (${event.filename}:${event.lineno}:${event.colno})`,
                      ),
            );
            pending.current.clear();
            setBusy(false);
            workerRef.current = null;
            worker.terminate();
        };
        dispatch({
            type: "new-game",
            seed: crypto.getRandomValues(new Uint32Array(1))[0],
        });
        return () => {
            worker.onmessage = null;
            worker.onerror = null;
            worker.terminate();
            workerRef.current = null;
            pending.current.clear();
        };
    }, [dispatch, values, setBusy, setError]);

    return { snapshot, busy, error, dispatch };
}
