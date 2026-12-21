"use client";
import { WorldMapButton } from "./world-map";
import { useCallback, useEffect, useState, useMemo } from "react";
import { DAYS_PER_WEEK, summarizePopulation } from "@wohex/domain-data/economy";
import { useSimulation } from "./use-simulation";
import { CameraMap } from "./camera-map";
import { KitButton, KitIcon, Paper } from "./ui-kit";
import { CellInspector } from "./cell-inspector";
import {
    PopulationView,
    WorkView,
    FarmingView,
    FoodView,
    ResourceView,
    JournalView,
    HelpView,
} from "./game-panels";
import type { CellLocation, CellInspectorTarget } from "./cell-location";
import type { HelpArticle } from "./help-content";
import type { MapTile } from "../src/scenario-types";
import { terrainNames } from "./territory";
import { format } from "./format";
import { formatPersonDays } from "./format";
import { calendarWeekLabel } from "./calendar-label";
import { getHousingStatus } from "../src/housing";
import { resourceMassKg } from "../src/cell-inventory";
import type { NewGameCommand } from "../src/simulation-session";
const sections = [
    ["territory", "Карта", 51],
    ["population", "Жители", 49],
    ["work-queue", "Работы", 74],
    ["materials", "Ресурсы", 7],
    ["farming", "Поля", 88],
    ["provisions", "Пища", 6],
    ["journal", "Журнал", 28],
    ["help", "Справка", 48],
] as const;
type SectionId = (typeof sections)[number][0];
interface FarmsteadProps {
    helpArticles: readonly HelpArticle[];
    initialCommand: NewGameCommand;
    onRestart: () => void;
}
export function Farmstead({
    helpArticles,
    initialCommand,
    onRestart,
}: FarmsteadProps) {
    const [section, setSection] = useState<SectionId>("territory");
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [cellTarget, setCellTarget] = useState<CellInspectorTarget | null>(
        null,
    );
    const [showError, setShowError] = useState(true);
    const { snapshot, busy, error, dispatch } = useSimulation(initialCommand);
    const populationModel = useMemo(
        () =>
            snapshot ? summarizePopulation(snapshot.scenario.population) : null,
        [snapshot?.scenario.population],
    );
    const housingModel = useMemo(
        () =>
            snapshot
                ? getHousingStatus(snapshot.scenario, snapshot.state)
                : null,
        [
            snapshot?.scenario.population,
            snapshot?.state.sites,
            snapshot?.state.elapsedDays,
        ],
    );
    const foodModel = useMemo(
        () =>
            snapshot
                ? Object.entries(snapshot.state.stock)
                      .filter(([id]) => id !== "resource-water")
                      .reduce(
                          (sum, [id, quantity]) =>
                              sum + quantity * resourceMassKg(id),
                          0,
                      )
                : 0,
        [snapshot?.state.stock],
    );
    useEffect(() => {
        const selectHash = () => {
            const id = window.location.hash.slice(1);
            if (id === "construction") {
                setSection("territory");
                setCellTarget({ tab: "Строить" });
            } else if (sections.some(([key]) => key === id))
                setSection(id as SectionId);
        };
        selectHash();
        window.addEventListener("hashchange", selectHash);
        return () => window.removeEventListener("hashchange", selectHash);
    }, []);
    useEffect(() => setShowError(true), [error]);
    const selectTile = useCallback(
        (tile: MapTile) => setSelectedId(tile.id),
        [],
    );
    const locate = useCallback(({ tile, ...target }: CellLocation) => {
        setSelectedId(tile.id);
        setSection("territory");
        window.location.hash = "territory";
        setCellTarget(target);
    }, []);
    if (!snapshot)
        return (
            <div className="hex-game kit-frame">
                <div className="kit-empty">
                    <KitIcon id={90} />
                    <p role={error ? "alert" : "status"}>
                        {error?.message ?? "Поселенцы разбивают лагерь…"}
                    </p>
                </div>
            </div>
        );
    const { scenario, state, forecast } = snapshot;
    const selected =
        scenario.tiles.find((tile) => tile.id === selectedId) ??
        scenario.tiles.find((tile) => tile.id === scenario.settlementTileId)!;
    const population = populationModel!;
    const housing = housingModel!;
    const food = foodModel;
    const props = {
        scenario,
        state,
        forecast,
        onCommand: dispatch,
        commandError: error,
    };
    const active = sections.find(([id]) => id === section)!;
    return (
        <div className="hex-game kit-frame">
            <header className="hex-header">
                <div className="hex-brand">
                    <span>WORLD OF HEX</span>
                    <strong>Новый хутор</strong>
                </div>
                <div className="hex-status">
                    {snapshot.scenario.expedition && (
                        <span title="Капитал предприятия после покупок">
                            $
                            {snapshot.scenario.expedition.money.toLocaleString(
                                "ru-RU",
                                {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                },
                            )}{" "}
                            · {snapshot.scenario.expedition.order.wagons.length}{" "}
                            пов. ·{" "}
                            {snapshot.scenario.expedition.order.oxen.length}{" "}
                            быков
                        </span>
                    )}
                    <span title="Население">
                        <KitIcon id={49} />
                        <b>{population.residents}</b>
                    </span>
                    <span title="Доступный труд">
                        <KitIcon id={74} />
                        <b>{format(population.workforce)}</b>
                    </span>
                    <span title="Продовольствие">
                        <KitIcon id={6} />
                        <b>{format(food)} кг</b>
                    </span>
                    <span title="Жители под крышей">
                        <KitIcon id={83} />
                        <b>
                            {housing.permanentResidents +
                                housing.seasonalResidents}
                            /{population.residents}
                        </b>
                    </span>
                </div>
                <KitButton
                    icon={53}
                    aria-label="Новое поселение"
                    disabled={busy}
                    onClick={() => {
                        onRestart();
                        setSelectedId(null);
                        setCellTarget(null);
                    }}
                >
                    Заново
                </KitButton>
            </header>
            <nav className="hex-navigation" aria-label="Разделы поселения">
                <WorldMapButton navigation />
                {sections.map(([id, label, icon]) => (
                    <button
                        key={id}
                        type="button"
                        aria-current={section === id ? "page" : undefined}
                        onClick={() => {
                            setSection(id);
                            window.location.hash = id;
                        }}
                    >
                        <KitIcon id={icon} />
                        <span>{label}</span>
                    </button>
                ))}
            </nav>
            <main
                className={`hex-content ${section === "territory" ? "is-map" : ""}`}
            >
                {section === "territory" ? (
                    <>
                        <CameraMap
                            {...props}
                            selected={selected}
                            onSelect={selectTile}
                        />
                        <div className="hex-cell-summary">
                            <Paper>
                                <div className="row-between">
                                    <div>
                                        <h2>
                                            {terrainNames[selected.terrain]}
                                        </h2>
                                        <p>
                                            Клетка {selected.x + 1}:
                                            {selected.y + 1} ·{" "}
                                            {
                                                state.sites.filter(
                                                    (site) =>
                                                        site.tileId ===
                                                        selected.id,
                                                ).length
                                            }{" "}
                                            объектов ·{" "}
                                            {
                                                state.construction.projects.filter(
                                                    (project) =>
                                                        project.tileId ===
                                                            selected.id &&
                                                        !project.cancelled &&
                                                        project.completedAtWeek ===
                                                            null,
                                                ).length
                                            }{" "}
                                            строек
                                        </p>
                                    </div>
                                    <KitButton
                                        icon={83}
                                        onClick={() =>
                                            setCellTarget({ tab: "Объекты" })
                                        }
                                        aria-label="Объекты выбранной клетки"
                                    />
                                </div>
                            </Paper>
                            <div className="kit-action-row">
                                <KitButton
                                    primary
                                    icon={77}
                                    onClick={() =>
                                        setCellTarget({ tab: "Строить" })
                                    }
                                >
                                    Строить
                                </KitButton>
                                <KitButton
                                    icon={7}
                                    onClick={() =>
                                        setCellTarget({ tab: "Запасы" })
                                    }
                                >
                                    Запасы
                                </KitButton>
                                <KitButton
                                    icon={75}
                                    onClick={() =>
                                        setCellTarget({ tab: "Участок" })
                                    }
                                >
                                    Участок
                                </KitButton>
                            </div>
                        </div>
                    </>
                ) : (
                    <section className="hex-screen">
                        <div className="screen-heading">
                            <KitIcon id={active[2]} />
                            <h1>{active[1]}</h1>
                        </div>
                        {section === "population" ? (
                            <PopulationView {...props} />
                        ) : section === "work-queue" ? (
                            <WorkView {...props} />
                        ) : section === "farming" ? (
                            <FarmingView {...props} onLocate={locate} />
                        ) : section === "provisions" ? (
                            <FoodView {...props} />
                        ) : section === "materials" ? (
                            <ResourceView {...props} onLocate={locate} />
                        ) : section === "journal" ? (
                            <JournalView {...props} />
                        ) : (
                            <HelpView
                                scenario={scenario}
                                helpArticles={helpArticles}
                            />
                        )}
                    </section>
                )}
            </main>
            <footer className="hex-footer">
                <div>
                    <strong>
                        {calendarWeekLabel(
                            state.elapsedDays / DAYS_PER_WEEK + 1,
                        )}
                    </strong>
                    <span>
                        {busy
                            ? "Выполняется расчёт…"
                            : `Следующий ход: ${formatPersonDays(forecast.labourBudget.usedPersonDays)} / ${formatPersonDays(forecast.labourBudget.availablePersonDays)} тр.-дн.`}
                    </span>
                </div>
                <KitButton
                    primary
                    icon={84}
                    disabled={busy}
                    onClick={() => dispatch({ type: "advance-week" })}
                >
                    Завершить ход
                </KitButton>
            </footer>
            {error && showError && (
                <div className="hex-error" role="alert">
                    <KitIcon id={86} />
                    <p title={error.stack}>{error.message}</p>
                    <KitButton
                        icon={76}
                        aria-label="Скрыть сообщение об ошибке"
                        onClick={() => setShowError(false)}
                    />
                </div>
            )}
            {cellTarget && (
                <CellInspector
                    key={`${selected.id}:${cellTarget.tab}:${cellTarget.tab === "Объекты" ? (cellTarget.objectId ?? "") : ""}`}
                    {...props}
                    tile={selected}
                    initialTab={cellTarget.tab}
                    initialObjectId={
                        cellTarget.tab === "Объекты"
                            ? cellTarget.objectId
                            : undefined
                    }
                    onClose={() => setCellTarget(null)}
                />
            )}
        </div>
    );
}
