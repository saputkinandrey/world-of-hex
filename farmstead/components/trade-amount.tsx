import {
    type TradeUnit,
    baseTradeUnit,
    displayTradeUnit,
    tradeQuantity,
    tradeUnitName,
} from "../src/trade-units";
import { resourceMassKg } from "../src/cell-inventory";

const quantityFormat = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 6,
});
export function tradeQuantityLabel(unit: TradeUnit, quantity: number): string {
    const displayed = Number(quantity.toFixed(6));
    return `${quantityFormat.format(displayed)} ${tradeUnitName(unit, displayed)}`;
}
function primaryLabel(goodId: string, massKg: number): string {
    const unit = displayTradeUnit(goodId, massKg);
    return tradeQuantityLabel(unit, tradeQuantity(massKg, unit));
}
export function tradeMassLabel(goodId: string, massKg: number): string {
    return primaryLabel(goodId, massKg);
}
export function tradeStockLabel(goodId: string, quantity: number): string {
    return tradeMassLabel(goodId, quantity * resourceMassKg(goodId));
}
export function baseTradeLabel(goodId: string, massKg: number): string {
    const unit = baseTradeUnit(goodId);
    const quantity = Number(tradeQuantity(massKg, unit).toFixed(6));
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
