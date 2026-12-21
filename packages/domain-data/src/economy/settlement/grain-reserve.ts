import { WEEKS_PER_MONTH, MONTHS_PER_YEAR } from "../../rps/world/calendar";

export interface GrainReservePlan {
    weeklyConsumptionKg: number;
    years: number;
}

export interface GrainReserveRequirement {
    weeksPerYear: number;
    annualConsumptionTonnes: number;
    reserveTonnes: number;
}

const KILOGRAMS_PER_TONNE = 1000;

export function calculateGrainReserveRequirement(
    plan: GrainReservePlan,
): GrainReserveRequirement {
    if (
        !Number.isFinite(plan.weeklyConsumptionKg) ||
        plan.weeklyConsumptionKg < 0 ||
        !Number.isFinite(plan.years) ||
        plan.years < 0
    ) {
        throw new Error(
            "Grain reserve consumption and years must be finite and non-negative.",
        );
    }
    const weeksPerYear = WEEKS_PER_MONTH * MONTHS_PER_YEAR;
    const annualConsumptionTonnes =
        (plan.weeklyConsumptionKg * weeksPerYear) / KILOGRAMS_PER_TONNE;
    return {
        weeksPerYear,
        annualConsumptionTonnes,
        reserveTonnes: annualConsumptionTonnes * plan.years,
    };
}
