import Tooltip from "@mui/material/Tooltip";
import { defenseLabel, weaponDamageLabel } from "../../src/presentation";
import {
    preparedAttackCue,
    realtimeActionCue,
    type CombatPose,
} from "../../src/realtime-presentation";
import {
    queuedCost,
    realtimeActionLanes,
    waitingReason,
    type RealtimeBattle,
} from "../../src/realtime";
import type { Side } from "../../src/types";
import { ActionGlyph } from "./action-glyph";

export interface StatusRowCallbacks {
    onCancelQueued: (id: number) => void;
    onCancelAttack: (id: string) => void;
    onReleaseDefense: (id: string) => void;
}
interface StatusRowProps extends StatusRowCallbacks {
    battle: RealtimeBattle;
    side: Side;
    seconds: number;
}
interface StatusIcon {
    id: string;
    pose: CombatPose;
    label: string;
    detail: string;
    badge: string;
    kind: "attack" | "defense" | "queued";
    defensive: boolean;
    cancel: () => void;
}

export default function StatusRow({
    battle,
    side,
    seconds,
    onCancelQueued,
    onCancelAttack,
    onReleaseDefense,
}: StatusRowProps) {
    const player = battle.duel.players[side];
    const finished = battle.duel.winner !== null;
    const icons: StatusIcon[] = [
        ...player.attacks.map((attack): StatusIcon => {
            const cue = preparedAttackCue(attack);
            return {
                id: attack.id,
                ...cue,
                kind: "attack",
                defensive: false,
                detail: `Подготовлено · ${weaponDamageLabel(attack.attacker, attack.weapon, attack.mode, attack.maximum)} · попадание через ${seconds} с`,
                badge: `${seconds}с`,
                cancel: () => onCancelAttack(attack.id),
            };
        }),
        ...player.defenses.map(
            (defense): StatusIcon => ({
                id: defense.id,
                pose:
                    defense.defense === "block"
                        ? "shield-block"
                        : defense.defense === "parry"
                          ? "sword-block"
                          : "dodge",
                label:
                    defense.defense === "block"
                        ? "Блок щитом"
                        : defense.defense === "parry"
                          ? "Блок оружием"
                          : "Уклонение",
                detail: `Защита готова · ${defenseLabel(player.combatant, defense.defense, defense.source)}${defense.maximum ? " · максимум" : ""}`,
                badge: "✓",
                kind: "defense",
                defensive: true,
                cancel: () => onReleaseDefense(defense.id),
            }),
        ),
        ...battle.queues[side].flatMap((entry, index) => {
            const lanes = realtimeActionLanes(battle, side, entry.action);
            const cue = realtimeActionCue(battle, side, entry.action);
            return lanes.map(
                (lane): StatusIcon => ({
                    id: `queued:${entry.id}:${lane}`,
                    ...cue,
                    ...(lanes.length > 1 && lane === "defense"
                        ? {
                              pose: "shield-block" as const,
                              label: "Блок щитом · таранный удар",
                          }
                        : {}),
                    kind: "queued",
                    defensive: lane === "defense",
                    badge: `${index + 1}`,
                    detail: `Очередь №${index + 1} · ${queuedCost(battle, side, entry.action)} ОД${index === 0 ? ` · ${waitingReason(battle, side) ?? `исполнение через ${Math.ceil((battle.nextExecution - battle.elapsed) / 1000)} с`}` : ""}`,
                    cancel: () => onCancelQueued(entry.id),
                }),
            );
        }),
    ];
    return (
        <section
            className={`bf-actor-actions bf-status-${side}`}
            aria-label={side === 0 ? "Ваши действия" : "Действия противника"}
        >
            {([false, true] as const).map((defensive) => (
                <div
                    className="bf-action-row"
                    key={String(defensive)}
                    aria-label={`${defensive ? "Защиты" : "Атаки"} ${side === 0 ? "вашего бойца" : "противника"}`}
                >
                    {icons
                        .filter((icon) => icon.defensive === defensive)
                        .map((icon) => (
                            <Tooltip
                                describeChild
                                key={icon.id}
                                arrow
                                placement="top"
                                enterDelay={0}
                                title={
                                    <div className="bf-action-tooltip">
                                        <b>{icon.label}</b>
                                        <span>{icon.detail}</span>
                                        {side === 0 && !finished && (
                                            <small>
                                                Нажмите, чтобы отменить
                                                {icon.kind !== "queued"
                                                    ? " · потраченные ОД не возвращаются"
                                                    : ""}
                                            </small>
                                        )}
                                    </div>
                                }
                            >
                                <button
                                    className={`bf-status-icon bf-status-icon-${icon.kind}`}
                                    aria-label={`${side === 0 ? "Отменить: " : ""}${icon.label}`}
                                    aria-disabled={side === 1 || finished}
                                    onClick={() => {
                                        if (side === 0 && !finished)
                                            icon.cancel();
                                    }}
                                >
                                    <ActionGlyph pose={icon.pose} />
                                    <small>{icon.badge}</small>
                                </button>
                            </Tooltip>
                        ))}
                    {!icons.some((icon) => icon.defensive === defensive) && (
                        <span className="bf-action-empty">—</span>
                    )}
                </div>
            ))}
        </section>
    );
}
