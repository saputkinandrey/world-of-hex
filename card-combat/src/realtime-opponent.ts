import { attackWeapon } from "@wohex/domain-data/rps/combat";
import { getEquipmentItem } from "@wohex/domain-data/rps/equipment";
import {
    cardDefinition,
    defaultAttack,
    equipmentDefense,
    heldEquipment,
    readyWeapon,
} from "./cards";
import { distance, drawableWeapons } from "./duel";
import { equipmentContext, equipmentVerbs } from "./equipment-actions";
import {
    advanceRealtime,
    editQueue,
    enqueue,
    queueAvailability,
    queuedCost,
    type RealtimeBattle,
} from "./realtime";
import type { DuelAction } from "./types";

export const OPPONENT_SIDE = 1;

// The opponent sees its own hand and the public table; combat stays in the shared model.
export function planOpponent(state: RealtimeBattle): RealtimeBattle {
    if (state.duel.winner !== null) return state;
    let next = state;
    for (const entry of state.queues[OPPONENT_SIDE])
        next = editQueue(next, OPPONENT_SIDE, entry.id, 0);
    const player = next.duel.players[OPPONENT_SIDE];
    const enemy = next.duel.players[0];
    const attacks: DuelAction[] = [];
    const defenses: DuelAction[] = [];
    for (const card of player.hand) {
        if (card.definitionId !== "equipment") {
            const definition = cardDefinition(card.definitionId);
            if (
                !definition.placeholder &&
                ["attack", "shield-slam"].includes(definition.effect)
            )
                attacks.push({ type: "card", instanceId: card.instanceId });
            continue;
        }
        if (!card.itemId) continue;
        const item = getEquipmentItem(card.itemId);
        const firearm = equipmentContext(player, card.instanceId);
        if (firearm) {
            for (const verb of equipmentVerbs(firearm.entry).filter(
                (verb) => verb !== "aim",
            ))
                attacks.push({
                    type: "equipment",
                    instanceId: card.instanceId,
                    verb,
                });
        } else if (
            item.kind === "weapon" ||
            (item.kind === "shield" && item.bash)
        ) {
            attacks.push({
                type: "attack",
                mode: defaultAttack(attackWeapon(item)),
                weaponId: item.id,
                instanceId: card.instanceId,
            });
        }
        const entry = heldEquipment(player.combatant).find(
            (entry) => entry.itemId === card.itemId,
        );
        const defense = entry && equipmentDefense(entry);
        if (defense)
            defenses.push({
                type: "guard",
                defense,
                source: card.itemId,
                instanceId: card.instanceId,
            });
    }
    defenses.sort(
        (a, b) =>
            Number(b.type === "guard" && b.defense === "block") -
            Number(a.type === "guard" && a.defense === "block"),
    );
    defenses.push({ type: "guard", defense: "dodge" });
    const affordable = (action: DuelAction) =>
        queueAvailability(next, OPPONENT_SIDE, action).allowed &&
        queuedCost(next, OPPONENT_SIDE, action) <= player.ap;
    const candidates: DuelAction[] = [];
    if (player.combatant.state.prone) candidates.push({ type: "stand" });
    if (enemy.attacks.length > player.defenses.length)
        candidates.push(...defenses);
    candidates.push(...attacks);
    const weapon = readyWeapon(player.combatant)?.item;
    const reach = weapon?.kind === "weapon" ? weapon.reach : [1];
    const currentDistance = distance(next.duel);
    if (!reach.includes(currentDistance))
        candidates.push({
            type: "move",
            direction:
                currentDistance < Math.min(...reach) ? "retreat" : "advance",
        });
    if (!player.defenses.length) candidates.push(...defenses);
    if (!attacks.some(affordable))
        candidates.push(
            ...drawableWeapons(player).map(
                (card): DuelAction => ({
                    type: "take-weapon",
                    instanceId: card.instanceId,
                }),
            ),
        );
    const action = candidates.find(affordable);
    return action ? enqueue(next, OPPONENT_SIDE, action) : next;
}

// Visit every execution tick even after a delayed browser frame or a background tab.
export function advanceSoloRealtime(
    state: RealtimeBattle,
    elapsed: number,
): RealtimeBattle {
    let next = state;
    while (next.duel.winner === null && next.nextExecution <= elapsed) {
        next = advanceRealtime(next, next.nextExecution);
        next = planOpponent(next);
    }
    return advanceRealtime(next, elapsed);
}
