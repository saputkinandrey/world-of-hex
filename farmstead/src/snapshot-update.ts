import type { SimulationSnapshot } from "./simulation-session";
import { projectFarmsteadState, type FarmsteadData } from "./simulation";
import { setCellInventory, type CellInventories } from "./cell-inventory";
import type { FarmsteadScenario } from "./scenario-types";
type StateChanges = Partial<Omit<FarmsteadData, "inventories">>;

export type SnapshotUpdate =
    | { kind: "initial"; snapshot: SimulationSnapshot }
    | {
          kind: "changes";
          state: StateChanges;
          scenario?: Partial<FarmsteadScenario>;
          cells?: CellInventories;
          forecast?: SimulationSnapshot["forecast"];
      };
export function snapshotUpdate(
    previous: SimulationSnapshot | null,
    next: SimulationSnapshot,
): SnapshotUpdate {
    if (!previous || previous.scenario.id !== next.scenario.id)
        return { kind: "initial", snapshot: next };
    if (previous === next) return { kind: "changes", state: {} };
    const state: StateChanges = {};
    for (const key of Object.keys(next.state) as (keyof FarmsteadData)[]) {
        if (
            key === ("stock" as string) ||
            key === ("materials" as string) ||
            key === "inventories"
        )
            continue;
        if (!Object.is(previous.state[key], next.state[key]))
            Object.assign(state, { [key]: next.state[key] });
    }
    const cells =
        previous.state.inventories === next.state.inventories
            ? {}
            : Object.fromEntries(
                  Object.entries(next.state.inventories).filter(
                      ([id, cell]) => cell !== previous.state.inventories[id],
                  ),
              );
    const scenario =
        previous.scenario === next.scenario
            ? {}
            : Object.fromEntries(
                  Object.entries(next.scenario).filter(
                      ([key, value]) =>
                          !Object.is(
                              value,
                              previous.scenario[key as keyof FarmsteadScenario],
                          ),
                  ),
              );
    return {
        kind: "changes",
        state,
        ...(Object.keys(scenario).length ? { scenario } : {}),
        ...(Object.keys(cells).length ? { cells } : {}),
        ...(previous.forecast !== next.forecast
            ? { forecast: next.forecast }
            : {}),
    };
}
export function mergeSnapshot(
    previous: SimulationSnapshot | null,
    update: SnapshotUpdate,
): SimulationSnapshot {
    if (update.kind === "initial")
        return {
            ...update.snapshot,
            state: projectFarmsteadState(update.snapshot.state),
        };
    if (!previous)
        throw new Error("Simulation changes received before initial snapshot.");
    if (
        !Object.keys(update.state).length &&
        !update.cells &&
        !update.scenario &&
        !update.forecast
    )
        return previous;
    let inventories = previous.state.inventories;
    for (const [id, cell] of Object.entries(update.cells ?? {}))
        inventories = setCellInventory(inventories, id, cell);
    return {
        scenario: update.scenario
            ? { ...previous.scenario, ...update.scenario }
            : previous.scenario,
        state:
            Object.keys(update.state).length || update.cells
                ? projectFarmsteadState({
                      ...previous.state,
                      ...update.state,
                      inventories,
                  })
                : previous.state,
        forecast: update.forecast ?? previous.forecast,
    };
}
