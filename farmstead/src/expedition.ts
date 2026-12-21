import { KILOGRAMS_PER_POUND } from "@wohex/domain-data/economy";
import vehicles from "../../project-sources/vehicles.json";
import type { Household } from "./scenario-types";
const source = vehicles.vehicles.find((v) => v.name === "Wagon")!;
export const WAGON_PAYLOAD_KG =
    Number(source.load) * 2000 * KILOGRAMS_PER_POUND;
// Workbook: Vehicles!N9; GOODS!E80 times ADJUSTED PRICES!G3, per pound.
// Prototype assumptions: ox $300, two healthy oxen per fully loaded wagon.
export const expeditionCatalog = [
    { id: "wagon", name: "Повозка", unit: "шт.", price: 680 },
    { id: "ox", name: "Бык", unit: "шт.", price: 300 },
    {
        id: "grain",
        name: "Пшеница",
        unit: "кг",
        price: (2 * 1.2) / KILOGRAMS_PER_POUND,
    },
] as const;
export interface WagonInstance {
    id: string;
    oxIds: readonly string[];
}
export interface OxInstance {
    id: string;
    condition: "healthy";
}
export interface ExpeditionOrder {
    grainKg: number;
    wagons: readonly WagonInstance[];
    oxen: readonly OxInstance[];
}
export interface ExpeditionManifest {
    worldRoute?: import("./world-routing").WorldRoute;
    founderIds: readonly string[];
    capital: number;
    spent: number;
    money: number;
    order: ExpeditionOrder;
}
export interface OrderLine {
    id: string;
    name: string;
    unit: string;
    price: number;
    quantity: number;
    cost: number;
}
export interface ExpeditionQuote {
    capital: number;
    total: number;
    remaining: number;
    capacityKg: number;
    lines: OrderLine[];
    errors: string[];
}
export function familyContribution(family: Household): number {
    if (!family.portrait)
        throw new Error(`Missing contribution for ${family.id}`);
    return family.portrait.contribution;
}
export function quoteExpedition(
    founders: readonly Household[],
    passengers: readonly string[],
    requiredKg: number,
    order: ExpeditionOrder,
): ExpeditionQuote {
    const capital = founders.reduce((sum, f) => sum + familyContribution(f), 0);
    const quantities: Record<string, number> = {
        wagon: order.wagons.length,
        ox: order.oxen.length,
        grain: order.grainKg,
    };
    const lines = expeditionCatalog.map((item) => ({
        ...item,
        quantity: quantities[item.id],
        cost: Math.round(item.price * quantities[item.id] * 100) / 100,
    }));
    const total = Math.round(lines.reduce((s, l) => s + l.cost, 0) * 100) / 100;
    const remaining = Math.round((capital - total) * 100) / 100;
    const capacityKg = order.wagons.length * WAGON_PAYLOAD_KG;
    const errors: string[] = [];
    if (
        !passengers.length ||
        passengers.some((id) => !founders.some((f) => f.id === id)) ||
        new Set(passengers).size !== passengers.length
    )
        errors.push("Выберите семьи для первого каравана.");
    if (new Set(founders.map((f) => f.id)).size !== founders.length)
        errors.push("Повторный вклад учредителя.");
    if (!Number.isFinite(order.grainKg) || order.grainKg < 0)
        errors.push("Некорректное количество зерна.");
    if (remaining < 0) errors.push("Недостаточно денег. Уменьшите заказ.");
    if (order.grainKg < requiredKg)
        errors.push("Не хватает обязательного резерва еды и семян.");
    if (!order.wagons.length) errors.push("Купите повозку.");
    if (order.grainKg > capacityKg)
        errors.push("Перевес: недостаточная грузоподъёмность.");
    const assigned = order.wagons.flatMap((w) => w.oxIds);
    if (
        new Set(order.wagons.map((w) => w.id)).size !== order.wagons.length ||
        new Set(order.oxen.map((o) => o.id)).size !== order.oxen.length
    )
        errors.push("Повторные экземпляры обоза.");
    if (new Set(assigned).size !== assigned.length)
        errors.push("Бык не может входить в две упряжи.");
    if (
        order.wagons.some(
            (w) =>
                w.oxIds.length !== 2 ||
                w.oxIds.some(
                    (id) =>
                        !order.oxen.some(
                            (o) => o.id === id && o.condition === "healthy",
                        ),
                ),
        )
    )
        errors.push("Не хватает тяги: назначьте двух быков каждой повозке.");
    return { capital, total, remaining, capacityKg, lines, errors };
}
