import type {
    ConsumerAgeBand,
    ConfigConsumerNeedProfile,
} from "../entities/consumers";
import type { Good, GoodProfile } from "../entities/goods";
import type { RationTarget } from "../ration-nutrition";

export interface PopulationGroup {
    id: string;
    count: number;
    ageBand: ConsumerAgeBand;
    consumer: ConfigConsumerNeedProfile;
}

export interface PopulationSummary {
    residents: number;
    workforce: number;
    consumptionEquivalent: number;
    dailyNeed: RationTarget;
}

export interface RationAllocation {
    goodId: string;
    dailyQuantity: number;
}

export interface FoodDefinition {
    good: Good;
    profile: GoodProfile;
}

export type Stock = Readonly<Record<string, number>>;

export interface ConsumptionLine {
    goodId: string;
    requested: number;
    consumed: number;
    missing: number;
}

export interface DailyConsumption {
    day: number;
    required: RationTarget;
    supplied: RationTarget;
    deficit: RationTarget;
}

export interface ConsumptionResult {
    stock: Stock;
    lines: ConsumptionLine[];
    days: DailyConsumption[];
    required: RationTarget;
    supplied: RationTarget;
    deficit: RationTarget;
}

export interface ConsumeRationsInput {
    population: PopulationSummary;
    stock: Stock;
    ration: readonly RationAllocation[];
    foods: readonly FoodDefinition[];
    days: number;
}
