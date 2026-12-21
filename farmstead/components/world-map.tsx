import { useRef, useState, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { KitButton, KitDialog, KitIcon } from "./ui-kit";
import "./world-map.css";

import { worldTargets, type WorldRoute } from "../src/world-routing";
interface WorldMapProps {
    targetId?: string;
    onTarget?: (id: string) => void;
    route?: WorldRoute | null;
}
const city = { x: 2695 / 3312, y: 2399 / 3056 };

export function WorldMapButton({
    navigation = false,
    targetId,
    onTarget,
    route,
}: {
    navigation?: boolean;
} & WorldMapProps) {
    const [open, setOpen] = useState(false);
    return (
        <>
            {navigation ? (
                <button
                    type="button"
                    aria-label="Глобальная карта"
                    onClick={() => setOpen(true)}
                >
                    <KitIcon id={51} />
                    <span>Мир</span>
                </button>
            ) : (
                <KitButton onClick={() => setOpen(true)}>
                    Глобальная карта
                </KitButton>
            )}
            {open &&
                createPortal(
                    <KitDialog
                        title="Глобальная карта"
                        onClose={() => setOpen(false)}
                    >
                        <WorldMap
                            targetId={targetId}
                            onTarget={onTarget}
                            route={route}
                        />
                    </KitDialog>,
                    document.body,
                )}
        </>
    );
}

function WorldMap({ targetId, onTarget, route }: WorldMapProps) {
    const viewport = useRef<HTMLDivElement>(null);
    const [zoom, setZoom] = useState(1);
    const focus = useRef(city);
    function center() {
        const el = viewport.current!;
        el.scrollTo(
            el.scrollWidth * focus.current.x - el.clientWidth / 2,
            el.scrollHeight * focus.current.y - el.clientHeight / 2,
        );
    }
    useLayoutEffect(() => {
        const observer = new ResizeObserver(center);
        observer.observe(viewport.current!);
        center();
        return () => observer.disconnect();
    }, [zoom]);
    function scale(next: number) {
        const el = viewport.current!;
        focus.current = {
            x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
            y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
        };
        setZoom(next);
    }
    return (
        <>
            <div className="world-tools">
                <KitButton onClick={() => setZoom(1)}>Вся карта</KitButton>
                <KitButton
                    onClick={() => {
                        focus.current = city;
                        setZoom(5);
                        center();
                    }}
                >
                    Алкиополис
                </KitButton>
                <KitButton
                    aria-label="Уменьшить"
                    disabled={zoom === 1}
                    onClick={() => scale(zoom - 1)}
                >
                    −
                </KitButton>
                <KitButton
                    aria-label="Увеличить"
                    disabled={zoom === 8}
                    onClick={() => scale(zoom + 1)}
                >
                    +
                </KitButton>
            </div>
            <div
                ref={viewport}
                className="world-viewport"
                tabIndex={0}
                onPointerDown={(e) => {
                    if (e.pointerType === "mouse" && e.button === 0)
                        e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                    if (
                        e.pointerType === "mouse" &&
                        e.currentTarget.hasPointerCapture(e.pointerId)
                    )
                        e.currentTarget.scrollBy(-e.movementX, -e.movementY);
                }}
            >
                <div
                    className="world-sheet"
                    style={{
                        width:
                            "min(" +
                            zoom * 100 +
                            "cqw, " +
                            (zoom * 100 * 3312) / 3056 +
                            "cqh)",
                    }}
                >
                    <img
                        src="/necropolis.png"
                        draggable={false}
                        alt="Некрополис и юго-восточные земли Палладии"
                        width={3312}
                        height={3056}
                    />
                    <svg
                        className="world-overlay"
                        viewBox="0 0 3312 3056"
                        aria-label="Маршрут каравана"
                    >
                        {route?.legs.map((leg, i) => (
                            <polyline
                                key={i}
                                points={leg.points
                                    .map((p) => `${p.x},${p.y}`)
                                    .join(" ")}
                                fill="none"
                                stroke="#ffef9a"
                                strokeWidth="5"
                                vectorEffect="non-scaling-stroke"
                            />
                        ))}
                    </svg>
                    {worldTargets.map((t) => (
                        <button
                            key={t.id}
                            className="world-target"
                            aria-label={t.name}
                            aria-pressed={targetId === t.id}
                            onClick={() => onTarget?.(t.id)}
                            style={{
                                left: (t.x / 3312) * 100 + "%",
                                top: (t.y / 3056) * 100 + "%",
                            }}
                            title={t.name}
                        />
                    ))}
                    <span
                        className="world-city"
                        style={{
                            left: city.x * 100 + "%",
                            top: city.y * 100 + "%",
                        }}
                    >
                        Алкиополис
                    </span>
                </div>
            </div>
            <div className="world-key">
                <span>Руины городов и деревень Некрополиса</span>
                <span>Разведанные места для деревни</span>
            </div>
        </>
    );
}
