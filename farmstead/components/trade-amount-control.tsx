import { useState } from "react";
import { resourceQuantityStep, physicalEntity } from "../src/physical-entities";
import {
    baseTradeUnit,
    tradeFamily,
    tradeMass,
    tradeQuantity,
    tradeUnit,
    tradeUnits,
} from "../src/trade-units";
import { AmountSlider } from "./ui-kit";
import { tradeQuantityLabel } from "./trade-amount";

interface TradeAmountControlProps {
    goodId: string;
    label: string;
    valueKg: number;
    maxKg: number;
    onChangeKg: (mass: number) => void;
    onExpand?: () => void;
    allowAll?: boolean;
}
export function TradeAmountControl({
    goodId,
    label,
    valueKg,
    maxKg,
    onChangeKg,
    onExpand,
    allowAll,
}: TradeAmountControlProps) {
    const [selected, setSelected] = useState(baseTradeUnit(goodId).id);
    const unit = tradeUnit(selected);
    const units = tradeUnits.filter(
        (entry) =>
            entry.family ===
            (tradeFamily(goodId) === "liquid" ? "liquid" : "mass"),
    );
    return (
        <AmountSlider
            label={label}
            labelAddon={
                <select
                    aria-label={`Мера: ${label}`}
                    value={selected}
                    onChange={(event) => setSelected(event.target.value)}
                >
                    {units.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                            {entry.name}
                        </option>
                    ))}
                </select>
            }
            value={tradeQuantity(valueKg, unit)}
            max={tradeQuantity(maxKg, unit)}
            step={
                ((resourceQuantityStep(goodId) ?? 1) *
                    (physicalEntity(goodId).unitMassKg ?? 1)) /
                unit.kilograms
            }
            unit={unit.symbol}
            describeValue={(quantity) => tradeQuantityLabel(unit, quantity)}
            onChange={(quantity) => onChangeKg(tradeMass(quantity, unit))}
            onExpand={onExpand}
            allowAll={allowAll}
        />
    );
}
