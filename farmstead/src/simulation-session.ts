import type { FarmsteadScenario } from "./scenario-types";
import {
    createSettlerScenario,
    type CaravanSelection,
} from "./scenarios/settlers";
import {
    applyCommand,
    createFarmstead,
    previewWeek,
    type FarmsteadCommand,
    type FarmsteadState,
    type WeekReport,
} from "./simulation";
import { scenarioWithTerritory } from "./territory-state";
import { ObservableValue, derivedValue } from "./observable";

export interface NewGameCommand {
    type: "new-game";
    seed: number;
    selection?: CaravanSelection;
}
export type GameCommand = FarmsteadCommand | NewGameCommand;
export interface SimulationSnapshot {
    scenario: FarmsteadScenario;
    state: FarmsteadState;
    forecast: WeekReport;
}

// Owned by one worker. State and its forecast are committed together, only
// after a successful command. Failed commands cannot partially advance a game.
export class SimulationSession {
    private scenario: FarmsteadScenario | null = null;
    private state: FarmsteadState | null = null;
    private snapshot: SimulationSnapshot | null = null;
    private readonly inputs = new ObservableValue<Omit<
        SimulationSnapshot,
        "forecast"
    > | null>(null);
    private readonly output = derivedValue([this.inputs], () => {
        const input = this.inputs.getSnapshot();
        return input
            ? { ...input, forecast: previewWeek(input.state, input.scenario) }
            : null;
    });
    readonly getSnapshot = (): SimulationSnapshot | null =>
        this.output.getSnapshot();
    readonly subscribe = (listener: () => void): (() => void) =>
        this.output.subscribe(listener);

    dispatch(command: GameCommand): SimulationSnapshot {
        const scenario =
            command.type === "new-game"
                ? createSettlerScenario(command.seed, command.selection)
                : this.scenario;
        if (!scenario) throw new Error("Simulation has not been initialized.");
        const state =
            command.type === "new-game"
                ? createFarmstead(scenario)
                : this.state
                  ? applyCommand(this.state, scenario, command)
                  : null;
        if (!state) throw new Error("Simulation has no current state.");
        if (state === this.state && scenario === this.scenario && this.snapshot)
            return this.snapshot;
        this.inputs.set({
            scenario:
                this.snapshot &&
                scenario === this.scenario &&
                this.state?.territory === state.territory
                    ? this.snapshot.scenario
                    : scenarioWithTerritory(scenario, state.territory),
            state,
        });
        const snapshot = this.getSnapshot()!;
        this.scenario = scenario;
        this.state = state;
        this.snapshot = snapshot;
        return snapshot;
    }
}
