"use client";
import { useEffect, useRef, useState } from "react";
import { PREGENERATED_FIGHTERS } from "@wohex/domain-data/rps/characters";
import { attackWeapon } from "@wohex/domain-data/rps/combat";
import { getEquipmentItem } from "@wohex/domain-data/rps/equipment";
import {
    cardDefinition,
    defaultAttack,
    equipmentDefense,
    heldEquipment,
} from "../../src/cards";
import { availability, drawableWeapons } from "../../src/duel";
import { equipmentContext, equipmentVerbs } from "../../src/equipment-actions";
import {
    ITEM_LABELS,
    defenseLabel,
    weaponDamageLabel,
} from "../../src/presentation";
import {
    applyRealtimeControl,
    cancelRealtimeAttack,
    createRealtime,
    editQueue,
    enqueue,
    queueAvailability,
    queuedCost,
    realtimeCard,
    SEGMENT_MS,
    type DrawInterval,
    type RealtimeBattle,
    type RealtimeControl,
} from "../../src/realtime";
import { advanceSoloRealtime, planOpponent } from "../../src/realtime-opponent";
import {
    availableStackCard,
    realtimeHandStacks,
    type HandStack,
} from "../../src/realtime-hand";
import type { DuelAction, HandCard } from "../../src/types";
import Battlefield from "./battlefield";
import { ActionGlyph } from "./action-glyph";
import { realtimeActionCue } from "../../src/realtime-presentation";
import "./realtime.css";
import "./battlefield.css";

const HAND_PAGE_SIZE = 6;

function cardTitle(card: HandCard): string {
    return card.itemId
        ? (ITEM_LABELS[card.itemId] ?? getEquipmentItem(card.itemId).name)
        : cardDefinition(card.definitionId).name;
}

interface ActionButtonProps {
    battle: RealtimeBattle;
    action: DuelAction;
    label: string;
    schedule: (action: DuelAction) => void;
}
function ActionButton({ battle, action, label, schedule }: ActionButtonProps) {
    const status = queueAvailability(battle, 0, action);
    const cost = queuedCost(battle, 0, action);
    const waiting = status.allowed && cost > battle.duel.players[0].ap;
    return (
        <div className="solo-action">
            <button
                disabled={!status.allowed}
                title={
                    status.reason ??
                    (waiting ? "Встанет в очередь до восстановления ОД" : label)
                }
                onClick={() => schedule(action)}
            >
                <ActionGlyph pose={realtimeActionCue(battle, 0, action).pose} />
                <span>{label}</span>
                <b>{cost} ОД</b>
            </button>
            {(!status.allowed || waiting) && (
                <small>{status.reason ?? "Ожидание ОД"}</small>
            )}
        </div>
    );
}

interface HandCardProps {
    battle: RealtimeBattle;
    stack: HandStack;
    schedule: (action: DuelAction) => void;
}
function PlayerCard({ battle, stack, schedule }: HandCardProps) {
    const card = availableStackCard(battle, stack);
    const [choosing, setChoosing] = useState(false);
    const player = battle.duel.players[0];
    const status = realtimeCard(battle, 0, card);
    const item = card.itemId ? getEquipmentItem(card.itemId) : null;
    const weapon =
        item &&
        (item.kind === "weapon" || (item.kind === "shield" && item.bash))
            ? attackWeapon(item)
            : null;
    const held = heldEquipment(player.combatant).find(
        (entry) => entry.itemId === card.itemId,
    );
    const defense = held ? equipmentDefense(held) : null;
    const firearm = equipmentContext(player, card.instanceId);
    const definition =
        card.definitionId !== "equipment"
            ? cardDefinition(card.definitionId)
            : null;
    const button = (action: DuelAction, label: string) => (
        <ActionButton
            key={label}
            battle={battle}
            action={action}
            label={label}
            schedule={schedule}
        />
    );
    return (
        <article
            className={`solo-card ${item ? "solo-equipment" : "solo-stratagem"} ${!status.allowed ? "solo-unavailable" : ""}`}
        >
            {stack.cards.length > 1 && (
                <b
                    className="solo-stack-count"
                    title={`Доступно ${stack.cards.filter((copy) => realtimeCard(battle, 0, copy).allowed).length} из ${stack.cards.length}`}
                    aria-label={`Копий в руке: ${stack.cards.length}`}
                >
                    ×{stack.cards.length}
                </b>
            )}
            <small>
                {item ? "ЭКИПИРОВКА" : "СТРАТАГЕМА"}
                {definition && definition.fp > 0
                    ? ` · ${definition.fp} FP`
                    : ""}
            </small>
            <h3
                title={
                    definition?.description ??
                    (defense
                        ? defenseLabel(player.combatant, defense, card.itemId)
                        : undefined)
                }
            >
                <ActionGlyph
                    pose={
                        item?.kind === "shield"
                            ? "shield-block"
                            : weapon
                              ? "sword-attack"
                              : realtimeActionCue(battle, 0, {
                                    type: "card",
                                    instanceId: card.instanceId,
                                }).pose
                    }
                />
                <span>{cardTitle(card)}</span>
            </h3>
            {weapon && (
                <p className="solo-card-value">
                    {weaponDamageLabel(
                        player.combatant,
                        weapon,
                        defaultAttack(weapon),
                    )}
                </p>
            )}
            {defense && (
                <p>
                    {defenseLabel(player.combatant, defense, card.itemId)} ·{" "}
                    {defense === "block" ? "блок" : "парирование"}
                </p>
            )}
            {definition && (
                <p
                    className="solo-card-description"
                    title={definition.description}
                >
                    {definition.description}
                </p>
            )}
            {item?.tags.includes("heavy") && (
                <p>Тяжёлое · не парируется · восстановление 10 с</p>
            )}
            {firearm && (
                <p>
                    {card.loaded ? "Заряжено" : "Разряжено"}
                    {card.aimed ? " · прицелено" : ""}
                </p>
            )}
            <div className="solo-card-actions">
                {!status.allowed ? (
                    <p className="solo-card-status">{status.reason}</p>
                ) : definition?.effect === "replace" ? (
                    <>
                        <button
                            disabled={
                                !player.deck.length ||
                                battle.duel.winner !== null
                            }
                            onClick={() => setChoosing(!choosing)}
                        >
                            {choosing
                                ? "Закрыть выбор"
                                : "Выбрать из верхних 4"}
                        </button>
                        {choosing && (
                            <div className="solo-choices">
                                {player.deck.slice(0, 4).map((choice) => (
                                    <ActionButton
                                        key={choice.instanceId}
                                        battle={battle}
                                        action={{
                                            type: "card",
                                            instanceId: card.instanceId,
                                            choiceId: choice.instanceId,
                                        }}
                                        label={cardTitle(choice)}
                                        schedule={schedule}
                                    />
                                ))}
                            </div>
                        )}
                    </>
                ) : firearm ? (
                    equipmentVerbs(firearm.entry).map((verb) =>
                        button(
                            {
                                type: "equipment",
                                instanceId: card.instanceId,
                                verb,
                            },
                            {
                                fire: "Выстрел",
                                aim: "Прицелиться",
                                bayonet: "Штык",
                            }[verb],
                        ),
                    )
                ) : (
                    <>
                        {weapon &&
                            card.definitionId === "equipment" &&
                            button(
                                {
                                    type: "attack",
                                    mode: defaultAttack(weapon),
                                    weaponId: card.itemId,
                                    instanceId: card.instanceId,
                                },
                                "Атаковать",
                            )}
                        {defense &&
                            card.definitionId === "equipment" &&
                            button(
                                {
                                    type: "guard",
                                    defense,
                                    source: card.itemId,
                                    instanceId: card.instanceId,
                                },
                                defense === "block"
                                    ? "Подготовить блок"
                                    : "Парировать",
                            )}
                        {definition &&
                            button(
                                { type: "card", instanceId: card.instanceId },
                                "Сыграть",
                            )}
                    </>
                )}
            </div>
        </article>
    );
}

export default function RealtimePage() {
    const [fighters, setFighters] = useState<[string, string]>([
        "fighter-01",
        "fighter-07",
    ]);
    const [drawInterval, setDrawInterval] = useState<DrawInterval>(20);
    const [seed, setSeed] = useState(43117);
    const [battle, setBattle] = useState<RealtimeBattle | null>(null);
    const [paused, setPaused] = useState(false);
    const [handPage, setHandPage] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const start = useRef(0);
    const resumeElapsed = useRef(0);
    resumeElapsed.current = battle?.elapsed ?? 0;
    const running = battle !== null && battle.duel.winner === null && !paused;
    useEffect(() => {
        if (!running) return;
        start.current = performance.now() - resumeElapsed.current;
        const interval = setInterval(
            () =>
                setBattle((previous) =>
                    previous
                        ? advanceSoloRealtime(
                              previous,
                              performance.now() - start.current,
                          )
                        : null,
                ),
            100,
        );
        return () => clearInterval(interval);
    }, [running]);
    const update = (operation: (current: RealtimeBattle) => RealtimeBattle) => {
        if (!battle) return;
        try {
            setBattle(operation(battle));
            setError(null);
        } catch (failure) {
            setError(
                failure instanceof Error ? failure.message : String(failure),
            );
        }
    };
    const schedule = (action: DuelAction) =>
        update((current) => enqueue(current, 0, action));
    const control = (action: RealtimeControl) =>
        update((current) => applyRealtimeControl(current, 0, action));
    const begin = () => {
        try {
            setBattle(
                planOpponent(
                    createRealtime(
                        { fighterIds: fighters, positions: [2, 2], seed },
                        drawInterval,
                    ),
                ),
            );
            setPaused(false);
            setHandPage(0);
            setError(null);
        } catch (failure) {
            setError(
                failure instanceof Error ? failure.message : String(failure),
            );
        }
    };
    const player = battle?.duel.players[0];
    const enemy = battle?.duel.players[1];
    const finished = battle !== null && battle.duel.winner !== null;
    const handStacks = realtimeHandStacks(player?.hand ?? []);
    const handPages = Math.max(
        1,
        Math.ceil(handStacks.length / HAND_PAGE_SIZE),
    );
    const visibleHandPage = Math.min(handPage, handPages - 1);
    return (
        <main className="app-shell solo-shell">
            <header className="solo-header">
                <a className="brand" href="/">
                    WORLD OF HEX
                </a>
                <span>Карточная дуэль · realtime</span>
            </header>
            {error && (
                <p className="solo-error" role="alert">
                    {error}
                </p>
            )}
            {!battle || !player || !enemy ? (
                <section className="solo-setup">
                    <div>
                        <small>ОДИН БОЕЦ. ВАШИ РЕШЕНИЯ.</small>
                        <h1>
                            Дуэль без
                            <br />
                            смены сторон
                        </h1>
                        <p>
                            Вы управляете своим бойцом. Противник играет сам:
                            сближается, атакует и защищается по тем же правилам.
                        </p>
                        <div className="solo-howto">
                            <b>Карта → очередь → действие</b>
                            <p>
                                Действия исполняются раз в секунду. Через каждые
                                10 секунд разрешаются подготовленные атаки и
                                восстанавливаются 2 ОД. Подготовьте защиту до
                                удара.
                            </p>
                            <p>
                                Пауза позволяет спокойно разобрать карты и
                                составить очередь.
                            </p>
                        </div>
                    </div>
                    <div className="solo-setup-form">
                        <h2>Выберите соперников</h2>
                        {([0, 1] as const).map((side) => (
                            <label key={side}>
                                {side === 0 ? "Ваш боец" : "Противник · бот"}
                                <select
                                    value={fighters[side]}
                                    onChange={(event) =>
                                        setFighters((previous) =>
                                            side === 0
                                                ? [
                                                      event.target.value,
                                                      previous[1],
                                                  ]
                                                : [
                                                      previous[0],
                                                      event.target.value,
                                                  ],
                                        )
                                    }
                                >
                                    {PREGENERATED_FIGHTERS.map((fighter) => (
                                        <option
                                            key={fighter.id}
                                            value={fighter.id}
                                            disabled={
                                                fighter.id ===
                                                fighters[1 - side]
                                            }
                                        >
                                            {fighter.name} · {fighter.lens.name}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        ))}
                        <details>
                            <summary>Настройки боя</summary>
                            <label>
                                Добор карты
                                <select
                                    value={drawInterval}
                                    onChange={(event) =>
                                        setDrawInterval(
                                            Number(
                                                event.target.value,
                                            ) as DrawInterval,
                                        )
                                    }
                                >
                                    {[10, 20, 30].map((seconds) => (
                                        <option key={seconds} value={seconds}>
                                            Каждые {seconds} секунд
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label>
                                Seed
                                <input
                                    type="number"
                                    value={seed}
                                    onChange={(event) =>
                                        setSeed(Number(event.target.value))
                                    }
                                />
                            </label>
                        </details>
                        <button
                            className="solo-primary"
                            disabled={fighters[0] === fighters[1]}
                            onClick={begin}
                        >
                            Начать дуэль
                        </button>
                        <small>
                            Бот использует свои карты и ОД. Управлять им не
                            нужно.
                        </small>
                    </div>
                </section>
            ) : (
                <>
                    <div className="solo-clock">
                        <div>
                            <small>
                                {finished
                                    ? "БОЙ ЗАВЕРШЁН"
                                    : paused
                                      ? "ПАУЗА · МОЖНО ПЛАНИРОВАТЬ"
                                      : "ДО РАЗРЕШЕНИЯ АТАК И +2 ОД"}
                            </small>
                            <strong>
                                {finished
                                    ? battle.duel.winner === 0
                                        ? "Вы победили"
                                        : "Вы проиграли"
                                    : `${Math.ceil((battle.nextSegment - battle.elapsed) / 1000)} с`}
                            </strong>
                        </div>
                        <progress
                            aria-label="До разрешения атак"
                            max={SEGMENT_MS}
                            value={
                                SEGMENT_MS -
                                (battle.nextSegment - battle.elapsed)
                            }
                        />
                        <span>
                            Добор через{" "}
                            {Math.ceil(
                                (battle.nextDraw - battle.elapsed) / 1000,
                            )}{" "}
                            с
                        </span>
                        {!finished && (
                            <button onClick={() => setPaused(!paused)}>
                                {paused ? "Продолжить" : "Пауза"}
                            </button>
                        )}
                        <button
                            onClick={() => {
                                setBattle(null);
                                setError(null);
                            }}
                        >
                            Новый бой
                        </button>
                    </div>
                    <Battlefield
                        battle={battle}
                        paused={paused}
                        onCancelQueued={(id) =>
                            update((current) => editQueue(current, 0, id, 0))
                        }
                        onCancelAttack={(id) =>
                            update((current) =>
                                cancelRealtimeAttack(current, 0, id),
                            )
                        }
                        onReleaseDefense={(id) =>
                            control({ type: "release-defense", defenseId: id })
                        }
                        defenseControls={
                            <section className="solo-panel">
                                <h2>
                                    Ваша защита{" "}
                                    <small>{player.defenses.length}</small>
                                </h2>
                                {!player.defenses.length && (
                                    <p>
                                        Защита не подготовлена. Блок,
                                        парирование и уклонение добавляются в
                                        очередь.
                                    </p>
                                )}
                                {player.defenses.map((defense) => (
                                    <div
                                        className="solo-defense"
                                        key={defense.id}
                                    >
                                        <b>
                                            {defense.defense === "dodge"
                                                ? "Уклонение"
                                                : (ITEM_LABELS[
                                                      defense.source
                                                  ] ?? defense.source)}
                                            {defense.maximum
                                                ? " · максимум"
                                                : ""}
                                        </b>
                                        <span>
                                            {defenseLabel(
                                                player.combatant,
                                                defense.defense,
                                                defense.source,
                                            )}
                                        </span>
                                        <select
                                            aria-label="Назначение защиты"
                                            value={defense.attackId ?? ""}
                                            disabled={
                                                finished ||
                                                !availability(
                                                    {
                                                        ...battle.duel,
                                                        active: 0,
                                                    },
                                                    {
                                                        type: "assign-defense",
                                                        defenseId: defense.id,
                                                    },
                                                ).allowed
                                            }
                                            onChange={(event) =>
                                                control({
                                                    type: "assign-defense",
                                                    defenseId: defense.id,
                                                    attackId:
                                                        event.target.value ||
                                                        undefined,
                                                })
                                            }
                                        >
                                            <option value="">
                                                Следующая подходящая атака
                                            </option>
                                            {enemy.attacks.map((attack) => (
                                                <option
                                                    key={attack.id}
                                                    value={attack.id}
                                                    disabled={
                                                        !availability(
                                                            {
                                                                ...battle.duel,
                                                                active: 0,
                                                            },
                                                            {
                                                                type: "assign-defense",
                                                                defenseId:
                                                                    defense.id,
                                                                attackId:
                                                                    attack.id,
                                                            },
                                                        ).allowed
                                                    }
                                                >
                                                    {ITEM_LABELS[
                                                        attack.weapon.id
                                                    ] ??
                                                        attack.weapon.name}{" "}
                                                    · {attack.id}
                                                </option>
                                            ))}
                                        </select>
                                        <button
                                            disabled={finished}
                                            onClick={() =>
                                                control({
                                                    type: "release-defense",
                                                    defenseId: defense.id,
                                                })
                                            }
                                        >
                                            Снять защиту
                                        </button>
                                    </div>
                                ))}
                            </section>
                        }
                    />
                    <div className="solo-workspace">
                        <section className="solo-player">
                            <div className="solo-section-title">
                                <h2>
                                    Ваша рука{" "}
                                    <small>{player.hand.length} карт</small>
                                </h2>
                                <span>
                                    Колода {player.deck.length} · сброс{" "}
                                    {player.discard.length} · израсходовано{" "}
                                    {player.spent.length}
                                </span>
                                {handPages > 1 && (
                                    <div className="solo-hand-pages">
                                        <button
                                            aria-label="Предыдущие карты"
                                            disabled={visibleHandPage === 0}
                                            onClick={() =>
                                                setHandPage(visibleHandPage - 1)
                                            }
                                        >
                                            ←
                                        </button>
                                        <small>
                                            {visibleHandPage + 1} / {handPages}
                                        </small>
                                        <button
                                            aria-label="Следующие карты"
                                            disabled={
                                                visibleHandPage ===
                                                handPages - 1
                                            }
                                            onClick={() =>
                                                setHandPage(visibleHandPage + 1)
                                            }
                                        >
                                            →
                                        </button>
                                    </div>
                                )}
                            </div>
                            <p className="solo-hint">
                                Нажмите действие на карте, чтобы добавить его в
                                очередь. Оружием можно атаковать или защищаться.
                            </p>
                            <div className="solo-basic">
                                {player.combatant.state.prone && (
                                    <ActionButton
                                        battle={battle}
                                        action={{ type: "stand" }}
                                        label="Встать"
                                        schedule={schedule}
                                    />
                                )}
                                <ActionButton
                                    battle={battle}
                                    action={{
                                        type: "move",
                                        direction: "advance",
                                    }}
                                    label="Подойти"
                                    schedule={schedule}
                                />
                                <ActionButton
                                    battle={battle}
                                    action={{
                                        type: "move",
                                        direction: "retreat",
                                    }}
                                    label="Отойти"
                                    schedule={schedule}
                                />
                                <ActionButton
                                    battle={battle}
                                    action={{ type: "guard", defense: "dodge" }}
                                    label="Уклонение"
                                    schedule={schedule}
                                />
                            </div>
                            <div className="solo-hand">
                                {handStacks
                                    .slice(
                                        visibleHandPage * HAND_PAGE_SIZE,
                                        (visibleHandPage + 1) * HAND_PAGE_SIZE,
                                    )
                                    .map((stack) => (
                                        <PlayerCard
                                            key={stack.id}
                                            battle={battle}
                                            stack={stack}
                                            schedule={schedule}
                                        />
                                    ))}
                            </div>
                            {!!drawableWeapons(player).length && (
                                <details className="solo-reserve">
                                    <summary>Взять оружие из колоды</summary>
                                    <div className="solo-basic">
                                        {Array.from(
                                            new Set(
                                                drawableWeapons(player).map(
                                                    (card) => card.itemId,
                                                ),
                                            ),
                                        ).map((itemId) => {
                                            const card = drawableWeapons(
                                                player,
                                            ).find(
                                                (card) =>
                                                    card.itemId === itemId,
                                            )!;
                                            return (
                                                <ActionButton
                                                    key={itemId}
                                                    battle={battle}
                                                    action={{
                                                        type: "take-weapon",
                                                        instanceId:
                                                            card.instanceId,
                                                    }}
                                                    label={cardTitle(card)}
                                                    schedule={schedule}
                                                />
                                            );
                                        })}
                                    </div>
                                </details>
                            )}
                        </section>
                    </div>
                    <details className="solo-history">
                        <summary>
                            Журнал боя · {Math.floor(battle.elapsed / 1000)} с
                        </summary>
                        <div>
                            {battle.duel.log
                                .slice()
                                .reverse()
                                .map((line, index) => (
                                    <p key={index}>{line}</p>
                                ))}
                        </div>
                    </details>
                </>
            )}
        </main>
    );
}
