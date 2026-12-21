import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import test from "node:test";
import {
    createCaravanScenario,
    caravanSelection,
} from "./fixtures/caravan-scenario.mjs";

const require = createRequire(import.meta.url);
const {
    SimulationSession,
} = require("../tmp/commonjs/farmstead/src/simulation-session.js");
const {
    createFarmstead,
    applyCommand,
    previewWeek,
} = require("../tmp/commonjs/farmstead/src/simulation.js");
const {
    scenarioWithTerritory,
} = require("../tmp/commonjs/farmstead/src/territory-state.js");
const seed = 398971269;

const {
    mergeSnapshot,
} = require("../tmp/commonjs/farmstead/src/snapshot-update.js");

function workerClient(context) {
    let snapshot = null;
    const worker = new Worker(
        `
        const {parentPort, workerData, threadId} = require('node:worker_threads');
        globalThis.self = {postMessage(message) {parentPort.postMessage({threadId, message});}};
        require(workerData.script);
        parentPort.on('message', data => self.onmessage({data}));
    `,
        {
            eval: true,
            workerData: {
                script: fileURLToPath(
                    new URL(
                        "../tmp/commonjs/farmstead/src/simulation.worker.js",
                        import.meta.url,
                    ),
                ),
            },
        },
    );
    const pending = new Map();
    const received = [];
    worker.on("message", ({ threadId, message }) => {
        assert.ok(threadId > 0, "simulation must run outside the main thread");
        received.push(message.id);
        if (message.type === "snapshot") {
            snapshot = mergeSnapshot(snapshot, message.update);
            message.snapshot = structuredClone(snapshot);
        }
        pending.get(message.id).resolve(message);
        pending.delete(message.id);
    });
    worker.on("error", (error) => {
        for (const request of pending.values()) request.reject(error);
        pending.clear();
    });
    context.after(() => worker.terminate());
    return {
        received,
        request(id, command) {
            return new Promise((resolve, reject) => {
                pending.set(id, { resolve, reject });
                worker.postMessage({ id, command });
            });
        },
    };
}

test("worker session returns matching state and forecast and keeps the base scenario for reset", () => {
    const session = new SimulationSession();
    const scenario = createCaravanScenario(seed);
    let state = createFarmstead(scenario);
    const commands = [
        { type: "new-game", seed, selection: caravanSelection(seed) },
        {
            type: "start-construction",
            blueprintId: "wooden-granary",
            tileId: scenario.settlementTileId,
        },
        {
            type: "start-construction",
            blueprintId: "wooden-granary",
            tileId: scenario.settlementTileId,
        },
        { type: "advance-week" },
        { type: "cancel-construction", projectId: "construction-1" },
        { type: "reset" },
    ];
    for (const command of commands) {
        if (command.type !== "new-game")
            state = applyCommand(state, scenario, command);
        const actual = session.dispatch(command);
        const expected = {
            scenario: scenarioWithTerritory(scenario, state.territory),
            state,
            forecast: previewWeek(state, scenario),
        };
        assert.deepEqual(structuredClone(actual), structuredClone(expected));
    }
    assert.equal(
        session.dispatch({
            type: "new-game",
            seed: 42,
            selection: caravanSelection(42),
        }).scenario.id,
        "settlers-42",
    );
});

test(
    "actual simulation worker serializes rapid commands without losing or mixing updates",
    { timeout: 15000 },
    async (context) => {
        const client = workerClient(context);
        const scenario = createCaravanScenario(seed);
        const commands = [
            { type: "new-game", seed, selection: caravanSelection(seed) },
            {
                type: "start-construction",
                blueprintId: "wooden-granary",
                tileId: scenario.settlementTileId,
            },
            {
                type: "start-construction",
                blueprintId: "wooden-granary",
                tileId: scenario.settlementTileId,
            },
            { type: "advance-week" },
            { type: "cancel-construction", projectId: "construction-1" },
            { type: "reset" },
        ];
        const requests = commands.map((command, id) =>
            client.request(id, command),
        );
        const session = new SimulationSession();
        const expected = commands.map((command) =>
            structuredClone(session.dispatch(command)),
        );
        const responses = await Promise.all(requests);
        assert.deepEqual(
            client.received,
            commands.map((_, id) => id),
        );
        responses.forEach((response, index) => {
            assert.equal(response.type, "snapshot");
            assert.deepEqual(response.snapshot, expected[index]);
        });
    },
);

test(
    "worker preserves original command errors and can process the next command with unchanged state",
    { timeout: 15000 },
    async (context) => {
        const client = workerClient(context);
        const initial = await client.request(0, {
            type: "new-game",
            seed,
            selection: caravanSelection(seed),
        });
        const failure = await client.request(1, {
            type: "cancel-construction",
            projectId: "missing",
        });
        assert.equal(failure.type, "failure");
        assert.match(failure.error.message, /missing/);
        assert.match(failure.error.stack, /cancelConstruction/);
        const reset = await client.request(2, { type: "reset" });
        assert.equal(reset.type, "snapshot");
        assert.deepEqual(reset.snapshot, initial.snapshot);
    },
);
