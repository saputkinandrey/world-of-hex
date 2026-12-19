import { InventoryObservation } from "./inventory-observation";
import {
    orderInventoryOperation,
    cancelInventoryOperation,
    type InventoryOperationRequest,
} from "./inventory-operations";
import {
    addStockContainer,
    reserveLot,
    removeStockContainer,
} from "./container-inventory";
import { sackDefinition } from "./packing-profiles";
import { spoilPendingFood } from "./pending-food-storage";
import { spoilContainedFood } from "./contained-food-storage";
import type { ResourceTransaction } from "./journal-events";
import type { JournalEvent, JournalMessage } from "./journal-events";
import { assertResourceQuantity } from "./resource-portions";
import {
    initialResidentDiets,
    setResidentRation,
    setResidentGrainMode,
    type ResidentDiet,
} from "./resident-diets";
import { advanceRiverFlows } from "./river-flow";
import { disposeExcavatedEarth } from "./earth-disposal";
import { releaseFieldSpace } from "./field-land-process";
import { getBuildingBlueprint } from "./construction-blueprints";
import { resetFieldBiomass } from "./crop-biology";
import { transformCell } from "./process-runtime";
import {
    physicalEntity,
    BUILDABLE_SPACE_ID,
    OCCUPIED_SPACE_ID,
    FIELD_SPACE_ID,
} from "./physical-entities";
import { resourceIndex, type ResourceIndex } from "./resource-index";
import {
    summarizePopulation,
    createFieldCampaign,
    summarizeFieldCampaign,
    storedFoodMassKg,
    applyFoodStorageLoss,
    DAYS_PER_WEEK,
    SQUARE_METERS_PER_HECTARE,
    type FieldCampaign,
    type FieldPhase,
    type LabourBudget,
    type Stock,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";
import {
    orderConstruction,
    claimConstructionSpace,
    cancelConstruction,
    type ConstructionState,
    type BlueprintId,
} from "./construction";
import { getFood } from "./catalog";
import { currentYear, fieldStartBlocker, canSowPlot } from "./agriculture";
import { consumeWeek, type WeeklyConsumption } from "./weekly-consumption";
import { phaseNames } from "./field-phase-labels";
import { TIMBER_ID } from "./materials";
import { sameDependencies } from "./observable";
import { initialNaturalResources } from "./forest-resources";
import { advanceSettlementWork } from "./settlement-work";
import type { WorkAllocation } from "./work-queue";
import type { WorkJob, WorkKind } from "./work-jobs";
import { validateLoggingSite, type LoggingState } from "./logging";
import type { MaterialStock } from "./materials";
import {
    cellInventory,
    setCellInventory,
    totalFood,
    totalMaterials,
    availableCellFood,
    foodAfterAvailableWithdrawal,
    type CellInventories,
} from "./cell-inventory";
import { cellFoodStore } from "./local-food-storage";
import {
    setStockReservation,
    initialStockReservations,
    syncSowingReservation,
    type StockReservation,
    type StockReservationRequest,
} from "./stock-reservations";
import { planSettlementJobs } from "./work-planning";
import { setJobPriority, type WorkState, type WorkPriority } from "./work-jobs";
import {
    createHaulOrder,
    type HaulingState,
    type HaulRequest,
} from "./hauling";
import {
    createTerritory,
    scenarioWithTerritory,
    returnFieldToMeadow,
    type TerritoryState,
} from "./territory-state";
export { getFood } from "./catalog";

export interface WeekReport extends WeeklyConsumption {
    transactions: ResourceTransaction[];
    reservations: readonly StockReservation[];
    week: number;
    fromDay: number;
    toDay: number;
    events: JournalEvent[];
    usedFieldPersonDays: number;
    labourBudget: LabourBudget;
    seedConsumedKg: number;
    fieldPhase: FieldPhase;
    harvestedKg: number;
    fieldLossKg: number;
    usedConstructionPersonDays: number;
    usedLoggingPersonDays: number;
    producedTimberKg: number;
    consumedTimberKg: number;
    materials: MaterialStock;
    inventories: CellInventories;
    usedHaulingPersonDays: number;
    hauledKg: number;
    workAllocations: WorkAllocation[];
    pendingWork: WorkJob[];
    work: WorkState;
}

export interface FarmsteadData {
    territory: TerritoryState;
    elapsedDays: number;
    diets: readonly ResidentDiet[];
    journal: WeekReport[];
    fields: FieldCampaign;
    work: WorkState;
    reservations: StockReservation[];
    pendingEvents: JournalMessage[];
    pendingTransactions: ResourceTransaction[];
    sites: SettlementSite[];
    construction: ConstructionState;
    logging: LoggingState;
    inventories: CellInventories;
    hauling: HaulingState;
}
export interface FarmsteadState extends FarmsteadData {
    readonly stock: Stock;
    readonly materials: MaterialStock;
}
// Read models only: resource consumers must use a specific cell inventory.
interface InventoryTotals {
    stock: Stock;
    materials: MaterialStock;
}
const totalsByInventory = new WeakMap<
    ResourceIndex["stored"],
    InventoryTotals
>();
export function projectFarmsteadState(data: FarmsteadData): FarmsteadState {
    const stored = resourceIndex(data.inventories).stored;
    let totals = totalsByInventory.get(stored);
    if (!totals) {
        totals = {
            stock: totalFood(data.inventories),
            materials: totalMaterials(data.inventories),
        };
        totalsByInventory.set(stored, totals);
    }
    return {
        ...data,
        stock: totals.stock,
        materials: totals.materials,
    };
}

export type FarmsteadCommand =
    | { type: "order-inventory"; request: InventoryOperationRequest }
    | { type: "cancel-inventory"; jobId: string }
    | {
          type: "reserve-lot";
          tileId: string;
          lotId: string;
          owner: string;
          quantity: number;
      }
    | { type: "remove-container"; tileId: string; containerId: string }
    | { type: "remove-field"; fieldId: string }
    | { type: "dispose-earth"; tileId: string }
    | { type: "advance-week" }
    | {
          type: "set-ration";
          residentId: string;
          goodId: string;
          dailyQuantity: number;
      }
    | {
          type: "set-grain-mode";
          residentId: string;
          mode: "automatic" | "manual";
      }
    | { type: "return-meadow"; tileId: string }
    | { type: "start-sowing" }
    | { type: "start-harvest" }
    | { type: "cancel-construction"; projectId: string }
    | { type: "start-construction"; tileId: string; blueprintId: BlueprintId }
    | { type: "select-logging-site"; tileId: string }
    | { type: "set-logging-active"; active: boolean }
    | { type: "order-haul"; request: HaulRequest }
    | { type: "set-stock-reservation"; request: StockReservationRequest }
    | { type: "set-work-priority"; jobId: string; priority: WorkPriority }
    | { type: "reset" };

interface WeekTransition {
    territory: TerritoryState;
    logging: LoggingState;
    reservations: StockReservation[];
    report: WeekReport;
    fields: FieldCampaign;
    sites: SettlementSite[];
    construction: ConstructionState;
    hauling: HaulingState;
    work: WorkState;
}
export const JOURNAL_WEEK_LIMIT = 20;

export function createFarmstead(scenario: FarmsteadScenario): FarmsteadState {
    for (const [id, quantity] of Object.entries(scenario.initialStock)) {
        getFood(id);
        assertResourceQuantity(id, quantity);
    }
    const store = cellFoodStore(
        scenario,
        scenario.sites,
        scenario.settlementTileId,
        scenario.initialStock,
    );
    if (storedFoodMassKg(scenario.initialStock, store) > store.capacityKg)
        throw new Error("Initial food exceeds granary capacity.");
    const initial = projectFarmsteadState({
        territory: createTerritory(scenario),
        elapsedDays: scenario.initialElapsedDays ?? 0,
        diets: initialResidentDiets(scenario),
        journal: [],
        fields: createFieldCampaign(scenario.fields, scenario.crop),
        work: { jobs: [], order: [], nextId: 1 },
        reservations: initialStockReservations(scenario),
        pendingEvents: [],
        pendingTransactions: [],
        sites: [
            ...scenario.sites.map((site) => ({ ...site })),
            ...scenario.fields.map((field) => ({
                id: field.id,
                name: "Поле",
                tileId: field.tileId,
                kind: "field",
                capabilities: { cultivatedAreaHectares: field.areaHectares },
                areaSquareMeters:
                    field.areaHectares * SQUARE_METERS_PER_HECTARE,
            })),
        ],
        construction: {
            projects: [],
        },
        inventories: {
            ...Object.fromEntries(
                scenario.tiles.map((tile) => [
                    tile.id,
                    {
                        food: {},
                        materials: {},
                        lots: [],
                        containers: [],
                        nextLotId: 1,
                        naturalResources: initialNaturalResources(
                            tile,
                            scenario.tileSideMeters,
                        ),
                    },
                ]),
            ),
            [scenario.settlementTileId]: {
                food: { ...scenario.initialStock },
                materials: {},
                naturalResources: initialNaturalResources(
                    scenario.tiles.find(
                        (tile) => tile.id === scenario.settlementTileId,
                    )!,
                    scenario.tileSideMeters,
                ),
            },
        },
        hauling: { orders: [] },
        logging: { tileId: null, active: false },
    });
    let inventories = addStockContainer(
        initial.inventories,
        scenario.settlementTileId,
        {
            id: "initial-bulk-sack",
            definition: sackDefinition,
            parentId: null,
            condition: "usable",
        },
    );
    for (const field of scenario.fields) {
        const area = field.areaHectares * SQUARE_METERS_PER_HECTARE;
        inventories = transformCell({
            id: "existing-field-space",
            inventories,
            tileId: field.tileId,
            inputs: [
                { entity: physicalEntity(BUILDABLE_SPACE_ID), quantity: area },
            ],
            outputs: [
                { entity: physicalEntity(FIELD_SPACE_ID), quantity: area },
            ],
        });
    }
    for (const site of scenario.sites) {
        if (
            !Number.isFinite(site.areaSquareMeters) ||
            site.areaSquareMeters < 0
        )
            throw new Error(
                "Object requires a non-negative footprint: " + site.id,
            );
        inventories = transformCell({
            id: "existing-building-space",
            inventories,
            tileId: site.tileId,
            inputs: [
                {
                    entity: physicalEntity(BUILDABLE_SPACE_ID),
                    quantity: site.areaSquareMeters,
                },
            ],
            outputs: [
                {
                    entity: physicalEntity(OCCUPIED_SPACE_ID),
                    quantity: site.areaSquareMeters,
                },
            ],
        });
    }
    return projectFarmsteadState({ ...initial, inventories });
}

function simulateWeek(
    state: FarmsteadState,
    baseScenario: FarmsteadScenario,
): WeekTransition {
    const observation = new InventoryObservation(state.inventories);
    try {
        return simulateObservedWeek(
            { ...state, inventories: observation.inventories },
            baseScenario,
            observation,
        );
    } finally {
        observation.close();
    }
}
function simulateObservedWeek(
    state: FarmsteadState,
    baseScenario: FarmsteadScenario,
    observation: InventoryObservation,
): WeekTransition {
    const transactions: ResourceTransaction[] = [...state.pendingTransactions];
    const scenario = scenarioWithTerritory(baseScenario, state.territory);
    const environmentStart = observation.mark();
    const flowingInventories = advanceRiverFlows(state.inventories, scenario);
    transactions.push({
        purpose: "environment",
        label: "Environment",
        movements: observation.since(environmentStart),
    });
    const camp = cellInventory(flowingInventories, scenario.settlementTileId);
    const food = consumeWeek({
        stock: availableCellFood(camp),
        storageLossProgress: camp.storageLossProgress,
        diets: state.diets,
        scenario,
        sites: state.sites,
        store: cellFoodStore(
            scenario,
            state.sites,
            scenario.settlementTileId,
            camp.food,
        ),
    });
    let inventories = setCellInventory(
        flowingInventories,
        scenario.settlementTileId,
        {
            ...camp,
            food: foodAfterAvailableWithdrawal(camp, food.stock),
            storageLossProgress: food.storageLossProgress,
        },
    );
    const storageStart = observation.mark();
    const losses = new Map(
        food.storageLosses.map((loss) => [loss.goodId, { ...loss }]),
    );
    for (const [tileId, inventory] of Object.entries(inventories)) {
        if (
            tileId === scenario.settlementTileId ||
            Object.keys(inventory.food).length === 0
        )
            continue;
        const result = applyFoodStorageLoss(
            availableCellFood(inventory),
            cellFoodStore(scenario, state.sites, tileId, inventory.food),
            DAYS_PER_WEEK,
            inventory.storageLossProgress,
        );
        inventories = setCellInventory(inventories, tileId, {
            ...inventory,
            food: foodAfterAvailableWithdrawal(inventory, result.stock),
            storageLossProgress: result.progress,
        });
        for (const loss of result.losses) {
            const previous = losses.get(loss.goodId);
            losses.set(loss.goodId, {
                ...loss,
                quantity: (previous?.quantity ?? 0) + loss.quantity,
                massKg: (previous?.massKg ?? 0) + loss.massKg,
            });
        }
    }
    const containedStorage = spoilContainedFood(
        inventories,
        scenario,
        state.sites,
        DAYS_PER_WEEK,
    );
    inventories = containedStorage.inventories;
    for (const loss of containedStorage.losses) {
        const previous = losses.get(loss.goodId);
        losses.set(loss.goodId, {
            ...loss,
            quantity: (previous?.quantity ?? 0) + loss.quantity,
            massKg: (previous?.massKg ?? 0) + loss.massKg,
        });
    }
    inventories = spoilPendingFood(
        inventories,
        scenario,
        state.sites,
        DAYS_PER_WEEK,
    );
    transactions.push({
        purpose: "food",
        label: "Food",
        movements: food.lines
            .filter((line) => line.consumed > 0)
            .map((line) => ({
                tileId: scenario.settlementTileId,
                resourceId: line.goodId,
                direction: "input" as const,
                quantity: line.consumed,
            })),
    });
    transactions.push({
        purpose: "storage",
        label: "Storage",
        movements: [
            ...food.storageLosses.map((loss) => ({
                tileId: scenario.settlementTileId,
                resourceId: loss.goodId,
                direction: "input" as const,
                quantity: loss.quantity,
            })),
            ...observation.since(storageStart),
        ],
    });
    const work = advanceSettlementWork({
        observation,
        scenario,
        territory: state.territory,
        elapsedDays: state.elapsedDays,
        fields: state.fields,
        logging: state.logging,
        hauling: state.hauling,
        construction: state.construction,
        inventories,
        sites: state.sites,
        work: state.work,
        reservations: state.reservations,
        budget: {
            availablePersonDays:
                summarizePopulation(scenario.population).workforce *
                DAYS_PER_WEEK,
            usedPersonDays: 0,
        },
    });
    transactions.push(...work.transactions);
    const fields = work.fields;
    const summary = summarizeFieldCampaign(fields);
    const usedLabour = (kind: WorkKind): number =>
        work.queue.allocations
            .filter((entry) => entry.task.kind === kind)
            .reduce((sum, entry) => sum + entry.personDays, 0);
    const events: JournalEvent[] = [
        ...state.pendingEvents,
        ...state.pendingTransactions.map((transaction) => ({
            kind: "process" as const,
            ...transaction,
        })),
        ...work.events,
    ];
    if (summary.phase !== summarizeFieldCampaign(state.fields).phase)
        events.push({
            kind: "message",
            message: "Фаза поля: " + phaseNames[summary.phase] + ".",
        });
    return {
        territory: work.territory,
        logging: work.logging,
        reservations: work.reservations,
        fields,
        sites: [...state.sites, ...work.completedSites],
        construction: work.construction,
        hauling: work.hauling,
        work: work.work,
        report: {
            ...food,
            transactions,
            reservations: work.reservations,
            storageLosses: [...losses.values()],
            stock: totalFood(work.inventories),
            materials: totalMaterials(work.inventories),
            inventories: work.inventories,
            week: state.elapsedDays / DAYS_PER_WEEK + 1,
            fromDay: state.elapsedDays + 1,
            toDay: state.elapsedDays + DAYS_PER_WEEK,
            events,
            usedFieldPersonDays: usedLabour("field"),
            usedLoggingPersonDays: work.queue.allocations
                .filter(
                    (entry) =>
                        entry.task.kind === "production" &&
                        entry.task.outputGoodId === TIMBER_ID,
                )
                .reduce((sum, entry) => sum + entry.personDays, 0),
            usedHaulingPersonDays: usedLabour("hauling"),
            usedConstructionPersonDays: usedLabour("construction"),
            labourBudget: work.queue.budget,
            workAllocations: work.queue.allocations,
            pendingWork: work.queue.pending,
            work: work.work,
            producedTimberKg: work.producedTimberKg,
            consumedTimberKg: work.consumedTimberKg,
            hauledKg: work.hauledKg,
            seedConsumedKg: work.seedConsumedKg,
            fieldPhase: summary.phase,
            harvestedKg: work.harvestedKg,
            fieldLossKg: work.fieldLossKg,
        },
    };
}
export function previewWeek(
    state: FarmsteadState,
    scenario: FarmsteadScenario,
): WeekReport {
    return simulateWeek(state, scenario).report;
}

function removeCultivation(
    state: FarmsteadState,
    scenario: FarmsteadScenario,
    tileId: string,
    fieldId?: string,
): FarmsteadState {
    const removed = state.territory.fields.filter(
        (field) =>
            field.tileId === tileId && (!fieldId || field.id === fieldId),
    );
    const pending = fieldId
        ? []
        : state.construction.projects.filter(
              (project) =>
                  project.tileId === tileId &&
                  !project.cancelled &&
                  project.completedAtWeek === null &&
                  getBuildingBlueprint(project.blueprintId).result.capabilities
                      .cultivatedAreaHectares !== undefined,
          );
    if (!removed.length && !pending.length)
        throw new Error("В клетке нет поля или его обустройства.");
    const ids = new Set(removed.map((field) => field.id));
    let inventories = releaseFieldSpace(
        state.inventories,
        tileId,
        removed.reduce(
            (sum, field) =>
                sum + field.areaHectares * SQUARE_METERS_PER_HECTARE,
            0,
        ),
    );
    for (const plot of state.fields.plots.filter((plot) =>
        ids.has(plot.fieldId),
    ))
        inventories = resetFieldBiomass(inventories, tileId, {
            biomass: plot.biomass,
            outputOwnerId: plot.fieldId,
        });
    let construction = state.construction;
    for (const project of pending) {
        inventories = claimConstructionSpace(
            inventories,
            project.tileId,
            project.blueprintId,
            true,
        );
        construction = cancelConstruction(construction, project.id);
    }
    const change = returnFieldToMeadow(
        state.territory,
        state.fields,
        tileId,
        scenario,
        fieldId,
    );
    const after = scenarioWithTerritory(scenario, change.territory);
    return {
        ...state,
        ...change,
        inventories,
        construction,
        sites: state.sites.filter((site) => !ids.has(site.id)),
        reservations: syncSowingReservation(
            state.reservations,
            scenario,
            after,
        ),
        pendingEvents: [
            ...state.pendingEvents,
            {
                kind: "message",
                tileId,
                message: "Поле упразднено; занятая им площадь освобождена.",
            },
        ],
    };
}

function executeCommand(
    state: FarmsteadState,
    scenario: FarmsteadScenario,
    command: FarmsteadCommand,
): FarmsteadState {
    switch (command.type) {
        case "order-inventory":
            return {
                ...state,
                work: orderInventoryOperation(
                    state.work,
                    state.inventories,
                    scenario,
                    command.request,
                ),
            };
        case "cancel-inventory":
            return {
                ...state,
                work: cancelInventoryOperation(state.work, command.jobId),
            };
        case "reserve-lot":
            return {
                ...state,
                inventories: reserveLot(
                    state.inventories,
                    command.tileId,
                    command.lotId,
                    command.owner,
                    command.quantity,
                ),
            };
        case "remove-container": {
            const inventories = removeStockContainer(
                state.inventories,
                command.tileId,
                command.containerId,
            );
            const ids = state.work.jobs
                .filter(
                    (job) =>
                        job.inventoryOperation &&
                        "containerId" in job.inventoryOperation.request &&
                        (job.inventoryOperation.request.containerId ===
                            command.containerId ||
                            (job.inventoryOperation.request.action === "nest" &&
                                job.inventoryOperation.request.parentId ===
                                    command.containerId)),
                )
                .map((job) => job.id);
            const work = ids.reduce(
                (current, id) => cancelInventoryOperation(current, id),
                state.work,
            );
            return { ...state, inventories, work };
        }
        case "dispose-earth":
            if (!scenario.tiles.some((tile) => tile.id === command.tileId))
                throw new Error(
                    "Неизвестная клетка для утилизации грунта: " +
                        command.tileId,
                );
            return {
                ...state,
                inventories: disposeExcavatedEarth(
                    state.inventories,
                    command.tileId,
                ),
                pendingEvents: [
                    ...state.pendingEvents,
                    {
                        kind: "message",
                        tileId: command.tileId,
                        message: "Выкопанный грунт утилизирован.",
                    },
                ],
            };
        case "remove-field": {
            const field = state.territory.fields.find(
                (field) => field.id === command.fieldId,
            );
            if (!field) throw new Error("Поле не найдено: " + command.fieldId);
            return removeCultivation(state, scenario, field.tileId, field.id);
        }
        case "return-meadow": {
            return removeCultivation(state, scenario, command.tileId);
        }
        case "set-stock-reservation":
            return {
                ...state,
                reservations: setStockReservation(
                    state.reservations,
                    scenario,
                    command.request,
                ),
            };
        case "set-work-priority": {
            const work = setJobPriority(
                state.work,
                command.jobId,
                command.priority,
            );
            if (work === state.work) return state;
            return {
                ...state,
                work,
            };
        }
        case "set-logging-active":
            if (command.active && state.logging.tileId === null)
                throw new Error("Сначала выберите лес для заготовки.");
            if (state.logging.active === command.active) return state;
            return {
                ...state,
                logging: { ...state.logging, active: command.active },
            };
        case "order-haul": {
            const hauling = {
                ...state.hauling,
                orders: [
                    ...state.hauling.orders,
                    createHaulOrder(
                        command.request,
                        scenario,
                        state.hauling.orders.length + 1,
                    ),
                ],
            };
            return {
                ...state,
                hauling,
            };
        }
        case "select-logging-site":
            validateLoggingSite(command.tileId, scenario);
            if (state.logging.tileId === command.tileId && state.logging.active)
                return state;
            return {
                ...state,
                logging: { tileId: command.tileId, active: true },
            };
        case "cancel-construction": {
            const construction = cancelConstruction(
                state.construction,
                command.projectId,
            );
            const project = state.construction.projects.find(
                (project) => project.id === command.projectId,
            )!;
            return {
                ...state,
                construction,
                inventories: project.cancelled
                    ? state.inventories
                    : claimConstructionSpace(
                          state.inventories,
                          project.tileId,
                          project.blueprintId,
                          true,
                      ),
            };
        }
        case "start-construction": {
            const ordered = orderConstruction({
                inventories: state.inventories,
                scenario,

                sites: state.sites,
                construction: state.construction,
                tileId: command.tileId,
                blueprintId: command.blueprintId,
            });
            return {
                ...state,
                ...ordered,
            };
        }
        case "set-grain-mode": {
            const diets = setResidentGrainMode(
                state.diets,
                command.residentId,
                command.mode,
            );
            return diets === state.diets ? state : { ...state, diets };
        }
        case "reset":
            return createFarmstead(scenario);
        case "start-sowing": {
            const reason = fieldStartBlocker(state, scenario, "sowing");
            if (reason) throw new Error(reason);
            const year = currentYear(state.elapsedDays);
            const candidates = new Set(
                state.fields.plots
                    .filter((plot) => canSowPlot(plot, year))
                    .map((plot) => plot.fieldId),
            );
            const fresh = createFieldCampaign(
                scenario.fields.filter((field) => candidates.has(field.id)),
                scenario.crop,
            );
            const activeHarvest =
                state.fields.harvestOrdered &&
                state.fields.plots.some(
                    (plot) =>
                        !candidates.has(plot.fieldId) &&
                        [
                            "growing",
                            "ready",
                            "harvesting",
                            "storage-blocked",
                        ].includes(plot.phase),
                );
            const fields = {
                ...state.fields,
                lastSownYear: year,
                harvestOrdered: activeHarvest,
                plots: state.fields.plots.map((plot) =>
                    candidates.has(plot.fieldId)
                        ? {
                              ...fresh.plots.find(
                                  (entry) => entry.fieldId === plot.fieldId,
                              )!,
                              phase: "sowing" as const,
                              sowingOpen: true,
                          }
                        : plot,
                ),
            };
            let inventories = state.inventories;
            for (const field of scenario.fields.filter((field) =>
                candidates.has(field.id),
            ))
                inventories = resetFieldBiomass(inventories, field.tileId, {
                    biomass: state.fields.plots.find(
                        (plot) => plot.fieldId === field.id,
                    )!.biomass,
                    outputOwnerId: field.id,
                });
            return {
                ...state,
                inventories,
                fields,
                pendingEvents: [
                    ...state.pendingEvents,
                    {
                        kind: "message",
                        message:
                            "Посев поставлен в очередь. Семена и труд будут расходоваться при выполнении работ.",
                    },
                ],
            };
        }
        case "start-harvest": {
            const reason = fieldStartBlocker(state, scenario, "harvesting");
            if (reason) throw new Error(reason);
            return {
                ...state,
                fields: { ...state.fields, harvestOrdered: true },
                pendingEvents: [
                    ...state.pendingEvents,
                    {
                        kind: "message",
                        message: "Сбор урожая поставлен в очередь.",
                    },
                ],
            };
        }
        case "set-ration": {
            const diets = setResidentRation(state.diets, {
                ...command,
                grainId: scenario.crop.goodId,
            });
            return diets === state.diets ? state : { ...state, diets };
        }
        case "advance-week": {
            const next = simulateWeek(state, scenario);
            return {
                ...state,
                territory: next.territory,
                logging: next.logging,
                reservations: next.reservations,
                elapsedDays: next.report.toDay,
                inventories: next.report.inventories,
                fields: next.fields,
                sites: next.sites,
                construction: next.construction,
                hauling: next.hauling,
                work: next.work,
                pendingEvents: [],
                pendingTransactions: [],
                journal: [next.report, ...state.journal].slice(
                    0,
                    JOURNAL_WEEK_LIMIT,
                ),
            };
        }
        default:
            throw new Error(
                "Unsupported farmstead command: " +
                    (command as FarmsteadCommand).type,
            );
    }
}

export function applyCommand(
    state: FarmsteadState,
    baseScenario: FarmsteadScenario,
    command: FarmsteadCommand,
): FarmsteadState {
    if (command.type === "reset") return createFarmstead(baseScenario);
    const scenario = scenarioWithTerritory(baseScenario, state.territory);
    const observation = new InventoryObservation(state.inventories);
    let next: FarmsteadState;
    let changes: ReturnType<InventoryObservation["since"]>;
    try {
        next = executeCommand(
            { ...state, inventories: observation.inventories },
            scenario,
            command,
        );
        changes = observation.since(0);
        if (next.inventories === observation.inventories)
            next = { ...next, inventories: state.inventories };
    } finally {
        observation.close();
    }
    if (changes.length)
        next = {
            ...next,
            pendingTransactions: [
                ...next.pendingTransactions,
                {
                    purpose:
                        command.type === "dispose-earth" ? "disposal" : "land",
                    label:
                        command.type === "dispose-earth"
                            ? "Утилизация грунта"
                            : "Использование участка",
                    movements: changes,
                },
            ],
        };
    if (
        next === state ||
        Object.keys(next)
            .filter((key) => key !== "stock" && key !== "materials")
            .every((key) =>
                Object.is(
                    next[key as keyof FarmsteadData],
                    state[key as keyof FarmsteadData],
                ),
            )
    )
        return state;
    const planningInputs = (value: FarmsteadState): readonly unknown[] => [
        value.territory,
        value.fields,
        value.construction,
        value.logging,
        value.hauling,
        value.inventories,
        value.sites,
        value.work,
        value.reservations,
        value.elapsedDays,
    ];
    if (sameDependencies(planningInputs(state), planningInputs(next)))
        return projectFarmsteadState(next);
    const plan = planSettlementJobs({
        ...next,
        scenario: scenarioWithTerritory(baseScenario, next.territory),
        fieldLabour: new Map(),
    });
    return projectFarmsteadState({
        ...next,
        work: plan.work,
        hauling: plan.hauling,
    });
}
