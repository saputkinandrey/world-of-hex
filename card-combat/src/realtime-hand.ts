import { realtimeCard, type RealtimeBattle } from "./realtime";
import type { HandCard } from "./types";

export interface HandStack {
    id: string;
    cards: HandCard[];
}

export function realtimeHandStacks(cards: readonly HandCard[]): HandStack[] {
    const stacks = new Map<string, HandStack>();
    for (const card of cards) {
        const id = JSON.stringify([
            card.definitionId,
            card.itemId,
            card.loaded,
            card.aimed,
        ]);
        const stack = stacks.get(id);
        if (stack) stack.cards.push(card);
        else stacks.set(id, { id, cards: [card] });
    }
    return [...stacks.values()];
}

export function availableStackCard(
    battle: RealtimeBattle,
    stack: HandStack,
): HandCard {
    return (
        stack.cards.find((card) => realtimeCard(battle, 0, card).allowed) ??
        stack.cards[0]
    );
}
