import { cellCoordinates } from "../src/map-coordinates";
import { SQUARE_METERS_PER_HECTARE } from "@wohex/domain-data/economy";
import { BuildingArt, buildingArtPath } from "./building-art";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { MapTile } from "../src/scenario-types";
import { TerrainArt, terrainNames } from "./territory";
import { KitButton, KitIcon, type GameViewProps } from "./ui-kit";
interface CameraMapProps extends GameViewProps {
    selected: MapTile;
    onSelect: (tile: MapTile) => void;
}
interface Offset {
    x: number;
    y: number;
}
interface Drag {
    x: number;
    y: number;
    origin: Offset;
    moved: boolean;
}
const MapCells = memo(function MapCells({
    scenario,
    state,
    selected,
    onSelect,
}: CameraMapProps) {
    const fields = new Map<string, number>();
    for (const field of scenario.fields)
        fields.set(
            field.tileId,
            (fields.get(field.tileId) ?? 0) + field.areaHectares,
        );
    return (
        <div
            className="world-grid"
            style={{ gridTemplateColumns: `repeat(${scenario.mapWidth}, 1fr)` }}
        >
            {scenario.tiles.map((tile) => {
                const localSites = state.sites.filter(
                    (site) => site.tileId === tile.id,
                );
                const sites = localSites.length;
                const illustrated = localSites.find((site) =>
                    buildingArtPath(site.artId),
                );
                const jobs = state.construction.projects.filter(
                    (project) =>
                        project.tileId === tile.id &&
                        !project.cancelled &&
                        project.completedAtWeek === null,
                ).length;
                const field = fields.get(tile.id);
                const fieldSide = field
                    ? Math.sqrt(
                          (field * SQUARE_METERS_PER_HECTARE) /
                              scenario.tileSideMeters ** 2,
                      ) * 100
                    : 0;
                return (
                    <button
                        key={tile.id}
                        type="button"
                        className={`world-cell tile-${tile.terrain}`}
                        aria-label={`${terrainNames[tile.terrain]} ${cellCoordinates(tile)}`}
                        title={localSites.map((site) => site.name).join(", ")}
                        aria-pressed={selected.id === tile.id}
                        data-tile={tile.id}
                        onClick={() => onSelect(tile)}
                    >
                        {field && (
                            <i
                                className="world-field-patch"
                                style={{
                                    width: `${fieldSide}%`,
                                    height: `${fieldSide}%`,
                                }}
                            />
                        )}
                        <TerrainArt
                            terrain={tile.fieldId ? "field" : tile.terrain}
                        />
                        {sites || jobs ? (
                            <span className="world-marker">
                                {illustrated ? (
                                    <BuildingArt artId={illustrated.artId} />
                                ) : (
                                    <KitIcon id={sites ? 83 : 74} />
                                )}
                                {jobs > 0 && <b>{jobs}</b>}
                            </span>
                        ) : null}
                        {selected.id === tile.id && (
                            <img
                                className="world-selection"
                                src="/ui-kit/icon/90.png"
                                alt=""
                                draggable={false}
                            />
                        )}
                    </button>
                );
            })}
        </div>
    );
});
export function CameraMap(props: CameraMapProps) {
    const ref = useRef<HTMLDivElement>(null);
    const drag = useRef<Drag | null>(null);
    const [size, setSize] = useState(500);
    const [zoom, setZoom] = useState(1);
    const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
    useEffect(() => {
        const element = ref.current!;
        const observer = new ResizeObserver(([entry]) =>
            setSize(
                Math.max(
                    1,
                    Math.min(
                        entry.contentRect.width,
                        entry.contentRect.height,
                    ) - 8,
                ),
            ),
        );
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    const select = useCallback(
        (tile: MapTile) => props.onSelect(tile),
        [props.onSelect],
    );
    const limit = (size * (zoom - 1)) / 2;
    const clamp = (value: number) => Math.max(-limit, Math.min(limit, value));
    return (
        <div className="world-map-area">
            <div className="world-map-toolbar">
                <span>
                    {(props.scenario.mapWidth * props.scenario.tileSideMeters) /
                        1000}{" "}
                    ×{" "}
                    {(props.scenario.mapHeight *
                        props.scenario.tileSideMeters) /
                        1000}{" "}
                    км · {props.scenario.tileSideMeters} м / клетка
                </span>
                <div>
                    <KitButton
                        icon={17}
                        aria-label="Уменьшить карту"
                        disabled={zoom === 1}
                        onClick={() => {
                            setZoom(Math.max(1, zoom - 0.5));
                            setOffset({ x: 0, y: 0 });
                        }}
                    />
                    <KitButton
                        icon={18}
                        aria-label="Увеличить карту"
                        disabled={zoom >= 3}
                        onClick={() => setZoom(Math.min(3, zoom + 0.5))}
                    />
                    <KitButton
                        icon={44}
                        aria-label="Показать весь участок"
                        onClick={() => {
                            setZoom(1);
                            setOffset({ x: 0, y: 0 });
                        }}
                    />
                </div>
            </div>
            <div
                className="world-map-viewport"
                ref={ref}
                onPointerDown={(event) => {
                    drag.current = {
                        x: event.clientX,
                        y: event.clientY,
                        origin: offset,
                        moved: false,
                    };
                }}
                onPointerMove={(event) => {
                    const start = drag.current;
                    if (!start || !event.buttons) return;
                    const dx = event.clientX - start.x;
                    const dy = event.clientY - start.y;
                    if (Math.abs(dx) + Math.abs(dy) > 6) {
                        start.moved = true;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        setOffset({
                            x: clamp(start.origin.x + dx),
                            y: clamp(start.origin.y + dy),
                        });
                    }
                }}
                onPointerUp={(event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId))
                        event.currentTarget.releasePointerCapture(
                            event.pointerId,
                        );
                }}
                onClickCapture={(event) => {
                    if (drag.current?.moved) {
                        event.preventDefault();
                        event.stopPropagation();
                    }
                    drag.current = null;
                }}
            >
                <div
                    className="world-camera"
                    style={{
                        width: size,
                        height: size,
                        transform: `translate(${clamp(offset.x)}px, ${clamp(offset.y)}px) scale(${zoom})`,
                    }}
                >
                    <MapCells {...props} onSelect={select} />
                </div>
            </div>
            <p className="world-hint">
                Выберите клетку · увеличенную карту можно перетаскивать
            </p>
        </div>
    );
}
