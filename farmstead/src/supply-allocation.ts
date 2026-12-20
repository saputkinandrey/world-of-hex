import { physicalEntity } from "./physical-entities";
import {
    orderInventoryOperation,
    type InventoryOperationRequest,
} from "./inventory-operations";
import { reservedLotQuantity } from "./stock-lots";
import { WORK_TOLERANCE, type FieldCampaign } from "@wohex/domain-data/economy";
import {
    productionRecipe,
    productionProcess,
    productionOutput,
    productionLocations,
} from "./production";
import {
    resourceIndex,
    stockAccessIndex,
    type ResourceIndex,
    type StockAccessIndex,
} from "./resource-index";
import {
    ResourceAvailability,
    ProductionAvailability,
    type QuantityPool,
} from "./resource-availability";
import type { ConstructionState } from "./construction";
import type { FarmsteadScenario } from "./scenario-types";
import type { CellInventories } from "./cell-inventory";
import type { StockReservation } from "./stock-reservations";
import {
    createHaulOrder,
    findHaulingDistance,
    remainingHaulQuantity,
    retargetHaulOrder,
    type HaulOrder,
    type HaulingState,
} from "./hauling";
import {
    defineJob,
    effectivePriority,
    isActiveJob,
    workPriorities,
    type WorkJob,
    type WorkState,
} from "./work-jobs";
import { supplyDemands, type SupplyDemand } from "./supply-demands";

interface WorkSupplyInput {
    fields: FieldCampaign;
    reservations: readonly StockReservation[];
    construction: ConstructionState;
    hauling: HaulingState;
    inventories: CellInventories;
    scenario: FarmsteadScenario;
    work: WorkState;
}
export interface WorkSupplyResult {
    hauling: HaulingState;
    work: WorkState;
    resourceLimits: ReadonlyMap<string, number>;
    inputLimits: ReadonlyMap<string, ReadonlyMap<string, number>>;
}
interface Source {
    tileId: string;
    distance: number;
}

interface DeliveryPlan {
    demand: SupplyDemand;
    source: string;
    physical: number;
    future: number;
    previous?: HaulOrder;
}

// Consumer adapters supply requirements, never their own allocation algorithms.
class SupplyAllocation {
    private readonly index: ResourceIndex;
    private readonly accessIndex: StockAccessIndex;
    private readonly pools = new Map<string, QuantityPool>();
    private readonly outputPools = new Map<string, QuantityPool>();
    readonly limits = new Map<string, number>();
    readonly inputLimits = new Map<string, Map<string, number>>();
    private readonly incoming = new Map<string, number>();
    private readonly needs = new Map<string, number>();
    private readonly deliveries: DeliveryPlan[] = [];
    private readonly packedClaims = new Map<string, number>();
    private readonly unpackJobs = new Set<string>();
    private readonly sourceOrders = new Map<
        QuantityPool,
        Map<string, Source[]>
    >();
    private readonly jobPositions = new Map<string, number>();
    private readonly orderPositions = new Map<string, number>();
    jobs: WorkJob[];
    orders: HaulOrder[];
    nextId: number;
    constructor(private readonly input: WorkSupplyInput) {
        this.index = resourceIndex(input.inventories);
        this.accessIndex = stockAccessIndex(input.inventories);
        this.jobs = input.work.jobs.map((job, index) => {
            this.jobPositions.set(job.id, index);
            if (job.demandPriority === undefined) return job;
            const { demandPriority, ...rest } = job;
            return rest;
        });
        this.orders = [...input.hauling.orders];
        this.orders.forEach((order, index) =>
            this.orderPositions.set(order.id, index),
        );
        this.nextId = input.work.nextId;
    }
    private stock(id: string, natural = false): QuantityPool {
        const key = `${natural ? "natural" : "stored"}:${id}`;
        let pool = this.pools.get(key);
        if (!pool) {
            pool = new ResourceAvailability(
                (natural ? this.index.natural : this.accessIndex.available).get(
                    id,
                ),
                {
                    quantityStep: natural
                        ? undefined
                        : physicalEntity(id).quantityStep,
                },
            );
            this.pools.set(key, pool);
        }
        return pool;
    }
    private production(id: string): QuantityPool {
        let pool = this.outputPools.get(id);
        if (pool) return pool;
        const recipe = productionRecipe(id);
        if (!recipe) return new ResourceAvailability();
        const output = productionOutput(recipe);
        const processes = new Map<
            string,
            ReturnType<typeof productionProcess>
        >();
        pool = new ProductionAvailability(
            recipe.process.inputs
                .filter((flow) => flow.quantity > 0)
                .map((flow) => ({
                    pool: this.stock(
                        flow.entity.id,
                        flow.entity.kind === "resource",
                    ),
                    quantityPerOutput: (tileId: string) => {
                        let process = processes.get(tileId);
                        if (!process) {
                            process = productionProcess(
                                recipe,
                                this.input.scenario,
                                tileId,
                            );
                            processes.set(tileId, process);
                        }
                        return (
                            (process.inputs.find(
                                (entry) => entry.entity.id === flow.entity.id,
                            )?.quantity ?? 0) / output
                        );
                    },
                })),
            productionLocations(this.input.scenario, recipe),
            physicalEntity(id).quantityStep,
        );
        this.outputPools.set(id, pool);
        return pool;
    }
    private take(pool: QuantityPool, tile: string, wanted: number): number {
        const available = Math.max(0, Math.min(wanted, pool.get(tile) ?? 0));
        const amount = pool.quantityStep
            ? Math.floor(available / pool.quantityStep + WORK_TOLERANCE) *
              pool.quantityStep
            : available;
        pool.set(tile, Math.max(0, (pool.get(tile) ?? 0) - amount));
        return amount;
    }
    private addLimit(id: string, quantity: number): void {
        this.limits.set(id, (this.limits.get(id) ?? 0) + quantity);
    }
    private key(demand: SupplyDemand): string {
        return `${demand.tileId}|${demand.flow.entity.id}`;
    }
    private canAdvanceLocal(demands: readonly SupplyDemand[]): boolean {
        const requirement = demands[0].localWork;
        if (!requirement) return true;
        const available = new Map<string, number>();
        for (const demand of demands) {
            const pool = this.stock(
                demand.flow.entity.id,
                demand.flow.entity.kind === "resource",
            );
            available.set(
                demand.flow.entity.id,
                pool.get(demand.localInputTileId ?? demand.tileId) ?? 0,
            );
        }
        return requirement.canAdvance(available);
    }
    private allocateConsumers(demands: readonly SupplyDemand[]): void {
        const groups = new Map<string, SupplyDemand[]>();
        for (const demand of demands) {
            const id = demand.jobId ?? demand.id;
            const group = groups.get(id) ?? [];
            group.push(demand);
            groups.set(id, group);
        }
        const pending = [...groups.values()];
        // Priority remains strict. Within one priority, currently executable
        // consumers claim first; blocked backlogs only account for the remainder
        // when planning supply. Multi-input eligibility is evaluated atomically.
        let cursor = 0;
        while (cursor < pending.length) {
            const priority = pending[cursor][0].priority;
            const deferred: SupplyDemand[][] = [];
            while (
                cursor < pending.length &&
                pending[cursor][0].priority === priority
            ) {
                const group = pending[cursor++];
                if (this.canAdvanceLocal(group)) {
                    for (const demand of group) {
                        this.local(demand);
                        this.physical(demand);
                    }
                } else deferred.push(group);
            }
            for (const group of deferred)
                for (const demand of group) {
                    this.local(demand);
                    this.physical(demand);
                }
        }
    }
    private localClaim(demand: SupplyDemand): number {
        const quantity = this.take(
            this.stock(
                demand.flow.entity.id,
                demand.flow.entity.kind === "resource",
            ),
            demand.tileId,
            demand.flow.quantity,
        );
        if (demand.jobId) {
            let limits = this.inputLimits.get(demand.jobId!);
            if (!limits) {
                limits = new Map();
                this.inputLimits.set(demand.jobId!, limits);
            }
            limits.set(demand.flow.entity.id, quantity);
            this.addLimit(demand.jobId, quantity);
        }
        return quantity;
    }
    private sources(pool: QuantityPool, destination: string): Source[] {
        let destinations = this.sourceOrders.get(pool);
        if (!destinations) {
            destinations = new Map();
            this.sourceOrders.set(pool, destinations);
        }
        const cached = destinations.get(destination);
        if (cached) return cached;
        // Pools only lose claims within an allocation. Candidate order is stable;
        // take() still checks current, unpromised quantities before every claim.
        const ordered = [...pool.entries()]
            .filter(
                ([tile, quantity]) =>
                    tile !== destination && quantity > WORK_TOLERANCE,
            )
            .map(([tileId]) => ({
                tileId,
                distance: findHaulingDistance(
                    this.input.scenario,
                    tileId,
                    destination,
                ),
            }))
            .filter((entry): entry is Source => entry.distance !== null)
            .sort(
                (a, b) =>
                    a.distance - b.distance || a.tileId.localeCompare(b.tileId),
            );
        destinations.set(destination, ordered);
        return ordered;
    }
    private cancel(order: HaulOrder): void {
        this.orders = this.orders.map((entry) =>
            entry.id === order.id ? { ...entry, cancelled: true } : entry,
        );
        this.jobs = this.jobs.map((job) =>
            job.id === `haul:${order.id}` && isActiveJob(job)
                ? {
                      ...job,
                      status: "cancelled",
                      blockedReason:
                          "Потребность доставки изменилась или исчезла",
                  }
                : job,
        );
    }
    private producer(
        demand: SupplyDemand,
        tile: string,
        quantity: number,
        existingId?: string,
    ): string | undefined {
        if (quantity <= WORK_TOLERANCE) return undefined;
        const recipe = productionRecipe(demand.flow.entity.id);
        if (!recipe)
            throw new Error(
                "Missing production recipe: " + demand.flow.entity.id,
            );
        let job = existingId
            ? this.jobs[this.jobPositions.get(existingId) ?? -1]
            : undefined;
        if (job && !isActiveJob(job)) job = undefined;
        job ??= this.jobs.find(
            (entry) =>
                entry.kind === "production" &&
                entry.outputGoodId === demand.flow.entity.id &&
                entry.entityId === tile &&
                entry.parentId === null &&
                !entry.stockReservationId &&
                entry.requestedOutput === null &&
                entry.priority === workPriorities.onDemand &&
                entry.status !== "paused" &&
                isActiveJob(entry),
        );
        job ??= this.jobs.find(
            (entry) =>
                entry.kind === "production" &&
                entry.outputGoodId === demand.flow.entity.id &&
                entry.entityId === tile &&
                entry.parentId === (demand.jobId ?? null) &&
                entry.stockReservationId === demand.stockReservationId &&
                entry.requestedOutput !== null &&
                isActiveJob(entry) &&
                !this.limits.has(entry.id),
        );
        if (!job) {
            job = {
                ...defineJob({
                    id: `extraction-${this.nextId++}`,
                    kind: "production",
                    outputGoodId: demand.flow.entity.id,
                    entityId: tile,
                    name: `${recipe.process.name} · ${tile}`,
                    parentId: demand.jobId ?? null,
                    stockReservationId: demand.stockReservationId,
                    dependencies: [],
                    dependencyMode: "all",
                    requestedOutput: quantity,
                    status: "ready",
                    blockedReason: null,
                }),
                priority: demand.priority,
            };
            this.jobPositions.set(job.id, this.jobs.length);
            this.jobs.push(job);
        }
        const priority = Math.max(
            effectivePriority(job),
            demand.priority,
        ) as WorkJob["priority"];
        this.jobs[this.jobPositions.get(job.id)!] = {
            ...job,
            demandPriority: priority,
            requestedOutput:
                job.requestedOutput === null
                    ? null
                    : job.producedOutput + quantity,
        };
        this.addLimit(job.id, quantity);
        return job.id;
    }
    private delivery(
        demand: SupplyDemand,
        tile: string,
        physical: number,
        future: number,
    ): void {
        const order: HaulOrder = {
            ...createHaulOrder(
                {
                    fromTileId: tile,
                    toTileId: demand.tileId,
                    goodId: demand.flow.entity.id,
                    quantity: physical + future,
                },
                this.input.scenario,
                this.orders.length + 1,
            ),
            demandId: demand.id,
            constructionId: demand.constructionId,
            consumerJobId: demand.consumerJobId,
            stockReservationId: demand.stockReservationId,
            producerJobId: this.producer(demand, tile, future),
        };
        this.orderPositions.set(order.id, this.orders.length);
        this.orders.push(order);
        this.limits.set(`haul:${order.id}`, physical);
    }
    private part(
        demand: SupplyDemand,
        source: string,
        previous?: HaulOrder,
    ): DeliveryPlan {
        let part = this.deliveries.find(
            (entry) => entry.demand.id === demand.id && entry.source === source,
        );
        if (!part) {
            part = { demand, source, physical: 0, future: 0, previous };
            this.deliveries.push(part);
        }
        return part;
    }
    private local(demand: SupplyDemand): void {
        if (demand.productionJobId) {
            this.needs.set(demand.id, demand.flow.quantity);
            return;
        }
        if (demand.manualOrderId) {
            const order =
                this.orders[this.orderPositions.get(demand.manualOrderId)!];
            const amount = this.take(
                this.stock(order.goodId),
                order.fromTileId,
                demand.flow.quantity,
            );
            this.limits.set(demand.jobId!, amount);
            this.incoming.set(
                this.key(demand),
                (this.incoming.get(this.key(demand)) ?? 0) + amount,
            );
            this.needs.set(demand.id, 0);
            return;
        }
        // Targets reserve their local remainder against other targets, after
        // consumers have claimed stock. This never locks material away from work.
        const quantity = this.localClaim({ ...demand, claimLocalStock: true });
        const incoming = Math.min(
            demand.flow.quantity - quantity,
            this.incoming.get(this.key(demand)) ?? 0,
        );
        this.incoming.set(
            this.key(demand),
            (this.incoming.get(this.key(demand)) ?? 0) - incoming,
        );
        this.needs.set(demand.id, demand.flow.quantity - quantity - incoming);
    }
    private physical(demand: SupplyDemand): void {
        if (
            demand.manualOrderId ||
            demand.productionJobId ||
            demand.flow.entity.kind !== "good"
        )
            return;
        let need = this.needs.get(demand.id)!;
        for (const order of this.orders.filter(
            (entry) =>
                entry.demandId === demand.id &&
                !entry.cancelled &&
                remainingHaulQuantity(entry) > WORK_TOLERANCE,
        )) {
            if (
                findHaulingDistance(
                    this.input.scenario,
                    order.fromTileId,
                    order.toTileId,
                ) === null
            )
                continue;
            const part = this.part(demand, order.fromTileId, order);
            const amount = this.take(
                this.stock(order.goodId),
                order.fromTileId,
                Math.min(need, remainingHaulQuantity(order)),
            );
            part.physical += amount;
            need -= amount;
        }
        for (const source of need > WORK_TOLERANCE
            ? this.sources(this.stock(demand.flow.entity.id), demand.tileId)
            : []) {
            if (need <= WORK_TOLERANCE) break;
            const amount = this.take(
                this.stock(demand.flow.entity.id),
                source.tileId,
                need,
            );
            this.part(demand, source.tileId).physical += amount;
            need -= amount;
        }
        this.needs.set(demand.id, need);
    }
    private future(demand: SupplyDemand): void {
        if (demand.manualOrderId || demand.flow.entity.kind !== "good") return;
        let need = this.needs.get(demand.id)!;
        if (need <= WORK_TOLERANCE) return;
        if (demand.productionJobId) {
            this.addLimit(
                demand.productionJobId,
                this.take(
                    this.production(demand.flow.entity.id),
                    demand.tileId,
                    need,
                ),
            );
            return;
        }
        for (const part of this.deliveries.filter(
            (entry) =>
                entry.demand.id === demand.id && entry.previous?.producerJobId,
        )) {
            const amount = this.take(
                this.production(demand.flow.entity.id),
                part.source,
                Math.min(
                    need,
                    Math.max(
                        0,
                        remainingHaulQuantity(part.previous!) - part.physical,
                    ),
                ),
            );
            part.future += amount;
            need -= amount;
        }
        const localAmount =
            need > WORK_TOLERANCE
                ? this.take(
                      this.production(demand.flow.entity.id),
                      demand.tileId,
                      need,
                  )
                : 0;
        if (localAmount > WORK_TOLERANCE) {
            const previous = this.jobs.find(
                (job) =>
                    job.kind === "production" &&
                    job.entityId === demand.tileId &&
                    job.outputGoodId === demand.flow.entity.id &&
                    isActiveJob(job) &&
                    (demand.jobId
                        ? job.parentId === demand.jobId
                        : job.stockReservationId ===
                          demand.stockReservationId) &&
                    Math.abs(
                        job.requestedOutput! - job.producedOutput - localAmount,
                    ) <= WORK_TOLERANCE,
            );
            this.producer(demand, demand.tileId, localAmount, previous?.id);
            need -= localAmount;
        }
        for (const source of need > WORK_TOLERANCE
            ? this.sources(
                  this.production(demand.flow.entity.id),
                  demand.tileId,
              )
            : []) {
            if (need <= WORK_TOLERANCE) break;
            const amount = this.take(
                this.production(demand.flow.entity.id),
                source.tileId,
                need,
            );
            this.part(demand, source.tileId).future += amount;
            need -= amount;
        }
    }
    private packed(demand: SupplyDemand): void {
        if (
            demand.flow.entity.kind !== "good" ||
            demand.manualOrderId ||
            demand.productionJobId
        )
            return;
        let need = this.needs.get(demand.id) ?? 0;
        if (need <= WORK_TOLERANCE) return;
        for (const tileId of this.accessIndex.contained
            .get(demand.flow.entity.id)
            ?.keys() ?? []) {
            const cell = this.input.inventories[tileId];
            if (
                tileId !== demand.tileId &&
                findHaulingDistance(
                    this.input.scenario,
                    tileId,
                    demand.tileId,
                ) === null
            )
                continue;
            for (const lot of cell.lots ?? []) {
                if (need <= WORK_TOLERANCE) break;
                if (
                    lot.goodId !== demand.flow.entity.id ||
                    lot.containerId === null
                )
                    continue;
                const container = cell.containers?.find(
                    (entry) => entry.id === lot.containerId,
                );
                if (!container) continue;
                const free =
                    lot.quantity -
                    reservedLotQuantity(lot) -
                    (this.packedClaims.get(lot.id) ?? 0);
                const amount = Math.max(0, Math.min(need, free));
                const step = physicalEntity(lot.goodId).quantityStep;
                const quantity = step
                    ? Math.floor(amount / step + WORK_TOLERANCE) * step
                    : amount;
                if (quantity <= WORK_TOLERANCE) continue;
                let extraction = container;
                while (extraction.parentId !== null) {
                    const parent = cell.containers!.find(
                        (entry) => entry.id === extraction.parentId,
                    )!;
                    if (parent.parentId === null) break;
                    extraction = parent;
                }
                const request: InventoryOperationRequest =
                    extraction.parentId !== null
                        ? {
                              action: "nest",
                              tileId,
                              containerId: extraction.id,
                              parentId: null,
                          }
                        : {
                              action: "unpack",
                              tileId,
                              lotId: lot.id,
                              containerId: lot.containerId,
                              quantity,
                          };
                let job = this.jobs.find(
                    (entry) =>
                        isActiveJob(entry) &&
                        ((entry.inventoryOperation?.request.action ===
                            "unpack" &&
                            request.action === "unpack" &&
                            entry.inventoryOperation.request.lotId ===
                                lot.id) ||
                            (entry.inventoryOperation?.request.action ===
                                "nest" &&
                                request.action === "nest" &&
                                entry.inventoryOperation.request.containerId ===
                                    request.containerId &&
                                entry.inventoryOperation.request.parentId ===
                                    null)),
                );
                if (!job) {
                    const ordered = orderInventoryOperation(
                        {
                            ...this.input.work,
                            jobs: this.jobs,
                            nextId: this.nextId,
                        },
                        this.input.inventories,
                        this.input.scenario,
                        request,
                    );
                    this.nextId = ordered.nextId;
                    job = {
                        ...ordered.jobs[ordered.jobs.length - 1],
                        parentId: demand.jobId ?? null,
                        stockReservationId: demand.stockReservationId,
                        priority: demand.priority,
                    };
                    this.jobPositions.set(job.id, this.jobs.length);
                    this.jobs.push(job);
                }
                this.unpackJobs.add(job.id);
                this.packedClaims.set(
                    lot.id,
                    (this.packedClaims.get(lot.id) ?? 0) + quantity,
                );
                need -= quantity;
            }
        }
        this.needs.set(demand.id, need);
    }
    allocate(demands: readonly SupplyDemand[]): void {
        const consumers = demands.filter(
            (demand) => demand.claimLocalStock !== false,
        );
        const targets = demands.filter(
            (demand) => demand.claimLocalStock === false,
        );
        // Physical stocks are usable by consumers. Targets describe stock left
        // after those claims. Future production competes strictly by priority.
        this.allocateConsumers(consumers);
        for (const demand of targets) this.local(demand);
        for (const demand of targets) this.physical(demand);
        for (const demand of demands) this.packed(demand);
        for (const demand of demands) this.future(demand);
        const retained = new Set<string>();
        for (const part of this.deliveries) {
            const amount = part.physical + part.future;
            if (part.previous && amount > WORK_TOLERANCE) {
                const producerJobId = this.producer(
                    part.demand,
                    part.source,
                    part.future,
                    part.previous.producerJobId,
                );
                this.orders[this.orderPositions.get(part.previous.id)!] = {
                    ...retargetHaulOrder(part.previous, amount),
                    producerJobId,
                };
                this.limits.set(`haul:${part.previous.id}`, part.physical);
                retained.add(part.previous.id);
            } else {
                if (part.previous) this.cancel(part.previous);
                if (amount > WORK_TOLERANCE) {
                    this.delivery(
                        part.demand,
                        part.source,
                        part.physical,
                        part.future,
                    );
                    retained.add(this.orders[this.orders.length - 1].id);
                }
            }
        }
        for (const order of this.orders)
            if (
                order.demandId &&
                !order.cancelled &&
                remainingHaulQuantity(order) > WORK_TOLERANCE &&
                !retained.has(order.id)
            )
                this.cancel(order);
    }
    finish(): WorkSupplyResult {
        this.jobs = this.jobs.map((job) =>
            job.kind === "inventory" &&
            (job.inventoryOperation?.request.action === "unpack" ||
                job.inventoryOperation?.request.action === "nest") &&
            (job.parentId !== null || job.stockReservationId) &&
            isActiveJob(job) &&
            !this.unpackJobs.has(job.id)
                ? {
                      ...job,
                      status: "cancelled",
                      blockedReason:
                          "Потребность извлечения завершена или отменена",
                  }
                : job,
        );
        this.jobs = this.jobs.map((job) =>
            job.kind === "production" &&
            (job.parentId !== null || job.stockReservationId) &&
            isActiveJob(job) &&
            !this.limits.has(job.id)
                ? {
                      ...job,
                      status: "cancelled",
                      blockedReason:
                          "Потребность производства завершена или отменена",
                  }
                : job,
        );
        return {
            hauling: { orders: this.orders },
            work: { ...this.input.work, jobs: this.jobs, nextId: this.nextId },
            resourceLimits: this.limits,
            inputLimits: this.inputLimits,
        };
    }
}
export function planWorkSupply(input: WorkSupplyInput): WorkSupplyResult {
    const allocation = new SupplyAllocation(input);
    const demands = supplyDemands(input);
    allocation.allocate(demands);
    return allocation.finish();
}
