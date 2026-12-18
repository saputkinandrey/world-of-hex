import {
    calculateGrainReserveRequirement,
    storedFoodMassKg,
} from "@wohex/domain-data/economy";
import type { SettlementSite, FarmsteadScenario } from "../src/scenario-types";
import { format } from "./format";
import type { FarmsteadState, WeekReport } from "../src/simulation";
import { getFoodStore } from "../src/agriculture";
import { weeklyGrainRequirementKg } from "../src/grain-ration";
import { foodInventoryForecast } from "../src/inventory-forecast";
import { resourceMassKg, cellInventory } from "../src/cell-inventory";
import { cellFoodStore } from "../src/local-food-storage";

interface GranaryCardProps {
    scenario: FarmsteadScenario;
    state: FarmsteadState;
    forecast: WeekReport;
}

export function GranaryCard({ scenario, state, forecast }: GranaryCardProps) {
    const store = getFoodStore(scenario, state.stock, state.sites);
    const lines = foodInventoryForecast({ scenario, state, forecast });
    const solids = lines.filter((line) => line.unit === "кг");
    const foodStoredKg = solids.reduce((sum, line) => sum + line.stored, 0);
    const foodExpenseKg = solids.reduce((sum, line) => sum + line.expense, 0);
    return (
        <div className="granary-card">
            <div className="food-inventory-heading">
                <h3>Все продукты</h3>
                <span>
                    Во всех клетках {format(foodStoredKg / 1000)} т ·
                    вместимость обоза и амбаров{" "}
                    {format(store.capacityKg / 1000)} т · расход за ход{" "}
                    {format(foodExpenseKg)} кг, вода отдельно
                </span>
            </div>
            <div className="food-inventory-grid">
                {lines.map((line) => {
                    const { reservationTarget, reserved, free } = line;
                    const available = line.stored + line.incoming;
                    const width = (amount: number) =>
                        available > 0 ? (amount / available) * 100 : 0;
                    return (
                        <article
                            className="food-inventory-item"
                            key={line.goodId}
                        >
                            <div className="food-inventory-title">
                                <h3>{line.name}</h3>
                                <strong>
                                    {format(line.stored)} {line.unit}
                                </strong>
                            </div>
                            <div
                                className="granary-track food-inventory-track"
                                role="img"
                                aria-label={`${line.name}: текущий запас ${format(line.stored)} ${line.unit}, расход ${format(line.expense)} ${line.unit}, резервации ${format(reserved)} ${line.unit}`}
                            >
                                <div
                                    className="granary-segment granary-reserved"
                                    style={{ width: `${width(reserved)}%` }}
                                />
                                <div
                                    className="granary-segment granary-free"
                                    style={{ width: `${width(free)}%` }}
                                />
                                <div
                                    className="granary-segment granary-expense"
                                    style={{ width: `${width(line.expense)}%` }}
                                />
                            </div>
                            <dl>
                                <div>
                                    <dt>Питание</dt>
                                    <dd>
                                        −{format(line.food)} {line.unit}
                                    </dd>
                                </div>
                                <div>
                                    <dt>Посев</dt>
                                    <dd>
                                        −{format(line.seeds)} {line.unit}
                                    </dd>
                                </div>
                                <div>
                                    <dt>Порча</dt>
                                    <dd>
                                        −{format(line.spoilage)} {line.unit}
                                    </dd>
                                </div>
                                <div className="food-inventory-expense">
                                    <dt>Всего расход</dt>
                                    <dd>
                                        −{format(line.expense)} {line.unit}
                                    </dd>
                                </div>
                                <div>
                                    <dt>Поступит за ход</dt>
                                    <dd>
                                        +{format(line.incoming)} {line.unit}
                                    </dd>
                                </div>
                                <div className="food-inventory-remaining">
                                    <dt>Останется после хода</dt>
                                    <dd>
                                        {format(line.remaining)} {line.unit}
                                    </dd>
                                </div>
                            </dl>
                            {reservationTarget - reserved > 0.005 && (
                                <p className="danger-text">
                                    Для резерваций после расходов не хватает{" "}
                                    {format(reservationTarget - reserved)}{" "}
                                    {line.unit}.
                                </p>
                            )}
                            {line.missingFood > 0.005 && (
                                <p className="danger-text">
                                    На питание не хватает{" "}
                                    {format(line.missingFood)} {line.unit}.
                                </p>
                            )}
                        </article>
                    );
                })}
            </div>
            <p className="granary-note">
                Шкалы продуктов — запасы с учётом поступлений за ход. Красный —
                все расходы, чёрный — покрытые резервации после хода, зелёный —
                свободный остаток.
            </p>
            <p className="granary-note">
                Потери урожая в поле за следующий ход:{" "}
                {format(forecast.fieldLossKg)} кг. Они не списываются со
                складских запасов.
            </p>
            <p className="granary-note">
                Порча в хранилищах: {format(store.monthlyLossRate * 100)}% в
                месяц. Все твёрдые продукты в обозе и амбарах портятся по этой
                ставке. Вода хранится отдельно. Резервации — целевой запас;
                автоматической блокировки расхода пока нет. На земле пока
                применяется та же временная ставка порчи. Питание берётся только
                из клетки лагеря; удалённые запасы требуют доставки.
            </p>
        </div>
    );
}

interface GranaryDetailsProps {
    site: SettlementSite;
    scenario: FarmsteadScenario;
    state: FarmsteadState;
}
export function GranaryDetails({ site, scenario, state }: GranaryDetailsProps) {
    const localFood = cellInventory(state.inventories, site.tileId).food;
    const localStore = cellFoodStore(
        scenario,
        state.sites,
        site.tileId,
        localFood,
    );
    const rules = site.capabilities.foodStorage!;
    const capacity = rules.capacityKg / 1000;
    const weeklyNeedKg = weeklyGrainRequirementKg(
        scenario.population,
        scenario.crop.goodId,
        scenario.residents,
    );
    const reserve = site.reserveYears
        ? calculateGrainReserveRequirement({
              weeklyConsumptionKg: weeklyNeedKg,
              years: site.reserveYears,
          })
        : undefined;
    return (
        <>
            <span>
                Площадь: {format(site.areaSquareMeters)} м² · Вместимость:{" "}
                {format(capacity)} т продовольствия
            </span>
            <span>
                Порча продовольствия: {format(rules.monthlyLossRate * 100)}% за
                игровой месяц хранения.
            </span>
            {reserve && site.reserveYears && (
                <>
                    <span>
                        Зерновая база по нормам населения:{" "}
                        {format(weeklyNeedKg)} кг/нед. × {reserve.weeksPerYear}{" "}
                        недель = {format(reserve.annualConsumptionTonnes)}{" "}
                        т/год.
                    </span>
                    <span>
                        На {format(site.reserveYears)} года:{" "}
                        {format(reserve.reserveTonnes)} т для жителей без скота
                        и потерь. Запас вместимости:{" "}
                        {format(capacity - reserve.reserveTonnes)} т.
                    </span>
                </>
            )}
            <span>
                В общем запасе клетки:{" "}
                {format(storedFoodMassKg(localFood, localStore) / 1000)} т.
                Общая вместимость амбаров и обоза в клетке:{" "}
                {format(localStore.capacityKg / 1000)} т. Потери списываются за
                фактическое время хранения.
            </span>
        </>
    );
}
