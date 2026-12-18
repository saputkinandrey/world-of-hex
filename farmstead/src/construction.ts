import type { FlowObserver } from "./process-runtime";
import { transformCell } from "./process-runtime";
import { BUILDABLE_SPACE_ID, physicalEntity } from "./physical-entities";
import { applyFlow } from "./process-runtime";
import {
    advanceProject,
    canAdvanceProject,
    createProject,
    projectDemand,
    projectWork,
    WORK_TOLERANCE,
    type FlowEntry,
    type LabourBudget,
    type ProjectInstance,
    type WorkProcess,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";
import { TIMBER_ID, TIMBER_KG_PER_PERSON_DAY } from "./materials";
import {
    cellInventory,
    resourceQuantity,
    type CellInventories,
} from "./cell-inventory";
import { materializeSite } from "./site-results";
import {
    getBuildingBlueprint,
    type BlueprintId,
} from "./construction-blueprints";
export { buildingBlueprints } from "./construction-blueprints";
export type { BlueprintId } from "./construction-blueprints";

export interface ConstructionEstimate {
    materials: readonly FlowEntry[];
    woodKg: number;
    loggingPersonDays: number;
    assemblyPersonDays: number;
}
export function estimateConstruction(id: BlueprintId): ConstructionEstimate {
    const graph = createProject(getBuildingBlueprint(id).project);
    const demand = projectDemand(graph);
    const woodKg = demand.get(TIMBER_ID)?.quantity ?? 0;
    return {
        materials: [...demand.values()].filter(
            (flow) =>
                flow.entity.kind === "good" && flow.quantity > WORK_TOLERANCE,
        ),
        woodKg,
        loggingPersonDays: woodKg / TIMBER_KG_PER_PERSON_DAY,
        assemblyPersonDays: projectWork(graph).requiredPersonDays,
    };
}
export interface ConstructionProject {
    id: string;
    name: string;
    tileId: string;
    blueprintId: BlueprintId;
    graph: ProjectInstance;
    assembly: WorkProcess;
    consumedResources: Readonly<Record<string, number>>;
    completedAtWeek: number | null;
    cancelled: boolean;
}
export function isActiveConstruction(project: ConstructionProject): boolean {
    return project.completedAtWeek === null && !project.cancelled;
}
export interface ConstructionState {
    projects: ConstructionProject[];
}
interface ConstructionOrder {
    inventories: CellInventories;
    scenario: FarmsteadScenario;
    sites: readonly SettlementSite[];
    construction: ConstructionState;
    tileId: string;
    blueprintId: BlueprintId;
}
export function constructionBlocker(input: ConstructionOrder): string | null {
    const tile = input.scenario.tiles.find(
        (entry) => entry.id === input.tileId,
    );
    if (!tile || !["meadow", "settlement", "field"].includes(tile.terrain))
        return "Постройку можно заказать на лугу или свободной части полевой клетки; лес, река и холмы пока не поддерживаются.";
    const freeArea =
        cellInventory(input.inventories, tile.id).naturalResources[
            BUILDABLE_SPACE_ID
        ] ?? 0;
    if (
        getBuildingBlueprint(input.blueprintId).areaSquareMeters >
        freeArea + WORK_TOLERANCE
    )
        return "Недостаточно свободной строительной площади в клетке.";
    return null;
}
function assemblyReadModel(
    id: string,
    graph: ProjectInstance,
    woodKg: number,
): WorkProcess {
    return {
        ...projectWork(graph),
        id: `${id}-assembly`,
        requiredInput: woodKg,
    };
}
export interface ConstructionOrderResult {
    construction: ConstructionState;
    inventories: CellInventories;
}
export function orderConstruction(
    input: ConstructionOrder,
): ConstructionOrderResult {
    const blueprint = getBuildingBlueprint(input.blueprintId);
    const blocker = constructionBlocker(input);
    if (blocker) throw new Error(blocker);
    const id = `construction-${input.construction.projects.length + 1}`;
    const graph = createProject(blueprint.project);
    return {
        inventories: claimConstructionSpace(
            input.inventories,
            input.tileId,
            input.blueprintId,
        ),
        construction: {
            ...input.construction,
            projects: [
                ...input.construction.projects,
                {
                    id,
                    name: `${blueprint.name} №${input.construction.projects.length + 1}`,
                    tileId: input.tileId,
                    blueprintId: input.blueprintId,
                    graph,
                    assembly: assemblyReadModel(
                        id,
                        graph,
                        estimateConstruction(input.blueprintId).woodKg,
                    ),
                    consumedResources: {},
                    completedAtWeek: null,
                    cancelled: false,
                },
            ],
        },
    };
}
export function cancelConstruction(
    construction: ConstructionState,
    projectId: string,
): ConstructionState {
    const project = construction.projects.find(
        (entry) => entry.id === projectId,
    );
    if (!project) throw new Error("Стройка не найдена: " + projectId);
    if (project.completedAtWeek !== null)
        throw new Error("Завершённую стройку нельзя отменить: " + projectId);
    if (project.cancelled) return construction;
    return {
        ...construction,
        projects: construction.projects.map((entry) =>
            entry.id === projectId ? { ...entry, cancelled: true } : entry,
        ),
    };
}
export function constructionAvailable(
    project: ConstructionProject,
    inventories: CellInventories,
): ReadonlyMap<string, number> {
    const cell = cellInventory(inventories, project.tileId);
    const available = new Map<string, number>();
    for (const process of project.graph.processes)
        for (const flow of process.definition.inputs)
            if (flow.entity.locationScope === "cell")
                available.set(
                    flow.entity.id,
                    flow.entity.kind === "good"
                        ? resourceQuantity(cell, flow.entity.id)
                        : (cell.naturalResources[flow.entity.id] ?? 0),
                );
    return available;
}
export function constructionCanWork(
    project: ConstructionProject,
    available: ReadonlyMap<string, number>,
): boolean {
    return (
        isActiveConstruction(project) &&
        canAdvanceProject(project.graph, available)
    );
}
interface ConstructionWeekInput {
    onFlow?: FlowObserver;
    construction: ConstructionState;
    budget: LabourBudget;
    labourLimit: number;
    week: number;
    inventories: CellInventories;
    inputLimits?: ReadonlyMap<string, ReadonlyMap<string, number>>;
}
interface ConstructionWeekResult {
    construction: ConstructionState;
    budget: LabourBudget;
    completedSites: SettlementSite[];
    inventories: CellInventories;
    consumedTimberKg: number;
}
export function advanceConstruction(
    input: ConstructionWeekInput,
): ConstructionWeekResult {
    let budget = input.budget;
    let labourLimit = input.labourLimit;
    let inventories = input.inventories;
    let consumedTimberKg = 0;
    const completedSites: SettlementSite[] = [];
    const projects = input.construction.projects.map((project) => {
        if (!isActiveConstruction(project)) return project;
        const before = budget.usedPersonDays;
        const result = advanceProject({
            project: project.graph,
            budget,
            labourLimit,
            available:
                input.inputLimits?.get(`build:${project.id}`) ??
                constructionAvailable(project, inventories),
        });
        budget = result.budget;
        labourLimit = Math.max(
            0,
            labourLimit - (budget.usedPersonDays - before),
        );
        for (const flow of result.inputs)
            inventories = applyFlow(
                inventories,
                project.tileId,
                flow,
                -1,
                input.onFlow,
            );
        for (const flow of result.outputs)
            inventories = applyFlow(
                inventories,
                project.tileId,
                flow,
                1,
                input.onFlow,
            );
        const consumedResources = { ...project.consumedResources };
        for (const flow of result.inputs)
            if (flow.entity.locationScope === "cell" && flow.quantity > 0)
                consumedResources[flow.entity.id] =
                    (consumedResources[flow.entity.id] ?? 0) + flow.quantity;
        const wood = result.inputs
            .filter((flow) => flow.entity.id === TIMBER_ID)
            .reduce((sum, flow) => sum + flow.quantity, 0);
        consumedTimberKg += wood;
        if (result.complete) {
            const blueprint = getBuildingBlueprint(project.blueprintId);
            completedSites.push(materializeSite(project, blueprint));
        }
        return {
            ...project,
            graph: result.project,
            assembly: assemblyReadModel(
                project.id,
                result.project,
                project.assembly.requiredInput,
            ),
            consumedResources,
            completedAtWeek: result.complete ? input.week : null,
        };
    });
    return {
        construction: { ...input.construction, projects },
        budget,
        completedSites,
        inventories,
        consumedTimberKg,
    };
}

export function claimConstructionSpace(
    inventories: CellInventories,
    tileId: string,
    blueprintId: BlueprintId,
    release = false,
): CellInventories {
    const blueprint = getBuildingBlueprint(blueprintId);
    const quantity = blueprint.areaSquareMeters;
    return transformCell({
        id: release ? "release-building-space" : "claim-building-space",
        inventories,
        tileId,
        inputs: [
            {
                entity: physicalEntity(
                    release ? blueprint.spaceResourceId : BUILDABLE_SPACE_ID,
                ),
                quantity,
            },
        ],
        outputs: [
            {
                entity: physicalEntity(
                    release ? BUILDABLE_SPACE_ID : blueprint.spaceResourceId,
                ),
                quantity,
            },
        ],
    });
}
