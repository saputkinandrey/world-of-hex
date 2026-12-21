import { cellCoordinates } from "../src/map-coordinates";
import { HECTARES_PER_ACRE } from "../src/land-units";
import type {
    FarmsteadScenario,
    MapTile,
    Terrain,
} from "../src/scenario-types";
import { format } from "./format";
import type { FarmsteadState } from "../src/simulation";
import { SQUARE_METERS_PER_HECTARE } from "@wohex/domain-data/economy";

export const terrainNames: Record<Terrain, string> = {
    forest: "Лес",
    field: "Поле",
    meadow: "Луг",
    river: "Река",
    hills: "Холмы",
    settlement: "Поселение",
};
interface TerritoryProps {
    scenario: FarmsteadScenario;
    selectedId: string;
    onSelect: (tile: MapTile) => void;
    state: FarmsteadState;
}

export function TerrainArt({ terrain }: { terrain: Terrain }) {
    return (
        <svg viewBox="0 0 80 70" aria-hidden="true" className="terrain-art">
            {terrain === "forest" && (
                <g fill="currentColor">
                    <path d="M20 8 7 35h8L5 49h30L25 35h8ZM54 19 42 44h7l-9 13h29l-9-13h7Z" />
                    <path d="M18 47h4v10h-4zm35 8h4v8h-4z" />
                </g>
            )}
            {terrain === "field" && (
                <g fill="none" stroke="currentColor" strokeWidth="3">
                    <path d="m13 48 40-25M20 55l40-25M27 62l40-25M7 41l40-25" />
                    <path d="m12 30 20-12m30 31 9-6" strokeWidth="1" />
                </g>
            )}
            {terrain === "meadow" && (
                <g fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="m19 42 3-7 3 7m18-15 3-7 3 7m6 26 3-7 3 7m-46 0 3-7 3 7" />
                </g>
            )}
            {terrain === "river" && (
                <g fill="none" stroke="currentColor">
                    <path d="M28-5c-18 25 33 37 13 80" strokeWidth="19" />
                    <path
                        d="M28-5c-18 25 33 37 13 80"
                        stroke="#cee0d9"
                        strokeWidth="2"
                    />
                </g>
            )}
            {terrain === "hills" && (
                <g fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M8 51Q25 10 43 51M35 51Q53 3 73 51" />
                    <path d="m48 25 6-6 6 7" />
                </g>
            )}
            {terrain === "settlement" && (
                <g stroke="currentColor" strokeWidth="2">
                    <path
                        d="M12 35h21v20H12zm34-13h21v20H46zM34 47h21v18H34z"
                        fill="#efe5c8"
                    />
                    <path
                        d="m8 35 14-12 15 12zm34-13L56 10l15 12zM30 47l14-12 15 12z"
                        fill="currentColor"
                    />
                    <path
                        d="M20 44h6v11m27-24h6v11M41 55h6v10"
                        fill="#6c7254"
                    />
                </g>
            )}
        </svg>
    );
}

export function Territory({
    scenario,
    selectedId,
    onSelect,
    state,
}: TerritoryProps) {
    const tileAreaHectares =
        scenario.tileSideMeters ** 2 / SQUARE_METERS_PER_HECTARE;
    const arableAreaHectares = scenario.fields.reduce(
        (sum, field) => sum + field.areaHectares,
        0,
    );
    const fieldsByTile = new Map(
        scenario.fields.map((field) => [field.tileId, field]),
    );
    return (
        <section className="panel territory-panel" id="territory">
            <div className="section-heading">
                <div>
                    <p className="eyebrow">Хозяйственная территория</p>
                    <h2>Окрестности хутора</h2>
                </div>
                <span className="small-tag">
                    {scenario.mapWidth} × {scenario.mapHeight} ·{" "}
                    {scenario.tileSideMeters} м/клетка
                </span>
            </div>
            <p className="muted">
                Территория{" "}
                {format((scenario.mapWidth * scenario.tileSideMeters) / 1000)} ×{" "}
                {format((scenario.mapHeight * scenario.tileSideMeters) / 1000)}{" "}
                км. Пашня: {format(arableAreaHectares / HECTARES_PER_ACRE)}{" "}
                акров.
            </p>
            <div className="map-scroll">
                <div
                    className="map"
                    style={{
                        gridTemplateColumns: `repeat(${scenario.mapWidth}, minmax(0, 1fr))`,
                    }}
                    role="group"
                    aria-label="Карта окрестностей"
                >
                    {scenario.tiles.map((tile) => {
                        const buildings = state.sites.filter(
                            (site) => site.tileId === tile.id,
                        ).length;
                        const construction = state.construction.projects.filter(
                            (project) =>
                                project.tileId === tile.id &&
                                project.completedAtWeek === null &&
                                !project.cancelled,
                        ).length;
                        const activeConstruction = construction;
                        const label =
                            buildings || activeConstruction
                                ? `З:${buildings} · С:${activeConstruction}`
                                : tile.terrain === "settlement"
                                  ? "Левктры"
                                  : "";
                        return (
                            <button
                                key={tile.id}
                                type="button"
                                className={`tile tile-${tile.terrain} ${selectedId === tile.id ? "selected" : ""}`}
                                onClick={() => onSelect(tile)}
                                aria-pressed={selectedId === tile.id}
                                aria-label={`${terrainNames[tile.terrain]}, ${cellCoordinates(tile)}; объектов ${buildings}, строек ${activeConstruction}`}
                                title={`Объектов: ${buildings}. Активных строек: ${activeConstruction}.`}
                                style={
                                    fieldsByTile.has(tile.id)
                                        ? {
                                              backgroundColor: "#cbd5a8",
                                              backgroundImage:
                                                  "linear-gradient(#ddcf9a, #ddcf9a)",
                                              backgroundSize: `${Math.sqrt(fieldsByTile.get(tile.id)!.areaHectares / tileAreaHectares) * 100}% ${Math.sqrt(fieldsByTile.get(tile.id)!.areaHectares / tileAreaHectares) * 100}%`,
                                              backgroundRepeat: "no-repeat",
                                              backgroundPosition: "center",
                                          }
                                        : undefined
                                }
                            >
                                <TerrainArt
                                    terrain={
                                        tile.fieldId ? "field" : tile.terrain
                                    }
                                />
                                {Object.values(
                                    state.inventories[tile.id]?.food ?? {},
                                ).some((quantity) => quantity > 0) ||
                                Object.values(
                                    state.inventories[tile.id]?.materials ?? {},
                                ).some((quantity) => quantity! > 0) ? (
                                    <span
                                        className="stock-marker"
                                        title="В клетке есть запасы"
                                        aria-hidden="true"
                                    >
                                        ▣
                                    </span>
                                ) : null}
                                {label && (
                                    <span className="settlement-label">
                                        {label}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>
            <div className="map-legend">
                {Object.entries(terrainNames)
                    .filter(([key]) => key !== "settlement")
                    .map(([key, name]) => (
                        <span key={key}>
                            <i className={`legend-dot tile-${key}`} />
                            {name}
                        </span>
                    ))}
            </div>
            <p className="muted map-footnote">
                Клетка — {scenario.tileSideMeters}×{scenario.tileSideMeters} м.
                Доля пашни —{" "}
                {format(
                    (arableAreaHectares /
                        (scenario.tiles.length * tileAreaHectares)) *
                        100,
                )}
                %. Это доля в показанной округе, а не заданный процент
                землепользования. Поле занимает часть клетки; зелёный край —
                площадь вне пашни. Выберите участок для площади и расстояния.
            </p>
        </section>
    );
}
