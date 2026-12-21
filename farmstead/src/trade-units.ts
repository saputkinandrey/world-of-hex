import { constructionGood } from "./materials";
import { getFood } from "./catalog";
import {
    TALENT_KG,
    MINA_KG,
    MEDIMNOS_LITRES,
    METRETES_LITRES,
} from "./trade-standards";
export {
    TALENT_KG,
    MINA_KG,
    MEDIMNOS_LITRES,
    METRETES_LITRES,
} from "./trade-standards";

export type TradeFamily = "mass" | "dry" | "liquid";
export interface TradeUnit {
    id: string;
    name: string;
    symbol: string;
    family: TradeFamily;
    kilograms: number;
    litres: number | null;
}
// Accepted article v1.0.0; user amendment: a medimnos and a metretes both weigh
// one talent in this prototype. This deliberately replaces per-good densities.
const sourceTradeUnits: readonly TradeUnit[] = [
    {
        id: "drachma",
        name: "Драхма",
        symbol: "драхм",
        family: "mass",
        kilograms: MINA_KG / 100,
        litres: null,
    },
    {
        id: "mina",
        name: "Мина",
        symbol: "мин",
        family: "mass",
        kilograms: MINA_KG,
        litres: null,
    },
    {
        id: "talent",
        name: "Талант",
        symbol: "талантов",
        family: "mass",
        kilograms: TALENT_KG,
        litres: null,
    },
    {
        id: "dry-kotyle",
        name: "Котила",
        symbol: "котил",
        family: "dry",
        kilograms: TALENT_KG / MEDIMNOS_LITRES / 4,
        litres: 0.25,
    },
    {
        id: "choinix",
        name: "Хойник",
        symbol: "хойников",
        family: "dry",
        kilograms: TALENT_KG / MEDIMNOS_LITRES,
        litres: 1,
    },
    {
        id: "half-hekteus",
        name: "Полугектей",
        symbol: "полугектеев",
        family: "dry",
        kilograms: TALENT_KG / 12,
        litres: 4,
    },
    {
        id: "hekteus",
        name: "Гектей",
        symbol: "гектеев",
        family: "dry",
        kilograms: TALENT_KG / 6,
        litres: 8,
    },
    {
        id: "medimnos",
        name: "Медимн",
        symbol: "медимнов",
        family: "dry",
        kilograms: TALENT_KG,
        litres: MEDIMNOS_LITRES,
    },
    {
        id: "liquid-kotyle",
        name: "Котила",
        symbol: "котил",
        family: "liquid",
        kilograms: TALENT_KG / METRETES_LITRES / 4,
        litres: 0.25,
    },
    {
        id: "chous",
        name: "Хой",
        symbol: "хоев",
        family: "liquid",
        kilograms: TALENT_KG / 12,
        litres: 3,
    },
    {
        id: "metretes",
        name: "Метрет",
        symbol: "метретов",
        family: "liquid",
        kilograms: TALENT_KG,
        litres: METRETES_LITRES,
    },
];
// Metric units exposed by resource displays and controls. Source units above
// remain available only to existing physical calibration formulas.
export const tradeUnits: readonly TradeUnit[] = [
    {
        id: "kg",
        name: "Килограмм",
        symbol: "кг",
        family: "mass",
        kilograms: 1,
        litres: null,
    },
    {
        id: "tonne",
        name: "Тонна",
        symbol: "т",
        family: "mass",
        kilograms: 1000,
        litres: null,
    },
    {
        id: "litre",
        name: "Литр",
        symbol: "л",
        family: "liquid",
        kilograms: TALENT_KG / METRETES_LITRES,
        litres: 1,
    },
];
export function tradeUnit(id: string): TradeUnit {
    const unit = [...tradeUnits, ...sourceTradeUnits].find(
        (entry) => entry.id === id,
    );
    if (!unit) throw new Error("Unknown trade unit: " + id);
    return unit;
}
export function tradeFamily(goodId: string): TradeFamily {
    if (constructionGood(goodId)) return "mass";
    const food = getFood(goodId).good;
    if (
        food.goodType === "Жидкости" ||
        food.goodType === "Алкоголь" ||
        goodId === "research-olive-oil" ||
        goodId === "research-soy-milk" ||
        goodId === "research-aquafaba" ||
        [
            "research-goat-milk",
            "research-sheep-milk",
            "research-camel-milk",
            "research-sour-milk",
            "drink-kefir",
        ].includes(goodId)
    )
        return "liquid";
    if (
        ["Зерновые", "Бобовые"].includes(food.goodType) &&
        !goodId.startsWith("dish-") &&
        ![
            "research-bean-spread",
            "research-tofu",
            "research-mung-bean-sprouts",
            "research-edamame",
        ].includes(goodId)
    )
        return "dry";
    return "mass";
}
export function baseTradeUnit(goodId: string): TradeUnit {
    return tradeUnit(tradeFamily(goodId) === "liquid" ? "litre" : "kg");
}
export function tradeQuantity(massKg: number, unit: TradeUnit): number {
    return massKg / unit.kilograms;
}
export function tradeMass(quantity: number, unit: TradeUnit): number {
    return quantity * unit.kilograms;
}
export function liquidLitres(massKg: number): number {
    return (massKg / TALENT_KG) * METRETES_LITRES;
}
export function displayTradeUnit(goodId: string, massKg: number): TradeUnit {
    return tradeFamily(goodId) === "liquid"
        ? tradeUnit("litre")
        : tradeUnit(Math.abs(massKg) >= 1000 ? "tonne" : "kg");
}
const unitForms: Readonly<Record<string, readonly [string, string, string]>> = {
    drachma: ["драхма", "драхмы", "драхм"],
    mina: ["мина", "мины", "мин"],
    talent: ["талант", "таланта", "талантов"],
    "dry-kotyle": ["котила", "котилы", "котил"],
    "liquid-kotyle": ["котила", "котилы", "котил"],
    choinix: ["хойник", "хойника", "хойников"],
    "half-hekteus": ["полугектей", "полугектея", "полугектеев"],
    hekteus: ["гектей", "гектея", "гектеев"],
    medimnos: ["медимн", "медимна", "медимнов"],
    chous: ["хой", "хоя", "хоев"],
    metretes: ["метрет", "метрета", "метретов"],
};
export function tradeUnitName(unit: TradeUnit, quantity: number): string {
    if (["kg", "tonne", "litre"].includes(unit.id)) return unit.symbol;
    const forms = unitForms[unit.id];
    const count = Math.abs(quantity);
    if (!Number.isInteger(count)) return forms[1];
    if (count % 100 >= 11 && count % 100 <= 14) return forms[2];
    return count % 10 === 1
        ? forms[0]
        : count % 10 >= 2 && count % 10 <= 4
          ? forms[1]
          : forms[2];
}
