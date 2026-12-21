import type { ResourceLocations } from "./resource-index";

// The same interface also accepts a plain Map for incoming delivery promises.
export interface QuantityPool {
    readonly quantityStep?: number;
    get(tileId: string): number | undefined;
    set(tileId: string, quantity: number): unknown;
    entries(): Iterable<[string, number]>;
}
interface AvailabilityOptions {
    quantityStep?: number;
    multiplier?: number;
    eligible?: (tileId: string) => boolean;
}
const EMPTY_LOCATIONS: ResourceLocations = new Map();

// Sparse claims over an immutable index: no copy or scan of cell inventories.
// Each priority-ordered consumer claims physical stock or future raw output;
// later consumers and warehouse goals see only the unpromised remainder.
export class ResourceAvailability implements QuantityPool {
    readonly quantityStep?: number;
    private readonly remaining = new Map<string, number>();
    private readonly multiplier: number;
    private readonly eligible: (tileId: string) => boolean;
    constructor(
        private readonly locations: ResourceLocations = EMPTY_LOCATIONS,
        options: AvailabilityOptions = {},
    ) {
        this.multiplier = options.multiplier ?? 1;
        this.quantityStep = options.quantityStep;
        this.eligible = options.eligible ?? (() => true);
    }
    get(tileId: string): number {
        if (!this.eligible(tileId)) return 0;
        const quantity =
            this.remaining.get(tileId) ??
            (this.locations.get(tileId) ?? 0) * this.multiplier;
        return this.quantityStep
            ? Math.floor(quantity / this.quantityStep + 1e-8) *
                  this.quantityStep
            : quantity;
    }
    set(tileId: string, quantity: number): void {
        this.remaining.set(tileId, quantity);
    }
    *entries(): IterableIterator<[string, number]> {
        for (const tileId of this.locations.keys()) {
            const available = this.get(tileId);
            if (available > 0) yield [tileId, available];
        }
    }
}

export interface ProductionInputPool {
    pool: QuantityPool;
    quantityPerOutput: (tileId: string) => number;
}
export class ProductionAvailability implements QuantityPool {
    constructor(
        private readonly inputs: readonly ProductionInputPool[],
        private readonly workLocations: ReadonlyMap<string, string> | null,
        readonly quantityStep?: number,
    ) {}
    private source(tileId: string): string {
        return this.workLocations?.get(tileId) ?? tileId;
    }
    get(tileId: string): number {
        if (this.workLocations && !this.workLocations.has(tileId)) return 0;
        const quantity = Math.min(
            ...this.inputs.map(
                (input) =>
                    (input.pool.get(this.source(tileId)) ?? 0) /
                    input.quantityPerOutput(tileId),
            ),
        );
        return this.quantityStep
            ? Math.floor(quantity / this.quantityStep + 1e-8) *
                  this.quantityStep
            : quantity;
    }
    set(tileId: string, quantity: number): void {
        const claimed = this.get(tileId) - quantity;
        if (claimed < -1e-8)
            throw new Error(
                "Cannot increase production availability with a claim.",
            );
        for (const input of this.inputs)
            input.pool.set(
                this.source(tileId),
                Math.max(
                    0,
                    (input.pool.get(this.source(tileId)) ?? 0) -
                        claimed * input.quantityPerOutput(tileId),
                ),
            );
    }
    *entries(): IterableIterator<[string, number]> {
        const candidates = this.workLocations
            ? this.workLocations.keys()
            : [...this.inputs[0].pool.entries()].map(([tile]) => tile);
        for (const tileId of candidates) {
            const quantity = this.get(tileId);
            if (quantity > 0) yield [tileId, quantity];
        }
    }
}
