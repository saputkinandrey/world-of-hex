"use client";
import { caravanRoute, worldTargets } from "../src/world-routing";
import { WorldMapButton } from "./world-map";
import { useEffect, useMemo, useState } from "react";
import { Farmstead } from "./farmstead";
import { PageControls, usePages, KitButton } from "./ui-kit";
import type { HelpArticle } from "./help-content";
import type { NewGameCommand } from "../src/simulation-session";
import { createSettlerScenario } from "../src/scenarios/settlers";
import {
    familyContribution,
    quoteExpedition,
    expeditionCatalog,
    WAGON_PAYLOAD_KG,
} from "../src/expedition";
import type { ExpeditionOrder } from "../src/expedition";
import { getGoodMassKg } from "../src/catalog";
import { format } from "./format";
import "./alkiopolis.css";
const money = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});
interface AlkiopolisProps {
    helpArticles: readonly HelpArticle[];
}
const GRAIN_PURCHASE_STEP_KG = 5;
const emptyOrder: ExpeditionOrder = { grainKg: 0, wagons: [], oxen: [] };
export function Alkiopolis({ helpArticles }: AlkiopolisProps) {
    const [seed, setSeed] = useState(1);
    useEffect(() => setSeed(crypto.getRandomValues(new Uint32Array(1))[0]), []);
    const [assembling, setAssembling] = useState(false);
    const [passengers, setPassengers] = useState<readonly string[]>([]);
    const [order, setOrder] = useState<ExpeditionOrder>(emptyOrder);
    const [targetId, setTargetId] = useState("");
    const [command, setCommand] = useState<NewGameCommand | null>(null);
    const available = useMemo(() => createSettlerScenario(seed), [seed]);
    const families = usePages(available.households, 3);
    const preview = useMemo(
        () =>
            passengers.length
                ? createSettlerScenario(seed, { householdIds: passengers })
                : null,
        [seed, passengers],
    );
    const requiredKg = preview
        ? preview.initialStock[preview.crop.goodId] *
          getGoodMassKg(preview.crop.goodId)
        : 0;
    const quote = quoteExpedition(
        available.households,
        passengers,
        requiredKg,
        order,
    );
    const forecast = useMemo(
        () => caravanRoute(targetId, preview?.residents ?? [], order),
        [targetId, preview, order],
    );
    const grainPrice = expeditionCatalog.find((i) => i.id === "grain")!.price;
    const grainBudgetKg = Math.max(
        0,
        Math.floor(
            (quote.capital -
                quote.lines
                    .filter((l) => l.id !== "grain")
                    .reduce((s, l) => s + l.cost, 0)) /
                (grainPrice * GRAIN_PURCHASE_STEP_KG),
        ) * GRAIN_PURCHASE_STEP_KG,
    );
    const restart = () => {
        setCommand(null);
        setAssembling(false);
        setPassengers([]);
        setOrder(emptyOrder);
        setSeed(crypto.getRandomValues(new Uint32Array(1))[0]);
    };
    if (command)
        return (
            <Farmstead
                helpArticles={helpArticles}
                initialCommand={command}
                onRestart={restart}
            />
        );
    const changeQuantity = (id: string, delta: number) =>
        setOrder((current) => {
            if (id === "wagon")
                return {
                    ...current,
                    wagons:
                        delta > 0
                            ? [
                                  ...current.wagons,
                                  { id: crypto.randomUUID(), oxIds: [] },
                              ]
                            : current.wagons.slice(0, -1),
                };
            if (delta > 0)
                return {
                    ...current,
                    oxen: [
                        ...current.oxen,
                        { id: crypto.randomUUID(), condition: "healthy" },
                    ],
                };
            const removed = current.oxen.at(-1)?.id;
            return {
                ...current,
                oxen: current.oxen.slice(0, -1),
                wagons: current.wagons.map((w) => ({
                    ...w,
                    oxIds: w.oxIds.filter((ox) => ox !== removed),
                })),
            };
        });
    return (
        <main className="hex-game kit-frame alkiopolis">
            <header className="hex-header">
                <div className="hex-brand">
                    <span>WORLD OF HEX · ПАЛЛАДИЯ</span>
                    <strong>Алкиополис</strong>
                </div>
                <span>Подготовка экспедиции</span>
            </header>
            {!assembling ? (
                <section className="alk-city">
                    <img
                        className="alk-panorama"
                        src="/alkiopolis.png"
                        alt="Панорама Алкиополиса"
                    />
                    <div className="alk-intro">
                        <h1>У ворот Алкиополиса</h1>
                        <p>
                            Полис на периферии Палладии снаряжает экспедиции у
                            Некрополиса. На агоре торгуют сырьём, в ремесленных
                            дворах работают косторезы и кожевники. Отсюда
                            начнётся путь вашего каравана к новому хутору.
                        </p>
                        <KitButton primary onClick={() => setAssembling(true)}>
                            Собрать караван
                        </KitButton>
                        <WorldMapButton />
                        <a
                            href="https://docs.google.com/document/d/1vDQNRSlP2C5OXHNjTS0rjdS9Jt8oP7O1z1X0jFmIj40/edit"
                            target="_blank"
                            rel="noreferrer"
                        >
                            О полисе
                        </a>
                    </div>
                </section>
            ) : (
                <section className="alk-preparation">
                    <div className="alk-heading">
                        <h1>Собрать караван</h1>
                        <KitButton onClick={() => setAssembling(false)}>
                            Посмотреть город
                        </KitButton>
                    </div>
                    <h2>Первый караван</h2>
                    <p>
                        Все семьи уже внесли сбережения в общий бюджет.
                        Выберите, кто отправится в первый рейс.
                    </p>
                    <div className="alk-families">
                        {families.rows.map((f) => (
                            <article key={f.id}>
                                <strong>
                                    {f.name} · разовый вклад $
                                    {money.format(familyContribution(f))}
                                </strong>
                                <p>
                                    {f.portrait?.wealth} ·{" "}
                                    {
                                        available.residents.filter(
                                            (r) => r.householdId === f.id,
                                        ).length
                                    }{" "}
                                    человек
                                </p>
                                <p>{f.portrait?.summary}</p>
                                <details>
                                    <summary>История и состав семьи</summary>
                                    <p>{f.portrait?.history}</p>
                                    <ul>
                                        {available.residents
                                            .filter(
                                                (r) => r.householdId === f.id,
                                            )
                                            .map((r) => (
                                                <li key={r.id}>
                                                    <strong>
                                                        {r.name}, {r.age} лет
                                                    </strong>{" "}
                                                    — {r.relationship};{" "}
                                                    {r.occupation}.
                                                </li>
                                            ))}
                                    </ul>
                                </details>

                                <div>
                                    <label>
                                        <input
                                            type="checkbox"
                                            checked={passengers.includes(f.id)}
                                            onChange={(e) =>
                                                setPassengers((ids) =>
                                                    e.target.checked
                                                        ? [...ids, f.id]
                                                        : ids.filter(
                                                              (id) =>
                                                                  id !== f.id,
                                                          ),
                                                )
                                            }
                                        />{" "}
                                        В первом караване
                                    </label>
                                </div>
                            </article>
                        ))}
                    </div>
                    <PageControls {...families} />
                    <h2>Общий заказ</h2>
                    <p>
                        Стартовый капитал:{" "}
                        <strong>${money.format(quote.capital)}</strong>. Вклад
                        остающихся в городе включён.
                    </p>
                    <table className="alk-order">
                        <thead>
                            <tr>
                                <th>Предложение</th>
                                <th>Цена</th>
                                <th>Количество</th>
                                <th>Стоимость</th>
                            </tr>
                        </thead>
                        <tbody>
                            {quote.lines.map((line) => (
                                <tr key={line.id}>
                                    <td>{line.name}</td>
                                    <td>
                                        ${money.format(line.price)} /{" "}
                                        {line.unit}
                                    </td>
                                    <td>
                                        {line.id === "grain" ? (
                                            `${format(order.grainKg)} кг`
                                        ) : (
                                            <>
                                                <KitButton
                                                    disabled={!line.quantity}
                                                    onClick={() =>
                                                        changeQuantity(
                                                            line.id,
                                                            -1,
                                                        )
                                                    }
                                                >
                                                    −
                                                </KitButton>{" "}
                                                {line.quantity}{" "}
                                                <KitButton
                                                    disabled={
                                                        quote.remaining <
                                                        line.price
                                                    }
                                                    onClick={() =>
                                                        changeQuantity(
                                                            line.id,
                                                            1,
                                                        )
                                                    }
                                                >
                                                    +
                                                </KitButton>
                                            </>
                                        )}
                                    </td>
                                    <td>${money.format(line.cost)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <label className="alk-cargo">
                        Всё зерно: {format(order.grainKg)} кг
                        <input
                            aria-label="Всё зерно, кг"
                            type="range"
                            min={0}
                            max={Math.max(grainBudgetKg, order.grainKg)}
                            step={GRAIN_PURCHASE_STEP_KG}
                            value={order.grainKg}
                            onChange={(e) =>
                                setOrder((o) => ({
                                    ...o,
                                    grainKg: Math.min(
                                        grainBudgetKg,
                                        Number(e.target.value),
                                    ),
                                }))
                            }
                        />
                    </label>
                    <p>
                        Можно докупить:{" "}
                        {format(Math.max(0, grainBudgetKg - order.grainKg))} кг.
                        Обязательный резерв еды на полгода и семян:{" "}
                        <strong>{format(requiredKg)} кг</strong> (оплачивается).
                        Людей в рейсе: {preview?.residents.length ?? 0}.
                    </p>
                    <p>
                        Итого: <strong>${money.format(quote.total)}</strong> ·
                        Остаток:{" "}
                        <strong>${money.format(quote.remaining)}</strong>
                    </p>
                    <h2>Фактический обоз</h2>
                    <p>
                        Куплено: {order.wagons.length} повозок,{" "}
                        {order.oxen.length} быков. Каждой повозке нужны два
                        быка. Груз: {format(order.grainKg)} кг · Вместимость:{" "}
                        {format(quote.capacityKg)} кг · Свободно:{" "}
                        {format(quote.capacityKg - order.grainKg)} кг.
                    </p>
                    {order.wagons.map((w, i) => (
                        <div className="alk-harness" key={w.id}>
                            <strong>
                                Повозка {i + 1} · {format(WAGON_PAYLOAD_KG)} кг
                            </strong>
                            {[0, 1].map((slot) => (
                                <label key={slot}>
                                    {" "}
                                    Бык {slot + 1}{" "}
                                    <select
                                        aria-label={`Повозка ${i + 1}, бык ${slot + 1}`}
                                        value={w.oxIds[slot] ?? ""}
                                        onChange={(e) => {
                                            const id = e.target.value;
                                            setOrder((o) => ({
                                                ...o,
                                                wagons: o.wagons.map((v) =>
                                                    v.id === w.id
                                                        ? {
                                                              ...v,
                                                              oxIds: [
                                                                  slot === 0
                                                                      ? id
                                                                      : (v
                                                                            .oxIds[0] ??
                                                                        ""),
                                                                  slot === 1
                                                                      ? id
                                                                      : (v
                                                                            .oxIds[1] ??
                                                                        ""),
                                                              ],
                                                          }
                                                        : v,
                                                ),
                                            }));
                                        }}
                                    >
                                        <option value="">Не назначен</option>
                                        {order.oxen.map((ox, n) => (
                                            <option
                                                key={ox.id}
                                                value={ox.id}
                                                disabled={order.wagons.some(
                                                    (v) =>
                                                        v.oxIds.some(
                                                            (id, s) =>
                                                                id === ox.id &&
                                                                (v.id !==
                                                                    w.id ||
                                                                    s !== slot),
                                                        ),
                                                )}
                                            >
                                                Бык {n + 1}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            ))}
                        </div>
                    ))}
                    <div role="status">
                        {quote.errors.map((error) => (
                            <p key={error}>{error}</p>
                        ))}
                    </div>
                    <div className="alk-route">
                        <label>
                            Место основания{" "}
                            <select
                                aria-label="Место основания"
                                value={targetId}
                                onChange={(e) => setTargetId(e.target.value)}
                            >
                                <option value="">Выберите цель</option>
                                {worldTargets.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.name}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <WorldMapButton
                            targetId={targetId}
                            onTarget={setTargetId}
                            route={forecast.route}
                        />
                        <p role="status">
                            {forecast.route
                                ? `${(forecast.route.meters / 1000).toFixed(1)} км · ${forecast.route.days.toFixed(2)} суток (сумма участков)`
                                : forecast.error}
                        </p>
                        <small>
                            Допущения прототипа: 1 пиксель = 75 м; обоз
                            ограничен Move 2 и скоростью пеших участников.
                            Загрузка обоза: до −25% скорости при полной загрузке
                            (допущение). Ясная погода; отдых включён. Горы ×0.2,
                            холмы и лес ×0.5. Переправы только по мостам
                            Алкиополиса.
                        </small>
                    </div>
                    <KitButton
                        primary
                        disabled={!!quote.errors.length || !forecast.route}
                        onClick={() =>
                            setCommand({
                                type: "new-game",
                                seed,
                                selection: {
                                    householdIds: passengers,
                                    grainKg: order.grainKg,
                                    order,
                                    worldRoute: forecast.route ?? undefined,
                                },
                            })
                        }
                    >
                        Отправиться
                    </KitButton>
                </section>
            )}
        </main>
    );
}
