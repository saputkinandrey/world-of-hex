import { formatPersonDays } from "./format";
import { ContainerInventory } from "./container-inventory";
import { ConsumedResources } from "./consumed-resources";
import { resourceAmountLabel } from "./resource-amount";
import { cellCoordinates } from "../src/map-coordinates";
import { SiteCard } from "./site-card";
import { liquidLitres } from "../src/trade-units";
import { MeasuredList } from "./measured-list";
import { TradeAmountControl } from "./trade-amount-control";
import { tradeStockLabel, tradeMassLabel } from "./trade-amount";
import { ResourceLabel } from "./resource-label";
import { BuildingArt } from "./building-art";
import {
    ConstructionCatalogue,
    type ConstructionMaterial,
} from "./construction-catalogue";
import { WORK_TOLERANCE } from "@wohex/domain-data/economy";
import { useMemo, useState } from "react";
import {
    KitButton,
    KitDialog,
    LocalTabs,
    Meter,
    PageControls,
    Paper,
    Empty,
    usePages,
    type GameViewProps,
} from "./ui-kit";
import type { MapTile } from "../src/scenario-types";
import { terrainNames } from "./territory";
import { format } from "./format";
import { sitePurpose, siteArea } from "./site-description";
import { EARTH_ID, TIMBER_ID } from "../src/materials";
import { SoilFertility, SOIL_NUTRIENT_IDS } from "./soil-fertility";
import {
    buildingBlueprints,
    constructionBlocker,
    estimateConstruction,
    type ConstructionEstimate,
} from "../src/construction";
import {
    cellInventory,
    resourceMassKg,
    resourceName,
    resourceQuantity,
} from "../src/cell-inventory";
import { movableEntities, physicalEntity } from "../src/physical-entities";
export type CellTab = "Строить" | "Объекты" | "Запасы" | "Участок";
interface InspectorProps extends GameViewProps {
    tile: MapTile;
    initialTab: CellTab;
    initialObjectId?: string;
    onClose: () => void;
}
export function CellInspector(props: InspectorProps) {
    const [tab, setTab] = useState<string>(props.initialTab);
    return (
        <KitDialog
            title={`${terrainNames[props.tile.terrain]} · ${cellCoordinates(props.tile)}`}
            onClose={props.onClose}
        >
            {props.commandError && (
                <Paper className="dialog-error">
                    <p role="alert" title={props.commandError.stack}>
                        {props.commandError.message}
                    </p>
                </Paper>
            )}
            <LocalTabs
                values={["Строить", "Объекты", "Запасы", "Участок"]}
                selected={tab}
                onSelect={setTab}
            />
            <div className="kit-dialog-body">
                {tab === "Строить" ? (
                    <BuildChoices
                        {...props}
                        onBuilt={() => setTab("Объекты")}
                    />
                ) : tab === "Объекты" ? (
                    <CellBuildings
                        {...props}
                        onOpenStocks={() => setTab("Запасы")}
                    />
                ) : tab === "Запасы" ? (
                    <CellInventory {...props} />
                ) : (
                    <CellLand {...props} />
                )}
            </div>
        </KitDialog>
    );
}
function materialLabels(cost: ConstructionEstimate): ConstructionMaterial[] {
    return cost.materials.map(({ entity, quantity }) => ({
        id: entity.id,
        label: `${entity.name}: ${tradeStockLabel(entity.id, quantity)}`,
    }));
}
interface BuildProps extends InspectorProps {
    onBuilt: () => void;
}
function BuildChoices({
    scenario,
    state,
    tile,
    onCommand,
    onBuilt,
}: BuildProps) {
    const [selected, setSelected] = useState<string | null>(null);
    const [details, setDetails] = useState("Смета");
    const blueprint = buildingBlueprints.find((item) => item.id === selected);
    const steps = usePages(blueprint?.project.nodes ?? [], 4);
    const entries = useMemo(
        () =>
            buildingBlueprints.map((item) => {
                const cost = estimateConstruction(item.id);
                return {
                    id: item.id,
                    name: item.name,
                    purpose: sitePurpose(item.result.capabilities),
                    area:
                        item.result.capabilities.cultivatedAreaHectares ===
                        undefined
                            ? siteArea(
                                  item.result.capabilities,
                                  item.areaSquareMeters,
                              )
                            : null,
                    materials: materialLabels(cost),
                    personDays: cost.assemblyPersonDays,
                    blockedReason: constructionBlocker({
                        scenario,
                        sites: state.sites,
                        construction: state.construction,
                        inventories: state.inventories,
                        tileId: tile.id,
                        blueprintId: item.id,
                    }),
                };
            }),
        [scenario, state.sites, state.construction, state.inventories, tile.id],
    );
    if (blueprint) {
        const cost = estimateConstruction(blueprint.id);
        const reason = constructionBlocker({
            scenario,
            sites: state.sites,
            construction: state.construction,

            inventories: state.inventories,
            tileId: tile.id,
            blueprintId: blueprint.id,
        });
        return (
            <>
                <div className="row-between">
                    <KitButton icon={54} onClick={() => setSelected(null)}>
                        Назад
                    </KitButton>
                    <h3 className="building-title">
                        <BuildingArt artId={blueprint.id} />
                        {blueprint.name}
                    </h3>
                </div>
                <LocalTabs
                    values={["Смета", "Процессы"]}
                    selected={details}
                    onSelect={setDetails}
                />
                {details === "Смета" ? (
                    <>
                        <div className="kit-stats">
                            {cost.materials.length > 0 && (
                                <Paper>
                                    {materialLabels(cost).map((label) => (
                                        <p key={label.id}>
                                            <ResourceLabel id={label.id}>
                                                {label.label}
                                            </ResourceLabel>
                                        </p>
                                    ))}
                                </Paper>
                            )}
                            <Paper>
                                <strong>
                                    {formatPersonDays(cost.assemblyPersonDays)}
                                </strong>
                                <span>трудодней сборки</span>
                            </Paper>
                            <Paper>
                                <strong>
                                    {siteArea(
                                        blueprint.result.capabilities,
                                        blueprint.areaSquareMeters,
                                    )}
                                </strong>
                                <span>участка</span>
                            </Paper>
                        </div>
                        <Paper>
                            <p>{sitePurpose(blueprint.result.capabilities)}</p>
                            {cost.loggingPersonDays > 0 && (
                                <p>
                                    Заготовка древесины с нуля:{" "}
                                    {formatPersonDays(cost.loggingPersonDays)}{" "}
                                    трудодней.
                                </p>
                            )}
                            {cost.materials.length > 0 && (
                                <p>
                                    Стройка сама закажет недостающие материалы.
                                    Доставка оплачивается отдельно.
                                </p>
                            )}
                        </Paper>
                    </>
                ) : (
                    <>
                        <div className="kit-list">
                            {steps.rows.map((node) => (
                                <Paper key={node.process.id}>
                                    <h3>
                                        {node.process.name} ·{" "}
                                        {formatPersonDays(
                                            node.process.requiredPersonDays,
                                        )}{" "}
                                        тр.-дн.
                                    </h3>
                                    <p>
                                        {node.process.inputs
                                            .map(
                                                (flow) =>
                                                    `${flow.entity.name}: ${flow.entity.kind === "good" ? tradeStockLabel(flow.entity.id, flow.quantity) : `${format(flow.quantity * (flow.entity.unitMassKg ?? 1))} ${flow.entity.unitLabel ?? (flow.entity.unitMassKg === null ? "м²" : "кг")}`}`,
                                            )
                                            .join(" · ")}
                                    </p>
                                </Paper>
                            ))}
                        </div>
                        <PageControls {...steps} />
                    </>
                )}
                {reason && <p className="kit-caption">{reason}</p>}
                <div className="dialog-bottom">
                    <KitButton
                        primary
                        icon={77}
                        disabled={Boolean(reason)}
                        onClick={() => {
                            onCommand({
                                type: "start-construction",
                                tileId: tile.id,
                                blueprintId: blueprint.id,
                            });
                            onBuilt();
                        }}
                    >
                        Начать строительство
                    </KitButton>
                </div>
            </>
        );
    }
    return (
        <>
            <p className="kit-caption">
                Материалы и доставка — автоматически из общей очереди.
            </p>
            <ConstructionCatalogue
                entries={entries}
                onEstimate={setSelected}
                onBuild={(id) => {
                    const item = buildingBlueprints.find(
                        (item) => item.id === id,
                    );
                    if (!item)
                        throw new Error("Unknown construction choice: " + id);
                    onCommand({
                        type: "start-construction",
                        tileId: tile.id,
                        blueprintId: item.id,
                    });
                    onBuilt();
                }}
            />
        </>
    );
}
interface CellBuildingsProps extends InspectorProps {
    onOpenStocks: () => void;
}
function CellBuildings({
    scenario,
    state,
    tile,
    onCommand,
    onOpenStocks,
    initialObjectId,
}: CellBuildingsProps) {
    const items = useMemo(
        () => [
            ...state.construction.projects
                .filter(
                    (project) =>
                        project.tileId === tile.id &&
                        !project.cancelled &&
                        project.completedAtWeek === null,
                )
                .map((project) => ({ kind: "project" as const, project })),
            ...state.sites
                .filter((site) => site.tileId === tile.id)
                .map((site) => ({ kind: "site" as const, site })),
        ],
        [state.construction.projects, state.sites, tile.id],
    );
    const selectedIndex = items.findIndex(
        (item) =>
            (item.kind === "site" ? item.site.id : item.project.id) ===
            initialObjectId,
    );
    return (
        <>
            <MeasuredList
                items={items}
                initialItemIndex={selectedIndex < 0 ? undefined : selectedIndex}
                empty="Объектов пока нет. Выберите чертёж во вкладке «Строить»."
                renderItem={(item) =>
                    item.kind === "project" ? (
                        <Paper key={item.project.id}>
                            <div className="row-between">
                                <strong>{item.project.name}</strong>
                                <KitButton
                                    icon={76}
                                    aria-label={`Отменить: ${item.project.name}`}
                                    onClick={() =>
                                        onCommand({
                                            type: "cancel-construction",
                                            projectId: item.project.id,
                                        })
                                    }
                                >
                                    Отменить
                                </KitButton>
                            </div>
                            <Meter
                                value={
                                    item.project.assembly.completedPersonDays
                                }
                                max={item.project.assembly.requiredPersonDays}
                                label={`Готовность ${item.project.name}`}
                            />
                            <p>
                                {formatPersonDays(
                                    item.project.assembly.completedPersonDays,
                                )}{" "}
                                /{" "}
                                {formatPersonDays(
                                    item.project.assembly.requiredPersonDays,
                                )}{" "}
                                трудодней
                            </p>
                            <ConsumedResources
                                quantities={item.project.consumedResources}
                            />
                        </Paper>
                    ) : (
                        <SiteCard
                            key={item.site.id}
                            site={item.site}
                            initialExpanded={item.site.id === initialObjectId}
                            elapsedDays={state.elapsedDays}
                            onCommand={onCommand}
                            onOpenStocks={onOpenStocks}
                        />
                    )
                }
            />
        </>
    );
}
function CellInventory({ scenario, state, tile, onCommand }: InspectorProps) {
    const [tab, setTab] = useState("Наличие");
    const [goodId, setGoodId] = useState("timber-8-inch");
    const [target, setTarget] = useState(() => {
        const reservation = state.reservations.find(
            (item) =>
                item.tileId === tile.id && item.goodId === "timber-8-inch",
        );
        return (reservation?.quantity ?? 0) * resourceMassKg("timber-8-inch");
    });
    const [reserveScale, setReserveScale] = useState(1000);
    const [destination, setDestination] = useState(
        tile.id === scenario.settlementTileId ? "" : scenario.settlementTileId,
    );
    const [amount, setAmount] = useState(0);
    const cell = cellInventory(state.inventories, tile.id);
    const stored = Object.entries({ ...cell.food, ...cell.materials }).filter(
        ([, quantity]) => quantity! > 0,
    );
    const availableId = stored.some(([id]) => id === goodId)
        ? goodId
        : (stored[0]?.[0] ?? "");
    const inventory = usePages(stored, 5);
    const reservations = useMemo(
        () => state.reservations.filter((item) => item.tileId === tile.id),
        [state.reservations, tile.id],
    );
    const quantity = target;
    const availableMass = availableId
        ? resourceQuantity(cell, availableId) * resourceMassKg(availableId)
        : 0;
    const mass = Math.min(amount, availableMass);
    const savedTarget =
        (state.reservations.find(
            (item) => item.tileId === tile.id && item.goodId === goodId,
        )?.quantity ?? 0) * resourceMassKg(goodId);
    const reserveMax = Math.max(
        reserveScale,
        Math.ceil(
            Math.max(
                target,
                savedTarget,
                resourceQuantity(cell, goodId) * resourceMassKg(goodId),
            ) / 1000,
        ) * 1000,
    );
    const selectGood = (id: string) => {
        setGoodId(id);
        setAmount(0);
        setTarget(
            (state.reservations.find(
                (item) => item.tileId === tile.id && item.goodId === id,
            )?.quantity ?? 0) * resourceMassKg(id),
        );
    };
    return (
        <>
            <LocalTabs
                values={["Наличие", "Резервы", "Перенос", "Тара"]}
                selected={tab}
                onSelect={setTab}
            />
            {tab === "Тара" ? (
                <ContainerInventory
                    tile={tile}
                    state={state}
                    scenario={scenario}
                    onCommand={onCommand}
                />
            ) : tab === "Наличие" ? (
                <>
                    <div className="kit-list">
                        {!stored.length && (
                            <Empty>Перемещаемых запасов нет.</Empty>
                        )}
                        {inventory.rows.map(([id, value]) => (
                            <Paper key={id}>
                                <div className="row-between">
                                    <strong>
                                        <ResourceLabel id={id}>
                                            {resourceName(id)}
                                        </ResourceLabel>
                                    </strong>
                                    <b>{tradeStockLabel(id, value!)}</b>
                                    {id === EARTH_ID && (
                                        <KitButton
                                            icon={76}
                                            title="Утилизировать весь выкопанный грунт в этой клетке. Мгновенно, без расхода труда."
                                            onClick={() =>
                                                onCommand({
                                                    type: "dispose-earth",
                                                    tileId: tile.id,
                                                })
                                            }
                                        >
                                            Утилизировать
                                        </KitButton>
                                    )}
                                </div>
                            </Paper>
                        ))}
                    </div>
                    <PageControls {...inventory} />
                </>
            ) : tab === "Резервы" ? (
                <>
                    <Paper className="kit-form">
                        <h3>Поддерживать запас в этой клетке</h3>
                        <label>
                            Продукт
                            <select
                                aria-label="Продукт резервации"
                                value={goodId}
                                onChange={(event) =>
                                    selectGood(event.target.value)
                                }
                            >
                                {movableEntities.map((entity) => (
                                    <option key={entity.id} value={entity.id}>
                                        {entity.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <TradeAmountControl
                            key={goodId}
                            goodId={goodId}
                            label="Целевой запас"
                            valueKg={target}
                            maxKg={reserveMax}
                            onChangeKg={setTarget}
                            onExpand={() => setReserveScale(reserveMax * 10)}
                        />
                        <KitButton
                            primary
                            icon={77}
                            disabled={
                                tile.terrain === "river" ||
                                !Number.isFinite(quantity) ||
                                quantity < 0 ||
                                Math.abs(quantity - savedTarget) <=
                                    WORK_TOLERANCE
                            }
                            onClick={() =>
                                onCommand({
                                    type: "set-stock-reservation",
                                    request: {
                                        tileId: tile.id,
                                        goodId,
                                        quantity:
                                            quantity / resourceMassKg(goodId),
                                    },
                                })
                            }
                        >
                            Сохранить резервацию
                        </KitButton>
                    </Paper>
                    <MeasuredList
                        items={reservations}
                        empty="Резерваций в этой клетке нет."
                        renderItem={(reservation) => (
                            <Paper key={reservation.id}>
                                <div className="row-between">
                                    <div>
                                        <strong>
                                            <ResourceLabel
                                                id={reservation.goodId}
                                            >
                                                {resourceName(
                                                    reservation.goodId,
                                                )}
                                            </ResourceLabel>
                                        </strong>
                                        <p>
                                            {tradeStockLabel(
                                                reservation.goodId,
                                                resourceQuantity(
                                                    cell,
                                                    reservation.goodId,
                                                ),
                                            )}{" "}
                                            / цель{" "}
                                            {tradeStockLabel(
                                                reservation.goodId,
                                                reservation.quantity,
                                            )}
                                        </p>
                                    </div>
                                    <KitButton
                                        icon={76}
                                        aria-label={`Удалить резервацию ${resourceName(reservation.goodId)}`}
                                        onClick={() =>
                                            onCommand({
                                                type: "set-stock-reservation",
                                                request: {
                                                    tileId: tile.id,
                                                    goodId: reservation.goodId,
                                                    quantity: 0,
                                                },
                                            })
                                        }
                                    />
                                </div>
                            </Paper>
                        )}
                    />
                </>
            ) : (
                <Paper className="kit-form">
                    <h3>Перенос из клетки {cellCoordinates(tile)}</h3>
                    <label>
                        Продукт
                        <select
                            aria-label="Продукт для переноса"
                            value={availableId}
                            onChange={(event) => selectGood(event.target.value)}
                        >
                            {!stored.length && (
                                <option value="">Нет запасов</option>
                            )}
                            {stored.map(([id]) => (
                                <option key={id} value={id}>
                                    {resourceName(id)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Куда
                        <select
                            aria-label="Клетка назначения"
                            value={destination}
                            onChange={(event) =>
                                setDestination(event.target.value)
                            }
                        >
                            <option value="">Выберите клетку</option>
                            {scenario.tiles
                                .filter(
                                    (entry) =>
                                        entry.id !== tile.id &&
                                        entry.terrain !== "river",
                                )
                                .map((entry) => (
                                    <option key={entry.id} value={entry.id}>
                                        {cellCoordinates(entry)}
                                        {entry.id === scenario.settlementTileId
                                            ? " · лагерь"
                                            : ""}
                                    </option>
                                ))}
                        </select>
                    </label>
                    {availableId && (
                        <TradeAmountControl
                            key={availableId}
                            goodId={availableId}
                            label="Количество переноса"
                            valueKg={mass}
                            maxKg={availableMass}
                            onChangeKg={setAmount}
                            allowAll
                        />
                    )}
                    <KitButton
                        primary
                        icon={26}
                        disabled={
                            !availableId ||
                            !destination ||
                            !Number.isFinite(mass) ||
                            mass <= 0
                        }
                        onClick={() =>
                            onCommand({
                                type: "order-haul",
                                request: {
                                    fromTileId: tile.id,
                                    toTileId: destination,
                                    goodId: availableId,
                                    quantity:
                                        mass / resourceMassKg(availableId),
                                },
                            })
                        }
                    >
                        Заказать перенос
                    </KitButton>
                    <p>
                        Перенос расходует общий труд. Автоматические доставки
                        стройки и посева заказывать вручную не нужно.
                    </p>
                </Paper>
            )}
        </>
    );
}
function CellLand({ scenario, state, tile, onCommand }: InspectorProps) {
    const naturalResources = cellInventory(
        state.inventories,
        tile.id,
    ).naturalResources;
    const resources = Object.entries(naturalResources).filter(
        ([id, quantity]) => quantity! > 0 && !SOIL_NUTRIENT_IDS.includes(id),
    );
    const pages = usePages(resources, 4);
    return (
        <>
            {(tile.terrain === "forest" || tile.terrain === "river") && (
                <Paper>
                    <h3>
                        {terrainNames[tile.terrain]} · {scenario.tileSideMeters}{" "}
                        × {scenario.tileSideMeters} м
                    </h3>
                    {tile.terrain === "forest" ? (
                        <>
                            <p>
                                Пригодность{" "}
                                {format(
                                    tile.quality.forest
                                        .constructionSuitableShare * 100,
                                )}
                                % · выход бруса{" "}
                                {format(
                                    tile.quality.forest.timberRecoveryShare *
                                        100,
                                )}
                                %
                            </p>
                            <KitButton
                                primary
                                icon={75}
                                onClick={() =>
                                    state.logging.tileId === tile.id
                                        ? onCommand({
                                              type: "set-logging-active",
                                              active: !state.logging.active,
                                          })
                                        : onCommand({
                                              type: "select-logging-site",
                                              tileId: tile.id,
                                          })
                                }
                            >
                                {state.logging.tileId === tile.id &&
                                state.logging.active
                                    ? "Приостановить рубку"
                                    : "Назначить лесозаготовку"}
                            </KitButton>
                        </>
                    ) : tile.terrain === "river" ? (
                        <p>
                            Приток{" "}
                            {format(
                                liquidLitres(
                                    tile.riverFlow?.inflowKgPerWeek ?? 0,
                                ) / 1000,
                            )}{" "}
                            м³/нед. · номинальный отток{" "}
                            {format(
                                liquidLitres(
                                    tile.riverFlow?.outflowKgPerWeek ?? 0,
                                ) / 1000,
                            )}{" "}
                            м³/нед.
                        </p>
                    ) : null}
                </Paper>
            )}
            <div className="kit-list">
                {pages.rows.map(([id, quantity]) => {
                    const entity = physicalEntity(id);
                    return (
                        <Paper key={id}>
                            <div className="row-between">
                                <strong>
                                    <ResourceLabel id={id}>
                                        {entity.name}
                                    </ResourceLabel>
                                </strong>
                                <span>
                                    {resourceAmountLabel(id, quantity!)}
                                </span>
                            </div>
                        </Paper>
                    );
                })}
                <Paper>
                    <SoilFertility resources={naturalResources} />
                </Paper>
            </div>
            <PageControls {...pages} />
        </>
    );
}
