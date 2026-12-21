import { getEquipmentItem } from "@wohex/domain-data/rps/equipment";
import { cardDefinition } from "./cards";
import { ITEM_LABELS } from "./presentation";
import type { RealtimeBattle } from "./realtime";
import type { DuelAction, PreparedAttack, Side } from "./types";

export type CombatPose =
    | "idle"
    | "sword-attack"
    | "shield-attack"
    | "sword-block"
    | "shield-block"
    | "move"
    | "dodge";
export interface ActionCue {
    label: string;
    pose: CombatPose;
}

function attackCue(source: string, shield: boolean, thrown = false): ActionCue {
    return {
        label: `${thrown ? "Бросок" : shield ? "Удар щитом" : "Удар"} · ${ITEM_LABELS[source] ?? getEquipmentItem(source).name}`,
        pose: shield ? "shield-attack" : "sword-attack",
    };
}

export function preparedAttackCue(attack: PreparedAttack): ActionCue {
    const shield = attack.weapon.tags.includes("shield");
    const verb =
        attack.mode === "throw" ? "Бросок" : shield ? "Удар щитом" : "Удар";
    return {
        label: `${verb} · ${ITEM_LABELS[attack.weapon.id] ?? attack.weapon.name}`,
        pose: shield ? "shield-attack" : "sword-attack",
    };
}

export function realtimeActionCue(
    battle: RealtimeBattle,
    side: Side,
    action: DuelAction,
): ActionCue {
    if (action.type === "move")
        return {
            label: action.direction === "advance" ? "Подойти" : "Отойти",
            pose: "move",
        };
    if (action.type === "stand") return { label: "Встать", pose: "move" };
    if (action.type === "guard")
        return {
            label:
                action.defense === "dodge"
                    ? "Уклонение"
                    : action.defense === "block"
                      ? "Блок щитом"
                      : "Блок оружием",
            pose:
                action.defense === "dodge"
                    ? "dodge"
                    : action.defense === "block"
                      ? "shield-block"
                      : "sword-block",
        };
    if (action.type === "attack" && action.weaponId)
        return attackCue(
            action.weaponId,
            getEquipmentItem(action.weaponId).kind === "shield",
            action.mode === "throw",
        );
    if ("instanceId" in action) {
        const player = battle.duel.players[side];
        const card = [
            ...player.hand,
            ...player.deck,
            ...player.discard,
            ...player.spent,
        ].find((card) => card.instanceId === action.instanceId);
        if (action.type === "take-weapon")
            return {
                label: `Взять · ${card?.itemId ? (ITEM_LABELS[card.itemId] ?? getEquipmentItem(card.itemId).name) : "оружие"}`,
                pose: "idle",
            };
        if (action.type === "equipment")
            return {
                label: {
                    fire: "Выстрел",
                    aim: "Прицелиться",
                    bayonet: "Удар штыком",
                }[action.verb],
                pose: action.verb === "aim" ? "idle" : "sword-attack",
            };
        if (card && action.type === "card") {
            const definition = cardDefinition(card.definitionId);
            return {
                label: card.itemId
                    ? `Бросок · ${ITEM_LABELS[card.itemId] ?? getEquipmentItem(card.itemId).name}`
                    : definition.name,
                pose: definition.placeholder
                    ? "idle"
                    : definition.effect === "shield-slam"
                      ? "shield-attack"
                      : definition.effect === "attack"
                        ? "sword-attack"
                        : "idle",
            };
        }
    }
    return { label: "Действие", pose: "idle" };
}

export function combatantCue(battle: RealtimeBattle, side: Side): ActionCue {
    const player = battle.duel.players[side];
    const head = battle.queues[side][0];
    if (head) return realtimeActionCue(battle, side, head.action);
    const attack = player.attacks.at(-1);
    if (attack) return preparedAttackCue(attack);
    const defense = player.defenses.at(-1);
    return defense
        ? realtimeActionCue(battle, side, {
              type: "guard",
              defense: defense.defense,
              source: defense.source,
          })
        : { label: "Ожидает", pose: "idle" };
}
