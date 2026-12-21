import type { ReactNode } from "react";
import { distance, fieldPosition, getFighter } from "../../src/duel";
import { combatantCue, type CombatPose } from "../../src/realtime-presentation";
import { SEGMENT_MS, type RealtimeBattle } from "../../src/realtime";
import type { Side } from "../../src/types";
import { ActionGlyph } from "./action-glyph";
import StatusRow, { type StatusRowCallbacks } from "./status-row";

interface SpriteProps {
    pose: CombatPose;
    side: Side;
    facingLeft: boolean;
    prone: boolean;
}
export function CombatantSprite({
    pose,
    side,
    facingLeft,
    prone,
}: SpriteProps) {
    const sheet =
        pose === "sword-attack" || pose === "shield-attack"
            ? pose
            : pose.endsWith("block") || pose === "dodge"
              ? "guard"
              : "idle";
    const swordTransform =
        pose === "sword-attack"
            ? "translate(64 35) rotate(-55)"
            : pose === "sword-block"
              ? "translate(53 48) rotate(-75)"
              : "translate(72 65) rotate(20)";
    const shieldTransform =
        pose === "shield-attack"
            ? "translate(83 46) rotate(-15) scale(1.15)"
            : pose === "shield-block"
              ? "translate(57 43) scale(1.35)"
              : "translate(35 57) scale(.9)";
    return (
        <svg
            className={`bf-sprite pose-${pose} ${prone ? "bf-prone" : ""}`}
            viewBox="0 0 110 110"
            aria-hidden="true"
            data-pose={pose}
        >
            <g
                transform={
                    facingLeft ? "translate(110 0) scale(-1 1)" : undefined
                }
            >
                {(["body", "pants", "boots", "shirt"] as const).map((layer) => (
                    <svg
                        key={layer}
                        width="110"
                        height="110"
                        viewBox={`${layer === "shirt" ? (side === 0 ? 440 : 330) : 110} 0 110 110`}
                    >
                        <image
                            href={`/combat-sprites/${sheet}/${layer}.png`}
                            width="550"
                            height="110"
                        />
                    </svg>
                ))}
                <g className="bf-sword" transform={swordTransform}>
                    <path
                        d="M0 0 1-31 5-37 9-31 8 0Z"
                        fill="#dbe4e5"
                        stroke="#343d3c"
                        strokeWidth="1.5"
                    />
                    <path d="M4-31 4-2" stroke="#8e9d9d" />
                    <path
                        d="M-4 1h16M4 2v10"
                        stroke="#9a6b2e"
                        strokeWidth="4"
                    />
                </g>
                <g className="bf-shield" transform={shieldTransform}>
                    <path
                        d="M-12-18q12-5 24 0v27q-2 11-12 15Q-10 20-12 9Z"
                        fill={side === 0 ? "#286f68" : "#ae5637"}
                        stroke="#deb770"
                        strokeWidth="2.5"
                    />
                    <path
                        d="M0-17v34M-10 1h20"
                        stroke="#deb770"
                        strokeWidth="2"
                    />
                    <circle cy="1" r="5" fill="#c7aa70" stroke="#715735" />
                </g>
            </g>
        </svg>
    );
}

interface BattlefieldProps extends StatusRowCallbacks {
    battle: RealtimeBattle;
    paused: boolean;
    defenseControls: ReactNode;
}
export default function Battlefield({
    battle,
    paused,
    defenseControls,
    onCancelQueued,
    onCancelAttack,
    onReleaseDefense,
}: BattlefieldProps) {
    const seconds = Math.max(
        0,
        Math.ceil((battle.nextSegment - battle.elapsed) / 1000),
    );
    const finished = battle.duel.winner !== null;
    const incoming = battle.duel.players[1].attacks.length;
    return (
        <section
            className={`battlefield-live ${incoming ? "bf-under-threat" : ""} ${incoming && seconds <= 3 && !paused && !finished ? "bf-urgent" : ""}`}
            aria-label="Поле боя и очереди"
        >
            <header className="bf-heading">
                <b>Дистанция {distance(battle.duel)}</b>
                <span className="bf-impact-clock">
                    {finished
                        ? "Бой завершён"
                        : incoming
                          ? `Входящих ударов: ${incoming} · попадание через ${seconds} с`
                          : `Разрешение атак через ${seconds} с`}
                </span>
                <progress
                    aria-label="Подготовка ударов"
                    max={SEGMENT_MS}
                    value={SEGMENT_MS - (battle.nextSegment - battle.elapsed)}
                />
            </header>
            <div className="bf-stage">
                <div className="bf-grid">
                    {Array.from({ length: 10 }, (_, index) => (
                        <div
                            key={index}
                            className={`bf-cell ${battle.duel.players.some((player, side) => fieldPosition(player, side as Side) === index) ? "bf-occupied" : ""}`}
                        >
                            <small>{index + 1}</small>
                        </div>
                    ))}
                </div>
                {incoming > 0 && (
                    <div
                        className="bf-attack-path"
                        aria-hidden="true"
                        style={{
                            left: `${(Math.min(fieldPosition(battle.duel.players[0], 0), fieldPosition(battle.duel.players[1], 1)) + 0.5) * 10}%`,
                            width: `${distance(battle.duel) * 10}%`,
                        }}
                    >
                        <span>УДАР · {seconds} с</span>
                        <b>
                            {fieldPosition(battle.duel.players[1], 1) >
                            fieldPosition(battle.duel.players[0], 0)
                                ? "←"
                                : "→"}
                        </b>
                    </div>
                )}
                {([0, 1] as const).map((side) => {
                    const player = battle.duel.players[side];
                    const cue = combatantCue(battle, side);
                    const position = fieldPosition(player, side);
                    return (
                        <div
                            className={`bf-actor bf-actor-${side}`}
                            key={side}
                            style={{ left: `${(position + 0.5) * 10}%` }}
                            title={cue.label}
                        >
                            <StatusRow
                                battle={battle}
                                side={side}
                                seconds={seconds}
                                onCancelQueued={onCancelQueued}
                                onCancelAttack={onCancelAttack}
                                onReleaseDefense={onReleaseDefense}
                            />
                            <span className="bf-actor-label">
                                {side === 0 ? "ВЫ" : "БОТ"}
                                <ActionGlyph pose={cue.pose} />
                            </span>
                            <CombatantSprite
                                pose={cue.pose}
                                side={side}
                                facingLeft={
                                    position >
                                    fieldPosition(
                                        battle.duel.players[(1 - side) as Side],
                                        (1 - side) as Side,
                                    )
                                }
                                prone={player.combatant.state.prone}
                            />
                            <div className="bf-actor-ground" />
                        </div>
                    );
                })}
            </div>
            <div className="bf-fighters">
                {([0, 1] as const).map((side) => {
                    const player = battle.duel.players[side];
                    return (
                        <div
                            className={`bf-fighter-summary bf-fighter-${side}`}
                            key={side}
                        >
                            <b>
                                {side === 0 ? "Вы" : "Бот"} ·{" "}
                                {getFighter(player.fighterId).name}
                            </b>
                            <small>
                                HP {player.combatant.state.hp}/
                                {player.combatant.maxHP} · {player.ap} ОД · FP{" "}
                                {player.combatant.state.fp} · броня{" "}
                                {player.armor.current}
                            </small>
                            {side === 0 && (
                                <details className="bf-defense-menu">
                                    <summary>
                                        Защиты ({player.defenses.length})
                                    </summary>
                                    {defenseControls}
                                </details>
                            )}
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
