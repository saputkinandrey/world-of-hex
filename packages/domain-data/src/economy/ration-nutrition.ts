export interface RationTarget {
    protein: number;
    energy: number;
    water: number;
    weightLbs: number;
    taste: number;
}

export interface RationCalculatorItem {
    id: string;
    quantity: number;
    proteinPerUnit: number;
    energyPerUnit: number;
    waterPerUnit: number;
    weightLbsPerUnit: number;
    costPerUnit: number;
    edible: boolean;
    valuableProteins: boolean;
    isLimited: boolean;
}

export interface RationCalculatorLine {
    id: string;
    quantity: number;
    protein: number;
    energy: number;
    water: number;
    weightLbs: number;
    cost: number;
    edible: boolean;
    valuableProteins: boolean;
}

export interface RationTotals {
    protein: number;
    energy: number;
    water: number;
    weightLbs: number;
    cost: number;
    ingredientCount: number;
}

export interface RationNutritionResult {
    lines: RationCalculatorLine[];
    protein: number;
    energy: number;
    water: number;
    weightLbs: number;
    cost: number;
    taste: number;
    proteinRatio: number;
    energyRatio: number;
    waterRatio: number;
    weightRatio: number;
    tasteRatio: number;
    hasValuableProteins: boolean;
}

const emptyTotals: RationTotals = {
    protein: 0,
    energy: 0,
    water: 0,
    weightLbs: 0,
    cost: 0,
    ingredientCount: 0,
};

const ratio = (value: number, target: number): number =>
    target > 0 ? value / target : 0;

export const calculateRationNutrition = ({
    target,
    items,
}: {
    target: RationTarget;
    items: RationCalculatorItem[];
}): RationNutritionResult => {
    const lines = items.map((item) => ({
        id: item.id,
        quantity: item.quantity,
        protein: item.proteinPerUnit * item.quantity,
        energy: item.energyPerUnit * item.quantity,
        water: item.waterPerUnit * item.quantity,
        weightLbs: item.weightLbsPerUnit * item.quantity,
        cost: item.costPerUnit * item.quantity,
        edible: item.edible,
        valuableProteins: item.valuableProteins,
    }));

    const totals = lines.reduce<RationTotals>(
        (accumulator, line) => ({
            protein: accumulator.protein + line.protein,
            energy: accumulator.energy + line.energy,
            water: accumulator.water + line.water,
            weightLbs: accumulator.weightLbs + line.weightLbs,
            cost: accumulator.cost + line.cost,
            ingredientCount:
                accumulator.ingredientCount +
                (line.quantity > 0 && line.edible ? 1 : 0),
        }),
        emptyTotals,
    );

    const hasValuableProteins = lines.some(
        (line) => line.quantity > 0 && line.edible && line.valuableProteins,
    );

    return {
        lines,
        protein: totals.protein,
        energy: totals.energy,
        water: totals.water,
        weightLbs: totals.weightLbs,
        cost: totals.cost,
        taste: totals.ingredientCount,
        proteinRatio: ratio(totals.protein, target.protein),
        energyRatio: ratio(totals.energy, target.energy),
        waterRatio: ratio(totals.water, target.water),
        weightRatio: ratio(totals.weightLbs, target.weightLbs),
        tasteRatio: ratio(totals.ingredientCount, target.taste),
        hasValuableProteins,
    };
};
