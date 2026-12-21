import { HECTARES_PER_ACRE } from "../src/land-units";
import type { FlowEntry } from "@wohex/domain-data/economy";
import type { FarmsteadScenario, MapTile } from "../src/scenario-types";
import { terrainNames } from "./territory";
import { GranaryDetails } from "./granary";
import type { FarmsteadCommand, FarmsteadState } from "../src/simulation";
import { format } from "./format";
import { phaseNames } from "../src/field-phase-labels";
import { currentWeekOfYear } from "../src/agriculture";
import { getHousingStatus } from "../src/housing";
import { timberKg } from "../src/materials";
import {
    harvestableTimberCubicMeters,
    initialNaturalResources,
    timberKgPerRawCubicMeter,
} from "../src/forest-resources";
import { cellInventory } from "../src/cell-inventory";
import { LandUse } from "./land-use";
import { CellStocks } from "./cell-stocks";
import {
    buildingBlueprints,
    constructionBlocker,
    estimateConstruction,
} from "../src/construction";

function describeFlow(flow: FlowEntry): string {
    const amount =
        flow.entity.unitMassKg === null
            ? `${format(flow.quantity)} ед.`
            : `${format(flow.quantity * flow.entity.unitMassKg)} кг`;
    return `${flow.entity.name}: ${amount}`;
}

interface SettlementProps {
    scenario: FarmsteadScenario;
    tile: MapTile;
    state: FarmsteadState;
    onCommand: (command: FarmsteadCommand) => void;
}
export function Settlement({
    scenario,
    tile,
    state,
    onCommand,
}: SettlementProps) {
    const field = scenario.fields.find((entry) => entry.id === tile.fieldId);
    const plot = state.fields.plots.find(
        (entry) => entry.fieldId === tile.fieldId,
    );
    const housing = getHousingStatus(scenario, state);
    const localSites = state.sites.filter((site) => site.tileId === tile.id);
    const localProjects = state.construction.projects.filter(
        (project) =>
            project.tileId === tile.id &&
            project.completedAtWeek === null &&
            !project.cancelled,
    );
    const forestVolume = harvestableTimberCubicMeters(
        cellInventory(state.inventories, tile.id).naturalResources,
    );
    const initialForestVolume = harvestableTimberCubicMeters(
        initialNaturalResources(tile, scenario.tileSideMeters),
    );
    return (
        <section className="panel site-panel" id="construction">
            <p className="eyebrow">
                Выбранная клетка {tile.x + 1}:{tile.y + 1}
            </p>
            <h2>{terrainNames[tile.terrain]}</h2>
            <p className="muted">
                Клетка {scenario.tileSideMeters} × {scenario.tileSideMeters} м.
            </p>
            {field && (
                <p>
                    Планируемая пашня:{" "}
                    {format(field.areaHectares / HECTARES_PER_ACRE)} акра.{" "}
                    {phaseNames[plot?.phase ?? "idle"]}. Неделя посева:{" "}
                    {plot?.sownAtWeek ?? "ещё не засеяно"}.
                </p>
            )}
            <p className="muted">
                Объектов в клетке: {localSites.length} · Строится:{" "}
                {localProjects.length}.
            </p>
            {localSites.map((site) => (
                <div className="building" key={site.id}>
                    <strong>{site.name}</strong>
                    {site.capabilities.housingCapacity !== undefined && (
                        <p>
                            {site.capabilities.housingCapacity} мест для людей
                        </p>
                    )}
                    {site.object && (
                        <details>
                            <summary>Состав постройки</summary>
                            {site.object.components.map((component) => (
                                <p key={component.definition.id}>
                                    {component.definition.name} ·{" "}
                                    {format(component.massKg)} кг
                                </p>
                            ))}
                        </details>
                    )}
                    {!!site.capabilities.foodStorage && (
                        <GranaryDetails
                            site={site}
                            scenario={scenario}
                            state={state}
                        />
                    )}
                </div>
            ))}
            <h3>Строительство</h3>
            <CellStocks
                key={tile.id}
                scenario={scenario}
                tile={tile}
                state={state}
                onCommand={onCommand}
            />
            {tile.terrain === "forest" && (
                <div>
                    <h3>Пригодная древесина на корню</h3>
                    <p className="muted">
                        Пригодность леса:{" "}
                        {format(
                            tile.quality.forest.constructionSuitableShare * 100,
                        )}
                        %. Выход бруса:{" "}
                        {format(tile.quality.forest.timberRecoveryShare * 100)}%
                        массы сырья.
                    </p>
                    <p>
                        <strong>
                            {format(forestVolume)} /{" "}
                            {format(initialForestVolume)} м³
                        </strong>{" "}
                        · потенциально{" "}
                        {format(
                            (forestVolume * timberKgPerRawCubicMeter(tile)) /
                                1000,
                        )}{" "}
                        т строительной древесины.
                    </p>
                    <progress
                        aria-label="Остаток пригодной древесины в лесу"
                        max={initialForestVolume}
                        value={forestVolume}
                    />
                    {forestVolume === 0 && (
                        <p className="muted">
                            Пригодная древесина исчерпана. Выберите другой
                            лесной участок.
                        </p>
                    )}
                    <button
                        className="button button-primary"
                        disabled={state.logging.tileId === tile.id}
                        onClick={() =>
                            onCommand({
                                type: "select-logging-site",
                                tileId: tile.id,
                            })
                        }
                    >
                        Выбрать лес для заготовки
                    </button>
                    <p className="muted">
                        {state.logging.tileId === tile.id
                            ? "Лес выбран."
                            : "Назначьте здесь лесозаготовку."}{" "}
                        Работники берут заготовку из общей очереди.
                    </p>
                </div>
            )}
            {tile.terrain === "river" && tile.riverFlow && (
                <p className="muted">
                    Приток: {format(tile.riverFlow.inflowKgPerWeek / 1000)}{" "}
                    м³/нед. Номинальный отток:{" "}
                    {format(tile.riverFlow.outflowKgPerWeek / 1000)} м³/нед.;
                    при снижении запаса он уменьшается.
                </p>
            )}
            <p className="muted">
                Жильё: в домах {housing.permanentResidents}, в сезонном жилье{" "}
                {housing.seasonalResidents}, без укрытия{" "}
                {housing.unshelteredResidents} жителей.
            </p>
            <p className="muted">
                В одной клетке можно разместить несколько зданий и строек.
                Строительство на лугу расходует материалы из своей клетки и
                общий труд поселения. При нехватке входов процесс
                останавливается. Добыча и доставка недостающих материалов
                заказываются автоматически. Вместимость жилья учитывается в
                людях.
            </p>
            <p className="muted">
                Добыча, доставка, строительство и полевые работы конкурируют за
                общий труд поселения. Задачи без ресурсов ждут, пока другие
                работы обеспечат их материалами.
            </p>
            <LandUse tile={tile} state={state} onCommand={onCommand} />
            <div className="buildings">
                {buildingBlueprints.map((blueprint) => {
                    const estimate = estimateConstruction(blueprint.id);
                    const reason = constructionBlocker({
                        inventories: state.inventories,
                        scenario,
                        sites: state.sites,
                        construction: state.construction,

                        tileId: tile.id,
                        blueprintId: blueprint.id,
                    });
                    return (
                        <div key={blueprint.id}>
                            <button
                                className="button button-primary"
                                disabled={!!reason}
                                onClick={() =>
                                    onCommand({
                                        type: "start-construction",
                                        tileId: tile.id,
                                        blueprintId: blueprint.id,
                                    })
                                }
                            >
                                Построить: {blueprint.name}
                            </button>
                            <p className="muted">
                                {blueprint.areaSquareMeters} м² ·{" "}
                                {format(estimate.woodKg)} кг древесины и{" "}
                                {format(estimate.assemblyPersonDays)} трудодней
                                на месте сборки. Заготовка этого бруса с нуля:{" "}
                                {format(estimate.loggingPersonDays)} трудодней
                                отдельно.
                            </p>
                            {(blueprint.result.capabilities.housingCapacity ??
                                0) > 0 && (
                                <p>
                                    {
                                        blueprint.result.capabilities
                                            .housingCapacity
                                    }{" "}
                                    мест для людей
                                </p>
                            )}
                            <details>
                                <summary>Процессы и нормы</summary>
                                {blueprint.project.nodes.map((node) => (
                                    <details key={node.process.id}>
                                        <summary>
                                            {node.process.name}:{" "}
                                            {format(
                                                node.process.requiredPersonDays,
                                            )}{" "}
                                            трудодней
                                        </summary>
                                        <p className="muted">
                                            Вход:{" "}
                                            {node.process.inputs
                                                .map(describeFlow)
                                                .join(" · ") || "—"}
                                        </p>
                                        <p className="muted">
                                            Выход:{" "}
                                            {node.process.outputs
                                                .map(describeFlow)
                                                .join(" · ") || "—"}
                                        </p>
                                    </details>
                                ))}
                                {blueprint.notes.map((note) => (
                                    <p className="muted" key={note}>
                                        {note}
                                    </p>
                                ))}
                            </details>
                            {reason && <p className="muted">{reason}</p>}
                        </div>
                    );
                })}
            </div>
            <h3>Стройки в этой клетке · {localProjects.length}</h3>
            {localProjects.length === 0 && (
                <p className="muted">Активных строек нет.</p>
            )}
            {localProjects.map((project) => {
                const done = project.assembly.completedPersonDays;
                const total = project.assembly.requiredPersonDays;
                return (
                    <div key={project.id} className="construction-project">
                        <strong>{project.name}</strong>
                        <details>
                            <summary>Процессы постройки</summary>
                            {project.graph.processes.map((process) => (
                                <p key={process.definition.id}>
                                    {process.definition.name}:{" "}
                                    {format(process.work.completedPersonDays)} /{" "}
                                    {format(process.work.requiredPersonDays)}{" "}
                                    трудодней
                                </p>
                            ))}
                        </details>
                        <button
                            className="button button-secondary"
                            onClick={() =>
                                onCommand({
                                    type: "cancel-construction",
                                    projectId: project.id,
                                })
                            }
                        >
                            Отменить стройку
                        </button>
                        <progress
                            aria-label={`Готовность ${project.id}`}
                            max={total}
                            value={done}
                        />
                        <p className="muted">
                            {format(done)} / {format(total)} трудодней ·{" "}
                            {project.completedAtWeek !== null
                                ? `завершено на неделе ${project.completedAtWeek}`
                                : timberKg(
                                        cellInventory(
                                            state.inventories,
                                            project.tileId,
                                        ).materials,
                                    ) <= 0
                                  ? "ожидает древесину"
                                  : "сборка"}
                        </p>
                        <ConsumedResources
                            quantities={project.consumedResources}
                        />
                    </div>
                );
            })}
            <details>
                <summary>Расчёт по ЛТЦ3</summary>
                <p className="muted">
                    Объём в футах³ × толщина стен в дюймах × коэффициент
                    перегородок × норму массы дерева (2,67 lb); результат
                    переводится в кг. Труд сборки = 20% стоимости / (790 × 0,55
                    / 25). 25 — число рабочих дней исходной нормы ЛТЦ3, а не
                    календарный месяц Хекса. Размеры, высота 2,5 м, стены 8
                    дюймов и коэффициент 0,25 заданы чертежами прототипа. Брус
                    заготавливается отдельным процессом по 43 lb/трудодень;
                    навыки, инструменты и транспорт пока не ограничивают работу.
                    Проверки качества пока не моделируются.
                </p>
            </details>
        </section>
    );
}
import { ConsumedResources } from "./consumed-resources";
