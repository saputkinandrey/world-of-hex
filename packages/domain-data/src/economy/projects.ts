import {
    performWork,
    WORK_TOLERANCE,
    type LabourBudget,
    type WorkProcess,
} from "./settlement/work-process";

export interface MaterialDefinition {
    id: string;
    name: string;
    densityKgPerCubicMeter: number;
}
export interface MaterialGeometry {
    material: MaterialDefinition;
    referenceVolumeCubicMeters: number;
    pf: number;
}
export interface ManufacturedObjectDefinition {
    id: string;
    name: string;
    composition: readonly MaterialGeometry[];
    components: readonly ComponentRelation[];
}
export interface ComponentRelation {
    role: string;
    quantity: number;
    criticality: number;
    child: ManufacturedObjectDefinition;
}
export interface ManufacturedObject {
    definition: ManufacturedObjectDefinition;
    massKg: number;
    quality: "ordinary";
    condition: number;
    components: readonly ManufacturedObject[];
}
export interface FlowEntityDefinition {
    quantityStep?: number;
    id: string;
    name: string;
    kind: "good" | "resource";
    locationScope: "cell" | "project";
    unitMassKg: number | null;
    unitLabel?: string;
}
export interface FlowEntry {
    entity: FlowEntityDefinition;
    quantity: number;
}
export type ProcessMassBalance =
    | { mode: "closed" }
    | { mode: "open"; reason: string };
export interface ProcessDefinition {
    minimumProgressPersonDays?: number;
    massBalance?: ProcessMassBalance;
    id: string;
    name: string;
    inputs: readonly FlowEntry[];
    outputs: readonly FlowEntry[];
    means: readonly string[];
    requiredPersonDays: number;
    referenceSkill: number;
    executionMode: "active" | "passive" | "instant";
    durationDays?: number;
}
export interface ProjectNodeDefinition {
    process: ProcessDefinition;
    dependencies: readonly string[];
}
export interface ProjectDefinition {
    id: string;
    name: string;
    nodes: readonly ProjectNodeDefinition[];
    object: ManufacturedObjectDefinition;
}
export interface ProcessInstance {
    definition: ProcessDefinition;
    work: WorkProcess;
    condition: number;
    elapsedDays: number;
}
export interface ProjectInstance {
    definition: ProjectDefinition;
    processes: readonly ProcessInstance[];
    resources: Readonly<Record<string, number>>;
}
export interface ProjectWorkInput {
    project: ProjectInstance;
    budget: LabourBudget;
    labourLimit: number;
    available: ReadonlyMap<string, number>;
}
export interface ProjectWorkResult {
    project: ProjectInstance;
    budget: LabourBudget;
    inputs: readonly FlowEntry[];
    outputs: readonly FlowEntry[];
    complete: boolean;
}

export function materialMass(geometry: MaterialGeometry): number {
    if (
        !Number.isFinite(geometry.pf) ||
        geometry.pf < 0 ||
        geometry.pf > 1 ||
        !Number.isFinite(geometry.referenceVolumeCubicMeters) ||
        geometry.referenceVolumeCubicMeters < 0 ||
        !Number.isFinite(geometry.material.densityKgPerCubicMeter) ||
        geometry.material.densityKgPerCubicMeter <= 0
    )
        throw new Error(
            "Invalid geometry, material density or PF: " + geometry.material.id,
        );
    return (
        geometry.referenceVolumeCubicMeters *
        geometry.pf *
        geometry.material.densityKgPerCubicMeter
    );
}
export function manufacturedMass(
    definition: ManufacturedObjectDefinition,
): number {
    return (
        definition.composition.reduce(
            (sum, part) => sum + materialMass(part),
            0,
        ) +
        definition.components.reduce((sum, part) => {
            if (!Number.isFinite(part.quantity) || part.quantity <= 0)
                throw new Error("Invalid component quantity: " + part.role);
            return sum + part.quantity * manufacturedMass(part.child);
        }, 0)
    );
}
export function manufacturedObject(
    definition: ManufacturedObjectDefinition,
): ManufacturedObject {
    return {
        definition,
        massKg: manufacturedMass(definition),
        quality: "ordinary",
        condition: 1,
        components: definition.components.map((part) =>
            manufacturedObject(part.child),
        ),
    };
}
function flowMass(flows: readonly FlowEntry[]): number {
    return flows.reduce((sum, flow) => {
        if (
            !Number.isFinite(flow.quantity) ||
            flow.quantity < 0 ||
            (flow.entity.quantityStep !== undefined &&
                (!Number.isFinite(flow.entity.quantityStep) ||
                    flow.entity.quantityStep <= 0)) ||
            (flow.entity.unitMassKg !== null &&
                (!Number.isFinite(flow.entity.unitMassKg) ||
                    flow.entity.unitMassKg < 0))
        )
            throw new Error("Invalid physical flow: " + flow.entity.id);
        return sum + flow.quantity * (flow.entity.unitMassKg ?? 0);
    }, 0);
}
export function createProject(definition: ProjectDefinition): ProjectInstance {
    const nodes = new Map(
        definition.nodes.map((node) => [node.process.id, node]),
    );
    if (!nodes.size || nodes.size !== definition.nodes.length)
        throw new Error("Invalid or duplicate project process IDs.");
    const complete = new Set<string>();
    const visiting = new Set<string>();
    const visit = (id: string): void => {
        if (complete.has(id)) return;
        if (visiting.has(id))
            throw new Error("Cyclic project dependency: " + id);
        const node = nodes.get(id);
        if (!node) throw new Error("Missing project process: " + id);
        visiting.add(id);
        for (const dependency of node.dependencies) visit(dependency);
        if (node.process.executionMode !== "active")
            throw new Error("Project scheduler requires active nodes: " + id);
        createProcess(node.process);
        visiting.delete(id);
        complete.add(id);
    };
    for (const id of nodes.keys()) visit(id);
    manufacturedMass(definition.object);
    return {
        definition,
        resources: {},
        processes: definition.nodes.map(({ process }) =>
            createProcess(process),
        ),
    };
}
export function projectComplete(project: ProjectInstance): boolean {
    return project.processes.every(
        (process) =>
            process.work.requiredPersonDays -
                process.work.completedPersonDays <=
            WORK_TOLERANCE,
    );
}
export function projectWork(project: ProjectInstance): WorkProcess {
    return {
        id: project.definition.id,
        requiredPersonDays: project.processes.reduce(
            (sum, process) => sum + process.work.requiredPersonDays,
            0,
        ),
        completedPersonDays: project.processes.reduce(
            (sum, process) => sum + process.work.completedPersonDays,
            0,
        ),
        requiredInput: 0,
        totalOutput: 1,
    };
}
const demandByProject = new WeakMap<
    ProjectInstance,
    ReadonlyMap<string, FlowEntry>
>();
export function projectDemand(
    project: ProjectInstance,
): ReadonlyMap<string, FlowEntry> {
    const cached = demandByProject.get(project);
    if (cached) return cached;
    const demand = new Map<string, FlowEntry>();
    for (const process of project.processes) {
        const remaining =
            1 -
            process.work.completedPersonDays / process.work.requiredPersonDays;
        for (const [flows, sign] of [
            [process.definition.inputs, 1],
            [process.definition.outputs, -1],
        ] as const)
            for (const flow of flows) {
                if (flow.entity.locationScope === "project") continue;
                const previous = demand.get(flow.entity.id)?.quantity ?? 0;
                demand.set(flow.entity.id, {
                    ...flow,
                    quantity: previous + sign * flow.quantity * remaining,
                });
            }
    }
    const result = new Map(
        [...demand].filter(([, flow]) => flow.quantity > WORK_TOLERANCE),
    );
    demandByProject.set(project, result);
    return result;
}
function readyProcesses(project: ProjectInstance): readonly ProcessInstance[] {
    const done = new Set(
        project.processes
            .filter(
                (process) =>
                    process.work.requiredPersonDays -
                        process.work.completedPersonDays <=
                    WORK_TOLERANCE,
            )
            .map((process) => process.definition.id),
    );
    return project.processes.filter(
        (process) =>
            !done.has(process.definition.id) &&
            project.definition.nodes
                .find((node) => node.process.id === process.definition.id)!
                .dependencies.every((id) => done.has(id)),
    );
}
function availableWork(
    process: ProcessInstance,
    available: ReadonlyMap<string, number>,
): number {
    return Math.min(
        process.work.requiredPersonDays - process.work.completedPersonDays,
        processInputCapacity(process.definition, available) *
            process.work.requiredPersonDays,
    );
}
export function processInputCapacity(
    definition: ProcessDefinition,
    available: ReadonlyMap<string, number>,
): number {
    let limit = Infinity;
    const combinedInputs = new Map<string, FlowEntry>();
    for (const input of definition.inputs) {
        const previous = combinedInputs.get(input.entity.id)?.quantity ?? 0;
        combinedInputs.set(input.entity.id, {
            ...input,
            quantity: previous + input.quantity,
        });
    }
    for (const input of combinedInputs.values())
        if (input.quantity > 0) {
            const quantity = available.get(input.entity.id) ?? 0;
            limit = Math.min(limit, quantity / input.quantity);
        }
    return limit;
}
export function canAdvanceProject(
    project: ProjectInstance,
    available: ReadonlyMap<string, number>,
): boolean {
    return nextProjectProcess(project, available) !== undefined;
}
function nextProjectProcess(
    project: ProjectInstance,
    available: ReadonlyMap<string, number>,
): ProcessInstance | undefined {
    return readyProcesses(project).find((process) => {
        const capacity = availableWork(
            process,
            projectAvailability(project, available),
        );
        const minimum = Math.min(
            process.work.minimumProgressPersonDays ?? 0,
            process.work.requiredPersonDays - process.work.completedPersonDays,
        );
        return (
            capacity > WORK_TOLERANCE && capacity + WORK_TOLERANCE >= minimum
        );
    });
}
export function projectMinimumProgress(
    project: ProjectInstance,
    available: ReadonlyMap<string, number>,
): number {
    const process = nextProjectProcess(project, available);
    return process
        ? Math.min(
              process.work.minimumProgressPersonDays ?? 0,
              process.work.requiredPersonDays -
                  process.work.completedPersonDays,
          )
        : 0;
}
export function advanceProject(input: ProjectWorkInput): ProjectWorkResult {
    const process = nextProjectProcess(input.project, input.available);
    if (!process)
        return {
            project: input.project,
            budget: input.budget,
            inputs: [],
            outputs: [],
            complete: projectComplete(input.project),
        };
    const result = advanceProcess({
        process,
        budget: input.budget,
        labourLimit: input.labourLimit,
        available: projectAvailability(input.project, input.available),
    });
    const { inputs, outputs } = result;
    const resources = { ...input.project.resources };
    for (const [flows, sign] of [
        [inputs, -1],
        [outputs, 1],
    ] as const)
        for (const flow of flows)
            if (flow.entity.locationScope === "project")
                resources[flow.entity.id] = Math.max(
                    0,
                    (resources[flow.entity.id] ?? 0) + sign * flow.quantity,
                );
    const project = {
        ...input.project,
        resources,
        processes: input.project.processes.map((entry) =>
            entry === process ? result.process : entry,
        ),
    };
    return {
        project,
        budget: result.budget,
        inputs,
        outputs,
        complete: projectComplete(project),
    };
}

export interface ProcessWorkInput {
    process: ProcessInstance;
    budget: LabourBudget;
    labourLimit: number;
    available: ReadonlyMap<string, number>;
    elapsedDays?: number;
}
export interface ProcessWorkResult {
    process: ProcessInstance;
    budget: LabourBudget;
    inputs: readonly FlowEntry[];
    outputs: readonly FlowEntry[];
    complete: boolean;
}
function processInputWorkStep(
    definition: ProcessDefinition,
): number | undefined {
    const minimum = definition.minimumProgressPersonDays;
    if (definition.executionMode !== "active") return minimum;
    const inputs = new Map<string, FlowEntry>();
    for (const flow of definition.inputs) {
        if (flow.entity.quantityStep === undefined) continue;
        const previous = inputs.get(flow.entity.id);
        inputs.set(flow.entity.id, {
            ...flow,
            quantity: flow.quantity + (previous?.quantity ?? 0),
        });
    }
    let divisor = 0;
    for (const flow of inputs.values()) {
        const step = flow.entity.quantityStep!;
        const portions = flow.quantity / step;
        if (
            !Number.isFinite(step) ||
            step <= 0 ||
            Math.abs(portions - Math.round(portions)) >
                WORK_TOLERANCE * Math.max(1, portions)
        )
            throw new Error(
                "Process input is not a whole resource portion: " +
                    definition.id +
                    "/" +
                    flow.entity.id,
            );
        let next = Math.round(portions);
        while (next) {
            const remainder = divisor % next;
            divisor = next;
            next = remainder;
        }
    }
    if (!divisor) return minimum;
    const quantum = definition.requiredPersonDays / divisor;
    return (
        Math.max(1, Math.ceil((minimum ?? 0) / quantum - WORK_TOLERANCE)) *
        quantum
    );
}
export function createProcess(definition: ProcessDefinition): ProcessInstance {
    if (
        !Number.isFinite(definition.minimumProgressPersonDays ?? 0) ||
        (definition.minimumProgressPersonDays ?? 0) < 0
    )
        throw new Error("Invalid minimum process progress: " + definition.id);
    const inputMass = flowMass(definition.inputs);
    const outputMass = flowMass(definition.outputs);
    const openBalance = definition.massBalance?.mode === "open";
    if (
        openBalance &&
        !(
            definition.massBalance?.mode === "open"
                ? definition.massBalance.reason
                : ""
        ).trim()
    )
        throw new Error(
            "An open mass balance requires an explicit reason: " +
                definition.id,
        );
    if (
        !openBalance &&
        Math.abs(inputMass - outputMass) >
            WORK_TOLERANCE * Math.max(1, inputMass, outputMass)
    )
        throw new Error(
            "Process violates material mass balance: " + definition.id,
        );
    if (!["active", "passive", "instant"].includes(definition.executionMode))
        throw new Error("Unsupported process mode: " + definition.id);
    const active = definition.executionMode === "active";
    if (
        !Number.isFinite(definition.requiredPersonDays) ||
        (active
            ? definition.requiredPersonDays <= 0
            : definition.requiredPersonDays !== 0) ||
        (definition.executionMode === "passive" &&
            (!Number.isFinite(definition.durationDays) ||
                definition.durationDays! <= 0))
    )
        throw new Error("Unsupported process work model: " + definition.id);
    return {
        definition,
        condition: 1,
        elapsedDays: 0,
        work: {
            minimumProgressPersonDays: processInputWorkStep(definition),
            id: definition.id,
            requiredPersonDays: definition.requiredPersonDays,
            completedPersonDays: 0,
            requiredInput: 0,
            totalOutput: 1,
        },
    };
}
function projectAvailability(
    project: ProjectInstance,
    available: ReadonlyMap<string, number>,
): ReadonlyMap<string, number> {
    return new Map([...available, ...Object.entries(project.resources)]);
}
export function advanceProcess(input: ProcessWorkInput): ProcessWorkResult {
    const { process } = input;
    const passive = process.definition.executionMode !== "active";
    let budget = input.budget;
    let next = process;
    let fraction: number;
    if (passive) {
        const days = input.elapsedDays ?? 0;
        if (!Number.isFinite(days) || days < 0)
            throw new Error(
                "Invalid elapsed process time: " + process.definition.id,
            );
        const instant = process.definition.executionMode === "instant";
        const duration = instant ? 1 : process.definition.durationDays!;
        fraction =
            Math.min(instant ? 1 : days, duration - process.elapsedDays) /
            duration;
        const combined = new Map<string, number>();
        for (const flow of process.definition.inputs)
            combined.set(
                flow.entity.id,
                (combined.get(flow.entity.id) ?? 0) + flow.quantity,
            );
        for (const [id, quantity] of combined)
            if (quantity > 0)
                fraction = Math.min(
                    fraction,
                    (input.available.get(id) ?? 0) / quantity,
                );
        fraction = Math.max(0, fraction);
        next = {
            ...process,
            elapsedDays: process.elapsedDays + fraction * duration,
        };
    } else {
        const work = performWork({
            process: process.work,
            budget,
            labourLimit: Math.min(
                input.labourLimit,
                availableWork(process, input.available),
            ),
            availableInput: 0,
            outputCapacity: 1,
        });
        budget = work.budget;
        fraction = work.usedPersonDays / process.work.requiredPersonDays;
        next = { ...process, work: work.process };
    }
    return {
        process: next,
        budget,
        inputs: process.definition.inputs.map((flow) => ({
            ...flow,
            quantity: flow.quantity * fraction,
        })),
        outputs: process.definition.outputs.map((flow) => ({
            ...flow,
            quantity: flow.quantity * fraction,
        })),
        complete: passive
            ? next.elapsedDays >=
              (process.definition.durationDays ?? 1) - WORK_TOLERANCE
            : next.work.completedPersonDays >=
              next.work.requiredPersonDays - WORK_TOLERANCE,
    };
}
