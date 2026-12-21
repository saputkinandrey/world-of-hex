import {
    GRAIN_QUANTUM_KG,
    TALENT_KG,
    MEDIMNOS_LITRES,
} from "../src/trade-standards";
import { MeasuredList } from "./measured-list";
import { useState } from "react";
import {
    WORK_TOLERANCE,
    type RationAllocation,
} from "@wohex/domain-data/economy";
import type { ResidentDailyConsumption } from "../src/weekly-consumption";
import { MAX_DAILY_GRAIN_CHOINIKES } from "../src/grain-ration";
import { residentDiet, type ResidentDiet } from "../src/resident-diets";
import { baseTradeUnit, tradeQuantity, tradeMass } from "../src/trade-units";
import { resourceMassKg, resourceName } from "../src/cell-inventory";
import { baseTradeLabel } from "./trade-amount";
import { formatMass } from "./format";
import { ResourceLabel } from "./resource-label";
import { Paper, KitButton, type GameViewProps } from "./ui-kit";
interface ResidentRationEditorProps
    extends Pick<GameViewProps, "scenario" | "state" | "onCommand"> {
    residentId: string;
    day: ResidentDailyConsumption;
}
export function ResidentRationEditor(props: ResidentRationEditorProps) {
    const diet = residentDiet(props.state.diets, props.residentId);
    return (
        <>
            <Paper>
                <label className="row-between">
                    Зерновой рацион
                    <select
                        aria-label="Режим зернового рациона"
                        value={diet.grainMode}
                        onChange={(event) =>
                            props.onCommand({
                                type: "set-grain-mode",
                                residentId: diet.residentId,
                                mode: event.target
                                    .value as ResidentDiet["grainMode"],
                            })
                        }
                    >
                        <option value="automatic">
                            По личным потребностям
                        </option>
                        <option value="manual">Ручная выдача</option>
                    </select>
                </label>
            </Paper>
            <MeasuredList
                items={diet.ration}
                empty="В рационе нет продуктов."
                renderItem={(allocation) => (
                    <RationRow
                        scenario={props.scenario}
                        day={props.day}
                        onCommand={props.onCommand}
                        key={
                            allocation.goodId === props.scenario.crop.goodId
                                ? `${diet.residentId}:${allocation.goodId}:${diet.grainMode}`
                                : `${diet.residentId}:${allocation.goodId}`
                        }
                        allocation={allocation}
                        diet={diet}
                    />
                )}
            />
        </>
    );
}
interface RationRowProps extends Pick<GameViewProps, "scenario" | "onCommand"> {
    day: ResidentDailyConsumption;
    diet: ResidentDiet;
    allocation: RationAllocation;
}
function RationRow({
    scenario,
    day,
    onCommand,
    allocation,
    diet,
}: RationRowProps) {
    const [draft, setDraft] = useState<string | null>(null);
    const unit = baseTradeUnit(allocation.goodId);
    const grainStep = GRAIN_QUANTUM_KG / unit.kilograms;
    const grainLimit =
        (MAX_DAILY_GRAIN_CHOINIKES * TALENT_KG) /
        MEDIMNOS_LITRES /
        unit.kilograms;
    const massPerStoredUnit = resourceMassKg(allocation.goodId);
    const displayed =
        draft ??
        String(
            Number(
                tradeQuantity(
                    allocation.dailyQuantity * massPerStoredUnit,
                    unit,
                ).toPrecision(6),
            ),
        );
    const automatic =
        allocation.goodId === scenario.crop.goodId &&
        diet.grainMode === "automatic";
    const daily =
        day.lines.find((line) => line.goodId === allocation.goodId)
            ?.requested ?? 0;
    const quantity =
        draft === null
            ? allocation.dailyQuantity
            : tradeMass(Number(draft), unit) / massPerStoredUnit;
    return (
        <Paper>
            <div className="row-between">
                <strong>
                    <ResourceLabel id={allocation.goodId}>
                        {resourceName(allocation.goodId)}
                    </ResourceLabel>
                </strong>
                {automatic ? (
                    <b>
                        {baseTradeLabel(
                            allocation.goodId,
                            daily * massPerStoredUnit,
                        )}
                        /день
                    </b>
                ) : (
                    <>
                        <input
                            aria-label={`Суточная выдача: ${resourceName(allocation.goodId)}`}
                            type="number"
                            min="0"
                            step={
                                allocation.goodId === scenario.crop.goodId
                                    ? grainStep
                                    : allocation.goodId === "resource-water"
                                      ? 1
                                      : 0.5
                            }
                            max={
                                allocation.goodId === scenario.crop.goodId
                                    ? grainLimit
                                    : undefined
                            }
                            value={displayed}
                            onChange={(event) => setDraft(event.target.value)}
                        />
                        <KitButton
                            aria-label={`Сохранить рацион: ${resourceName(allocation.goodId)}`}
                            disabled={
                                !Number.isFinite(quantity) ||
                                quantity < 0 ||
                                (allocation.goodId === scenario.crop.goodId &&
                                    (Number(displayed) > grainLimit ||
                                        Math.abs(
                                            Number(displayed) / grainStep -
                                                Math.round(
                                                    Number(displayed) /
                                                        grainStep,
                                                ),
                                        ) > WORK_TOLERANCE)) ||
                                quantity === allocation.dailyQuantity
                            }
                            onClick={() =>
                                onCommand({
                                    type: "set-ration",
                                    residentId: diet.residentId,
                                    goodId: allocation.goodId,
                                    dailyQuantity: quantity,
                                })
                            }
                        >
                            Сохранить
                        </KitButton>
                    </>
                )}
            </div>
            <p>
                {automatic
                    ? "Рассчитано из личных потребностей"
                    : `${unit.symbol} в день для этого жителя · ${formatMass(quantity * massPerStoredUnit)} кг`}
            </p>
        </Paper>
    );
}
