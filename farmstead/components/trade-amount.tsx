import {
    type TradeUnit,
    baseTradeUnit,
    displayTradeUnit,
    tradeQuantity,
    tradeUnitName,
    tradeUnit,
    tradeFamily,
} from "../src/trade-units";
import { resourceMassKg } from "../src/cell-inventory";
import { formatMass } from "./format";

const quantityFormat = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 3,
});
export function tradeQuantityLabel(unit: TradeUnit, quantity: number): string {
    const displayed = Number(quantity.toFixed(3));
    return `${quantityFormat.format(displayed)} ${tradeUnitName(unit, displayed)}`;
}
function primaryLabel(goodId: string, massKg: number): string {
    const family = tradeFamily(goodId);
    const major = tradeUnit(
        family === "dry"
            ? "medimnos"
            : family === "liquid"
              ? "metretes"
              : "talent",
    );
    const minor = tradeUnit(
        family === "dry" ? "choinix" : family === "liquid" ? "chous" : "mina",
    );
    if (massKg >= major.kilograms) {
        let large = Math.floor(massKg / major.kilograms + 1e-8);
        let small = Number(
            ((massKg - large * major.kilograms) / minor.kilograms).toFixed(3),
        );
        if (small >= major.kilograms / minor.kilograms) {
            large++;
            small = 0;
        }
        return `${large} ${tradeUnitName(major, large)}${small > 0 ? ` ${quantityFormat.format(small)} ${tradeUnitName(minor, small)}` : ""}`;
    }
    const unit = displayTradeUnit(goodId, massKg);
    const quantity = Number(tradeQuantity(massKg, unit).toFixed(3));
    return `${quantityFormat.format(quantity)} ${tradeUnitName(unit, quantity)}`;
}
export function tradeMassLabel(goodId: string, massKg: number): string {
    return `${primaryLabel(goodId, massKg)} (${formatMass(massKg)} кг)`;
}
export function tradeStockLabel(goodId: string, quantity: number): string {
    return tradeMassLabel(goodId, quantity * resourceMassKg(goodId));
}
export function baseTradeLabel(goodId: string, massKg: number): string {
    const unit = baseTradeUnit(goodId);
    const quantity = Number(tradeQuantity(massKg, unit).toFixed(3));
    return `${quantityFormat.format(quantity)} ${tradeUnitName(unit, quantity)}`;
}
interface TradeAmountProps {
    goodId: string;
    massKg: number;
}
export function TradeAmount({ goodId, massKg }: TradeAmountProps) {
    return (
        <span className="trade-amount">
            <span>{primaryLabel(goodId, massKg)}</span>
            <small>{formatMass(massKg)} кг</small>
        </span>
    );
}

export interface TradeAmountItem {
    label: string;
    goodId: string;
    massKg: number;
}
interface TradeAmountGroupProps {
    items: readonly TradeAmountItem[];
}
export function TradeAmountGroup({ items }: TradeAmountGroupProps) {
    return (
        <div className="food-numbers">
            {items.map((item) => (
                <span key={item.label}>
                    {item.label}
                    <b>
                        <TradeAmount
                            goodId={item.goodId}
                            massKg={item.massKg}
                        />
                    </b>
                </span>
            ))}
        </div>
    );
}
