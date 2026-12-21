import type { FarmsteadScenario } from "../src/scenario-types";
import type {
    FarmsteadCommand,
    FarmsteadState,
    WeekReport,
} from "../src/simulation";
import { timberKg, TIMBER_KG_PER_PERSON_DAY } from "../src/materials";
import { format } from "./format";
import { haulingRules } from "../src/hauling";
import { resourceName, resourceMassKg } from "../src/cell-inventory";
import { cellInventory } from "../src/cell-inventory";
import { harvestableTimberCubicMeters } from "../src/forest-resources";

interface MaterialsProps {
    scenario: FarmsteadScenario;
    state: FarmsteadState;
    forecast: WeekReport;
    onCommand: (command: FarmsteadCommand) => void;
}
export function Materials({
    scenario,
    state,
    forecast,
    onCommand,
}: MaterialsProps) {
    const site = scenario.tiles.find(
        (tile) => tile.id === state.logging.tileId,
    );
    const harvestedVolume = Object.entries(state.inventories).reduce(
        (sum, [id, cell]) =>
            sum +
            Math.max(
                0,
                harvestableTimberCubicMeters(cell.naturalResources) -
                    harvestableTimberCubicMeters(
                        cellInventory(forecast.inventories, id)
                            .naturalResources,
                    ),
            ),
        0,
    );
    return (
        <section className="panel" id="materials">
            <p className="eyebrow">Добыча и запасы</p>
            <h2>Строительная древесина</h2>
            <p>
                Всего в клетках поселения:{" "}
                <strong>{format(timberKg(state.materials))} кг</strong> · брус
                8″.
            </p>
            <div className="overview-strip">
                <div>
                    <span>Заготовка за следующий ход</span>
                    <strong>
                        +{format(forecast.producedTimberKg)}
                        <small> кг</small>
                    </strong>
                </div>
                <div>
                    <span>Расход на строительство</span>
                    <strong>
                        −{format(forecast.consumedTimberKg)}
                        <small> кг</small>
                    </strong>
                </div>
                <div>
                    <span>Останется после хода</span>
                    <strong>
                        {format(timberKg(forecast.materials))}
                        <small> кг</small>
                    </strong>
                </div>
            </div>
            <p>
                {site
                    ? `Лесозаготовка в клетке ${site.x + 1}:${site.y + 1}.`
                    : "Выберите лес для заготовки по востребованию. Без потребителей и дефицита резерваций древесина не добывается."}
            </p>
            {site && (
                <p>
                    В выбранном лесу осталось пригодного сырья:{" "}
                    <strong>
                        {format(
                            harvestableTimberCubicMeters(
                                cellInventory(state.inventories, site.id)
                                    .naturalResources,
                            ),
                        )}{" "}
                        м³
                    </strong>
                    . За следующий ход будет вырублено {format(harvestedVolume)}{" "}
                    м³ по всем участкам.
                </p>
            )}
            <button
                className="button button-secondary"
                disabled={!site}
                onClick={() =>
                    onCommand({
                        type: "set-logging-active",
                        active: !state.logging.active,
                    })
                }
            >
                {state.logging.active
                    ? "Приостановить заготовку на участке"
                    : "Возобновить заготовку на участке"}
            </button>
            <p className="muted">
                Выход: {format(TIMBER_KG_PER_PERSON_DAY)} кг за трудодень (ЛТЦ3:
                округлено с 43 lb). Заготовка включает рубку и подготовку
                строительного бруса. Запас пополняется только по выполненному
                труду.
            </p>
            <p className="muted">
                Следующий ход: заготовка{" "}
                {format(forecast.usedLoggingPersonDays)}, строительство{" "}
                {format(forecast.usedConstructionPersonDays)} трудодней.
                Работники берут доступные задачи из общей очереди. Брус остаётся
                в лесной клетке до доставки.
            </p>
            <p className="muted">
                Древесина складируется отдельно от продовольствия и не занимает
                амбар. Каждое задание расходует сырьё в своей лесной клетке.
                Стройки автоматически выбирают доступные источники;
                самостоятельная заготовка работает на выбранном участке.
                Восстановление леса и порча бруса пока не моделируются.
            </p>
            <h3>Перенос между клетками</h3>
            <p className="muted">
                Следующий ход: перенос {format(forecast.hauledKg)} кг за{" "}
                {format(forecast.usedHaulingPersonDays)} трудодней. Стройки сами
                заказывают недостающие материалы. Работники сами берут доставку
                из общей очереди.
            </p>
            {state.hauling.orders.map((order) => (
                <div className="construction-project" key={order.id}>
                    <strong>
                        {resourceName(order.goodId)} · {order.fromTileId} →{" "}
                        {order.toTileId}
                        {order.constructionId && " · для стройки"}
                        {order.consumerJobId && " · для посева"}
                        {order.cancelled && " · отменено"}
                    </strong>
                    <p className="muted">
                        Доставлено{" "}
                        {format(
                            ((order.work.totalOutput *
                                order.work.completedPersonDays) /
                                order.work.requiredPersonDays) *
                                resourceMassKg(order.goodId),
                        )}{" "}
                        /{" "}
                        {format(
                            order.work.totalOutput *
                                resourceMassKg(order.goodId),
                        )}{" "}
                        кг. Труд: {format(order.work.completedPersonDays)} /{" "}
                        {format(order.work.requiredPersonDays)}. Путь:{" "}
                        {order.distanceMeters} м.
                    </p>
                </div>
            ))}
            <details>
                <summary>Параметры ручной переноски</summary>
                <p className="muted">
                    Допущения прототипа: груз {haulingRules.loadKg} кг, скорость{" "}
                    {haulingRules.metersPerHour / 1000} км/ч,
                    {haulingRules.hoursPerDay} часов в трудодне, погрузка и
                    разгрузка {haulingRules.handlingMinutes} минут за рейс.
                    Учитывается путь туда и обратно по соседним сухопутным
                    клеткам. Переправ через реки пока нет.
                </p>
            </details>
        </section>
    );
}
