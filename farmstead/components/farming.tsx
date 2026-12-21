import { JournalEventContent } from "./journal-event";
import { HECTARES_PER_ACRE } from "../src/land-units";
import { barleyFertilityProfile } from "../src/crop-biology";
import { cellInventory } from "../src/cell-inventory";
import { SOIL_RED_ID, SOIL_GREEN_ID, SOIL_BLUE_ID } from "../src/resource-ids";
import {
    summarizeFieldCampaign,
    DAYS_PER_WEEK,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario } from "../src/scenario-types";
import type {
    FarmsteadState,
    FarmsteadCommand,
    WeekReport,
} from "../src/simulation";
import {
    getFieldPlan,
    getFoodStore,
    fieldStartBlocker,
    currentYear,
    currentWeekOfYear,
    WEEKS_PER_YEAR,
} from "../src/agriculture";
import { storedFoodMassKg } from "@wohex/domain-data/economy";
import { format } from "./format";

import { phaseNames } from "../src/field-phase-labels";
import { getGoodMassKg } from "../src/catalog";

interface FarmingProps {
    scenario: FarmsteadScenario;
    state: FarmsteadState;
    forecast: WeekReport;
    onCommand: (command: FarmsteadCommand) => void;
}
export function Farming({
    scenario,
    state,
    forecast,
    onCommand,
}: FarmingProps) {
    const plan = getFieldPlan(scenario);
    const store = getFoodStore(scenario, state.stock, state.sites);
    const mass = storedFoodMassKg(state.stock, store);
    const fields = summarizeFieldCampaign(state.fields);
    const usedLabour = forecast.labourBudget.usedPersonDays;
    const availableLabour = forecast.labourBudget.availablePersonDays;
    const sowingReason = fieldStartBlocker(state, scenario, "sowing");
    const harvestReason = fieldStartBlocker(state, scenario, "harvesting");
    return (
        <section className="panel farming" id="farming">
            <div className="section-heading">
                <div>
                    <p className="eyebrow">Рабочий сельскохозяйственный цикл</p>
                    <h2>
                        {scenario.fields.length === 0
                            ? "Земледелие · полей пока нет"
                            : `Ячменные поля · ${format(plan.areaHectares / HECTARES_PER_ACRE)} акров`}
                    </h2>
                    <p className="muted">
                        {scenario.fields.length} полей. Площадь пашни
                        учитывается отдельно от площади клеток.
                    </p>
                </div>
                <span className="small-tag">
                    Год {currentYear(state.elapsedDays)} · неделя{" "}
                    {currentWeekOfYear(state.elapsedDays)} · один урожай в год
                </span>
            </div>
            <div className="farm-stats">
                <div>
                    <span>Жителям за год</span>
                    <strong>{format(plan.annualNeedKg / 1000)} т</strong>
                    <small>
                        {WEEKS_PER_YEAR} недель ×{" "}
                        {format(plan.annualNeedKg / WEEKS_PER_YEAR)} кг
                    </small>
                </div>
                <div>
                    <span>
                        Цель ×{scenario.grainPlanning.surplusMultiplier}
                    </span>
                    <strong>{format(plan.targetKg / 1000)} т</strong>
                    <small>
                        Нужно{" "}
                        {format(plan.requiredAreaHectares / HECTARES_PER_ACRE)}{" "}
                        акра
                    </small>
                </div>
                <div>
                    <span>Валовой урожай</span>
                    <strong>{format(plan.grossHarvestKg / 1000)} т</strong>
                    <small>До потерь в поле и вычета семян</small>
                </div>
                <div>
                    <span>Следующий посев</span>
                    <strong>{format(plan.seedKg / 1000)} т</strong>
                    <small>Этот запас нужно сохранить</small>
                </div>
                <div>
                    <span>После потерь и вычета семян</span>
                    <strong>{format(plan.availableHarvestKg / 1000)} т</strong>
                    <small>
                        ×{format(plan.surplusRatio)} годовой потребности
                    </small>
                </div>
            </div>
            <p className="muted">
                Ячмень расходует {barleyFertilityProfile.nutrients[0].required}%
                красного и {barleyFertilityProfile.nutrients[1].required}%
                зелёного питания за полный урожай. Урожай ограничен самым
                дефицитным показателем; пар восстанавливает почву.
            </p>
            {scenario.fields.length > 0 && (
                <details>
                    <summary>
                        Плодородие полей · красный / зелёный / синий
                    </summary>
                    <ul>
                        {scenario.fields.map((field) => {
                            const resources = cellInventory(
                                state.inventories,
                                field.tileId,
                            ).naturalResources;
                            const plot = state.fields.plots.find(
                                (plot) => plot.fieldId === field.id,
                            );
                            return (
                                <li key={field.id}>
                                    {field.tileId}:{" "}
                                    {format(resources[SOIL_RED_ID] ?? 0)}% /{" "}
                                    {format(resources[SOIL_GREEN_ID] ?? 0)}% /{" "}
                                    {format(resources[SOIL_BLUE_ID] ?? 0)}%
                                    {plot?.yieldMultiplier != null
                                        ? ` · урожай ×${format(plot.yieldMultiplier)}`
                                        : ""}
                                </li>
                            );
                        })}
                    </ul>
                </details>
            )}
            <p className="muted">
                Окно посева и роста: недели {scenario.cropSeason.firstWeek}–
                {scenario.cropSeason.lastWeek} (
                {scenario.cropSeason.lastWeek -
                    scenario.cropSeason.firstWeek +
                    1}{" "}
                недель в году). При полном труде последний посев — неделя{" "}
                {scenario.cropSeason.lastWeek -
                    scenario.crop.phases.sowingWeeks -
                    scenario.crop.phases.growingWeeks +
                    1}
                . Незрелый посев погибает после конца сезона; спелый урожай
                можно убирать и позже.
            </p>
            <p className="muted">
                Стоящий урожай: {format(fields.standingKg)} кг · Собрано:{" "}
                {format(fields.harvestedKg)} кг · Потеряно в поле:{" "}
                {format(fields.lostKg)} кг. Максимум недель после созревания:{" "}
                {fields.standingWeeks}. Первая неделя без дополнительных потерь,
                затем {format(scenario.cropSeason.weeklyStandingLossRate * 100)}
                % остатка за неделю.
            </p>
            <p className="muted">
                План при своевременной уборке за{" "}
                {scenario.crop.phases.harvestingWeeks} недели:{" "}
                {format(plan.expectedHarvestKg / 1000)} т собрано в клетках
                полей, потери в поле {format(plan.expectedFieldLossKg)} кг.
                Меньше труда или задержка снижают результат.
            </p>
            <p className="muted">
                Годовой план — зерновая база по нормам населения без прочих
                продуктов. Фактический расход снижается, пока доступны другие
                продукты рациона.
            </p>
            <div className="crop-timeline">
                <span className={fields.phase === "sowing" ? "current" : ""}>
                    Посев · {scenario.crop.phases.sowingWeeks} нед.
                </span>
                <span className={fields.phase === "growing" ? "current" : ""}>
                    Рост · {scenario.crop.phases.growingWeeks} нед.
                </span>
                <span
                    className={fields.phase === "harvesting" ? "current" : ""}
                >
                    Сбор · {scenario.crop.phases.harvestingWeeks} нед.
                </span>
            </div>
            <div className="farm-controls">
                <div>
                    <h3>{phaseNames[fields.phase]}</h3>
                    <p className="muted">
                        Посев: выполнено {format(fields.sowingPersonDays)} /{" "}
                        {format(plan.sowingPersonDays)} трудодней. Засеяно{" "}
                        {format(fields.sownAreaHectares / HECTARES_PER_ACRE)} /{" "}
                        {format(plan.areaHectares / HECTARES_PER_ACRE)} акров.
                    </p>
                    <p className="muted">
                        Сбор: выполнено {format(fields.harvestingPersonDays)} /{" "}
                        {format(plan.harvestingPersonDays)} трудодней.
                    </p>
                    <p className="muted">
                        Следующий ход: используется {format(usedLabour)} из{" "}
                        {format(availableLabour)} доступных трудодней. Останется{" "}
                        {format(availableLabour - usedLabour)}. На поля:{" "}
                        {format(forecast.usedFieldPersonDays)}, на заготовку:{" "}
                        {format(forecast.usedLoggingPersonDays)}, на
                        строительство:{" "}
                        {format(forecast.usedConstructionPersonDays)}.
                    </p>
                </div>
                <div className="farm-actions">
                    <button
                        className="button button-primary"
                        disabled={Boolean(sowingReason)}
                        onClick={() => onCommand({ type: "start-sowing" })}
                    >
                        Начать посев
                    </button>
                    <p className="muted">
                        {sowingReason ??
                            `Поставить посев в очередь. Доставка недостающих семян заказывается автоматически. Семена списываются по выполненному труду, до ${format(plan.seedKg)} кг за полный посев.`}
                    </p>
                    <button
                        className="button button-primary"
                        disabled={Boolean(harvestReason)}
                        onClick={() => onCommand({ type: "start-harvest" })}
                    >
                        Начать сбор урожая
                    </button>
                    <p className="muted">
                        {harvestReason ??
                            `Сбор требует ${format(plan.harvestingPersonDays)} человеко-дней.`}
                    </p>
                </div>
            </div>
            <p className="muted">
                Прогноз хода: семена {format(forecast.seedConsumedKg)} кг ·
                засеянная площадь и даты появятся после выполнения. Последний
                ход: {format(state.journal[0]?.usedFieldPersonDays ?? 0)}{" "}
                трудодней.
            </p>
            <div className="table-scroll field-process-table">
                <table>
                    <thead>
                        <tr>
                            <th>Поле</th>
                            <th>Фаза</th>
                            <th>Пашня</th>
                            <th>Посев, трудодни</th>
                            <th>Неделя посева</th>
                            <th>Урожай в поле, кг</th>
                        </tr>
                    </thead>
                    <tbody>
                        {state.fields.plots.map((plot, index) => (
                            <tr key={plot.fieldId}>
                                <td>Поле {index + 1}</td>
                                <td>{phaseNames[plot.phase]}</td>
                                <td>
                                    {format(
                                        plot.areaHectares / HECTARES_PER_ACRE,
                                    )}{" "}
                                    акра
                                </td>
                                <td>
                                    {format(plot.sowing.completedPersonDays)} /{" "}
                                    {format(plot.sowing.requiredPersonDays)}
                                </td>
                                <td>{plot.sownAtWeek ?? "—"}</td>
                                <td>{format(plot.standingKg)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="grain-balance">
                <strong>
                    Хранилища: {format(mass / 1000)} /{" "}
                    {format(store.capacityKg / 1000)} т
                </strong>
                <span>
                    Зерна сверх семян следующего посева:{" "}
                    {format(
                        ((state.stock[scenario.crop.goodId] ?? 0) *
                            getGoodMassKg(scenario.crop.goodId) -
                            plan.seedKg) /
                            1000,
                    )}{" "}
                    т · Порча: {format(store.monthlyLossRate * 100)}% за месяц
                    хранения.
                </span>
            </div>
            <p className="muted">
                Все {scenario.fields.length} участков обрабатываются одной
                бригадой из общего бюджета труда поселения. Посев выполняется в
                порядке полей, затем сбор. Каждое завершённое поле получает
                собственную неделю посева и растёт независимо. Меньше труда —
                дольше посев и сбор; при нуле работников работы стоят. Рост идёт
                самостоятельно в пределах сезона. Семена нужны в клетке поля.
                Собранное зерно остаётся там до доставки. Перенос в лагерь или
                амбар — отдельная работа.
            </p>
            {state.pendingEvents.map((event, index) => (
                <p className="pending-event" key={index}>
                    <JournalEventContent event={event} scenario={scenario} />
                </p>
            ))}
            <details className="source-note">
                <summary>Источники расчёта и допущения</summary>
                <p>
                    PRODUCTION TABLES, ТУ 2: урожай 705 фунтов/акр, семена 264
                    фунта/акр; посев 2,5 и сбор 6 человеко-дней/акр. В исходной
                    таблице фунт = 500 г (M4). Это локальный пересчёт аграрных
                    данных.
                </p>
                <p>
                    FAO Ecocrop: яровой ячмень 90–120 земных дней. 120/365 года
                    ≈ 30 дней Хекса: посев + рост = 6 недель. Сбор — ещё 3
                    недели по доступному труду. Календарь: 5 дней × 3 недели × 6
                    месяцев = 90 дней в году.
                </p>
                <p>
                    Окно 4–13 и потери 5% после одной льготной недели — явные
                    допущения местного климата прототипа, не универсальные
                    нормы. Потери применяются к остатку до уборки за неделю;
                    новое зерно появляется в клетке поля в конце сбора и
                    доступно для питания после доставки в лагерь.
                </p>
                <p>
                    Выдача зерна домохозяйствам учитывается как
                    продовольственное сырьё. Приготовление, удобрения и погода
                    пока не симулируются. Автоматической защиты семенного фонда
                    от потребления нет.
                </p>
            </details>
        </section>
    );
}
