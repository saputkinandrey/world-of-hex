import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";
const root = fileURLToPath(new URL("../", import.meta.url));
const output = path.join(root, "tmp", "realtime-commonjs");
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, "package.json"), '{"type":"commonjs"}');
for (const name of fs.readdirSync(path.join(root, "src"))) {
    if (!name.endsWith(".ts")) continue;
    const result = ts.transpileModule(
        fs.readFileSync(path.join(root, "src", name), "utf8"),
        {
            compilerOptions: {
                target: ts.ScriptTarget.ES2022,
                module: ts.ModuleKind.CommonJS,
            },
        },
    );
    fs.writeFileSync(
        path.join(output, name.replace(/\.ts$/, ".js")),
        result.outputText,
    );
}
const require = createRequire(import.meta.url);
const {
    createRealtime,
    advanceRealtime,
    enqueue,
    editQueue,
    queueAvailability,
    realtimeCard,
    applyRealtimeControl,
    cancelRealtimeAttack,
    realtimeActionLanes,
    REALTIME_LANE_CAPACITY,
} = require(path.join(output, "realtime.js"));
const { performAction } = require(path.join(output, "duel.js"));
const { createTurnSession, applyTurnAction, undoTurnAction } = require(
    path.join(output, "turn-session.js"),
);
const setup = {
    fighterIds: ["fighter-01", "fighter-07"],
    positions: [2, 2],
    seed: 43117,
};
test("movement out of reach avoids prepared attacks and preserves physical defense in both modes", () => {
    for (const defender of [0, 1]) {
        const attacker = 1 - defender;
        const initial = createRealtime({ ...setup, positions: [1, 1] });
        const sword = initial.duel.players[attacker].hand.find(
            (card) => card.itemId === "gladius",
        );
        const shieldId = defender === 0 ? "republican_scutum" : "parma_velita";
        const shield = initial.duel.players[defender].hand.find(
            (card) => card.itemId === shieldId,
        );
        const attack = {
            type: "attack",
            weaponId: "gladius",
            mode: "thrust",
            instanceId: sword.instanceId,
        };
        const guard = {
            type: "guard",
            defense: "block",
            source: shieldId,
            instanceId: shield.instanceId,
        };
        const retreat = { type: "move", direction: "retreat" };
        let realtime = advanceRealtime(
            enqueue(initial, attacker, attack),
            1000,
        );
        realtime = advanceRealtime(
            enqueue(enqueue(realtime, defender, guard), defender, retreat),
            3000,
        );
        const turnStart = structuredClone(initial.duel);
        turnStart.active = attacker;
        let turn = performAction(performAction(turnStart, attack), {
            type: "end",
        });
        turn = performAction(performAction(turn, guard), retreat);
        const results = [
            advanceRealtime(realtime, 10000).duel,
            performAction(turn, { type: "end" }),
        ];
        for (const result of results) {
            assert.deepEqual(
                result.players[defender].armor,
                initial.duel.players[defender].armor,
            );
            assert.equal(
                result.players[defender].combatant.state.hp,
                initial.duel.players[defender].combatant.state.hp,
            );
            assert.equal(
                result.players[defender].defenses.length,
                1,
                `unused shield for side ${defender}`,
            );
            assert.equal(
                result.players[defender].defenses[0].card.instanceId,
                shield.instanceId,
            );
            assert.equal(result.players[attacker].attacks.length, 0);
            assert.match(result.log.join("\n"), /вне досягаемости/);
        }
    }
});

test("returning to reach or being pursued before the realtime boundary still receives the attack", () => {
    for (const pursuit of [false, true]) {
        let battle = createRealtime({ ...setup, positions: [1, 1] });
        battle = advanceRealtime(
            enqueue(battle, 0, {
                type: "attack",
                mode: "thrust",
                weaponId: "gladius",
            }),
            1000,
        );
        battle = advanceRealtime(
            enqueue(battle, 1, {
                type: "guard",
                defense: "block",
                source: "parma_velita",
            }),
            2000,
        );
        battle = advanceRealtime(
            enqueue(battle, 1, { type: "move", direction: "retreat" }),
            3000,
        );
        battle = advanceRealtime(
            enqueue(battle, pursuit ? 0 : 1, {
                type: "move",
                direction: "advance",
            }),
            4000,
        );
        battle = advanceRealtime(battle, 10000);
        assert.equal(battle.duel.players[1].defenses.length, 0);
        assert.doesNotMatch(battle.duel.log.join("\n"), /вне досягаемости/);
    }
});
test("closing inside spear reach avoids the pending spear attack", () => {
    let battle = createRealtime({
        ...setup,
        fighterIds: ["fighter-11", "fighter-01"],
        positions: [1, 2],
    });
    const original = structuredClone(battle.duel.players[1]);
    battle = advanceRealtime(
        enqueue(battle, 0, {
            type: "attack",
            weaponId: "hasta_triarii",
            mode: "thrust",
        }),
        1000,
    );
    battle = advanceRealtime(
        enqueue(battle, 1, { type: "move", direction: "advance" }),
        10000,
    );
    assert.deepEqual(battle.duel.players[1].armor, original.armor);
    assert.equal(
        battle.duel.players[1].combatant.state.hp,
        original.combatant.state.hp,
    );
    assert.match(battle.duel.log.join("\n"), /вне досягаемости/);
});

test("a projectile missing after its target closes inside throwing range stays spent", () => {
    let battle = createRealtime({ ...setup, positions: [2, 1] });
    const player = battle.duel.players[0];
    const pilum = player.deck.find((card) => card.itemId === "pilum");
    player.deck = player.deck.filter((card) => card !== pilum);
    player.hand.push(pilum);
    const targetArmor = structuredClone(battle.duel.players[1].armor);
    battle = advanceRealtime(
        enqueue(battle, 0, { type: "card", instanceId: pilum.instanceId }),
        1000,
    );
    const spent = structuredClone(battle.duel.players[0].spent);
    assert.ok(spent.some((card) => card.instanceId === pilum.instanceId));
    battle = advanceRealtime(
        enqueue(battle, 1, { type: "move", direction: "advance" }),
        10000,
    );
    assert.deepEqual(battle.duel.players[1].armor, targetArmor);
    assert.deepEqual(battle.duel.players[0].spent, spent);
    assert.match(battle.duel.log.join("\n"), /вне досягаемости/);
});
test("each realtime side independently reserves three slots in each action row", () => {
    for (const side of [0, 1]) {
        let battle = createRealtime({ ...setup, positions: [1, 1] });
        const attack = { type: "attack", weaponId: "gladius", mode: "thrust" };
        const guard = { type: "guard", defense: "dodge" };
        for (let index = 0; index < REALTIME_LANE_CAPACITY; index++)
            battle = enqueue(battle, side, attack);
        assert.match(
            queueAvailability(battle, side, attack).reason,
            /Ряд атак заполнен/,
        );
        assert.throws(() => enqueue(battle, side, attack), /максимум 3/);
        assert.equal(queueAvailability(battle, 1 - side, attack).allowed, true);
        for (let index = 0; index < REALTIME_LANE_CAPACITY; index++)
            battle = enqueue(battle, side, guard);
        assert.match(
            queueAvailability(battle, side, guard).reason,
            /Ряд защит заполнен/,
        );
        battle = editQueue(battle, side, battle.queues[side][0].id, 0);
        assert.equal(queueAvailability(battle, side, attack).allowed, true);
        assert.equal(queueAvailability(battle, side, guard).allowed, false);
    }
});

test("prepared attacks share row capacity with queued actions and free it on cancellation or resolution", () => {
    let battle = createRealtime({
        ...setup,
        fighterIds: ["fighter-07", "fighter-01"],
        positions: [1, 1],
    });
    battle = advanceRealtime(
        enqueue(battle, 0, {
            type: "attack",
            weaponId: "gladius",
            mode: "thrust",
        }),
        1000,
    );
    const attackId = battle.duel.players[0].attacks[0].id;
    const weapons = battle.duel.players[0].deck
        .filter((card) => card.itemId === "pilum")
        .slice(0, 3);
    const actions = weapons.map((card) => ({
        type: "take-weapon",
        instanceId: card.instanceId,
    }));
    battle = enqueue(enqueue(battle, 0, actions[0]), 0, actions[1]);
    const action = actions[2];
    assert.equal(queueAvailability(battle, 0, action).allowed, false);
    assert.equal(
        queueAvailability(cancelRealtimeAttack(battle, 0, attackId), 0, action)
            .allowed,
        true,
    );
    const resolved = advanceRealtime(battle, 10000);
    assert.equal(resolved.duel.players[0].attacks.length, 0);
    assert.equal(queueAvailability(resolved, 0, action).allowed, true);
});

test("advance reserves attack slots while retreat shares defense slots with guards for both sides", () => {
    for (const side of [0, 1]) {
        let battle = createRealtime(setup);
        const advance = { type: "move", direction: "advance" };
        const retreat = { type: "move", direction: "retreat" };
        const guard = { type: "guard", defense: "dodge" };
        assert.deepEqual(realtimeActionLanes(battle, side, advance), [
            "attack",
        ]);
        assert.deepEqual(realtimeActionLanes(battle, side, retreat), [
            "defense",
        ]);
        battle = enqueue(
            enqueue(enqueue(battle, side, guard), side, retreat),
            side,
            retreat,
        );
        assert.match(
            queueAvailability(battle, side, retreat).reason,
            /Ряд защит заполнен/,
        );
        assert.equal(queueAvailability(battle, side, guard).allowed, false);
        assert.equal(queueAvailability(battle, side, advance).allowed, true);
        battle = editQueue(battle, side, battle.queues[side][1].id, 0);
        assert.equal(queueAvailability(battle, side, retreat).allowed, true);
        battle = advanceRealtime(battle, 2000);
        assert.equal(battle.duel.players[side].defenses.length, 1);
        assert.equal(queueAvailability(battle, side, advance).allowed, true);
    }
});

test("shield slam reserves an attack and a defense slot before execution", () => {
    let battle = createRealtime(setup);
    const card = battle.duel.players[0].hand.find(
        (card) => card.definitionId === "shield-slam",
    );
    const slam = { type: "card", instanceId: card.instanceId };
    assert.deepEqual(realtimeActionLanes(battle, 0, slam), [
        "attack",
        "defense",
    ]);
    const guard = { type: "guard", defense: "dodge" };
    for (let index = 0; index < 3; index++) battle = enqueue(battle, 0, guard);
    assert.match(
        queueAvailability(battle, 0, slam).reason,
        /Ряд защит заполнен/,
    );
    battle = editQueue(battle, 0, battle.queues[0][0].id, 0);
    battle = enqueue(battle, 0, slam);
    assert.equal(queueAvailability(battle, 0, guard).allowed, false);
    const initial = createRealtime(setup);
    const executed = advanceRealtime(enqueue(initial, 0, slam), 1000);
    assert.equal(executed.duel.players[0].attacks.length, 1);
    assert.equal(executed.duel.players[0].defenses.length, 1);
});
test("cancelling a prepared realtime attack preserves spent resources and releases defense targets", () => {
    let battle = createRealtime({ ...setup, positions: [1, 1] });
    const card = battle.duel.players[0].hand.find(
        (card) => card.itemId === "gladius",
    );
    battle = advanceRealtime(
        enqueue(battle, 0, {
            type: "attack",
            weaponId: "gladius",
            mode: "thrust",
            instanceId: card.instanceId,
        }),
        1000,
    );
    const attackId = battle.duel.players[0].attacks[0].id;
    battle = enqueue(battle, 1, { type: "guard", defense: "dodge", attackId });
    const pendingCancelled = cancelRealtimeAttack(battle, 0, attackId);
    assert.equal(pendingCancelled.queues[1][0].action.attackId, undefined);
    assert.equal(battle.queues[1][0].action.attackId, attackId);
    battle = advanceRealtime(battle, 2000);
    assert.equal(battle.duel.players[1].defenses[0].attackId, attackId);
    const cancelled = cancelRealtimeAttack(battle, 0, attackId);
    assert.equal(cancelled.duel.players[0].attacks.length, 0);
    assert.equal(cancelled.duel.players[0].ap, battle.duel.players[0].ap);
    assert.deepEqual(
        cancelled.duel.players[0].hand,
        battle.duel.players[0].hand,
    );
    assert.deepEqual(cancelled.cooldowns, battle.cooldowns);
    assert.equal(cancelled.duel.players[1].defenses[0].attackId, undefined);
    assert.equal(battle.duel.players[0].attacks.length, 1);
    assert.throws(
        () => cancelRealtimeAttack(cancelled, 0, attackId),
        /не найдена/,
    );
    const resolved = advanceRealtime(cancelled, 10000);
    assert.equal(
        resolved.duel.players[1].combatant.state.hp,
        battle.duel.players[1].combatant.state.hp,
    );
    cancelled.duel.winner = 0;
    assert.throws(
        () => cancelRealtimeAttack(cancelled, 0, attackId),
        /завершён/,
    );
});
const { planOpponent, advanceSoloRealtime } = require(
    path.join(output, "realtime-opponent.js"),
);
const { realtimeHandStacks, availableStackCard } = require(
    path.join(output, "realtime-hand.js"),
);
const { realtimeActionCue, combatantCue, preparedAttackCue } = require(
    path.join(output, "realtime-presentation.js"),
);

test("battlefield cues distinguish weapon/shield attacks and weapon/shield blocks", () => {
    const battle = createRealtime(setup);
    const cues = [
        { type: "attack", weaponId: "gladius", mode: "thrust" },
        { type: "attack", weaponId: "republican_scutum", mode: "swing" },
        { type: "guard", defense: "parry", source: "gladius" },
        { type: "guard", defense: "block", source: "republican_scutum" },
    ].map((action) => realtimeActionCue(battle, 0, action).pose);
    assert.deepEqual(cues, [
        "sword-attack",
        "shield-attack",
        "sword-block",
        "shield-block",
    ]);
    const shield = battle.duel.players[0].hand.find(
        (card) => card.itemId === "republican_scutum",
    );
    const queued = enqueue(battle, 0, {
        type: "guard",
        defense: "block",
        source: shield.itemId,
        instanceId: shield.instanceId,
    });
    assert.equal(combatantCue(queued, 0).pose, "shield-block");
    assert.equal(
        combatantCue(advanceRealtime(queued, 1000), 0).pose,
        "shield-block",
    );
    assert.equal(combatantCue(battle, 0).pose, "idle");
});

test("battlefield resolves each side's queue and recognizes projectile commitments", () => {
    const battle = createRealtime(setup);
    battle.duel.players[0].hand = [
        { instanceId: "own", definitionId: "shield-slam" },
    ];
    battle.duel.players[1].hand = [
        { instanceId: "enemy", definitionId: "vitals" },
    ];
    assert.equal(
        realtimeActionCue(battle, 0, { type: "card", instanceId: "own" }).pose,
        "shield-attack",
    );
    assert.equal(
        realtimeActionCue(battle, 1, { type: "card", instanceId: "enemy" })
            .pose,
        "sword-attack",
    );
    const sword = createRealtime({ ...setup, positions: [1, 1] });
    const attacking = advanceRealtime(
        enqueue(sword, 0, {
            type: "attack",
            weaponId: "gladius",
            mode: "thrust",
        }),
        1000,
    );
    const attack = attacking.duel.players[0].attacks[0];
    assert.equal(combatantCue(attacking, 0).pose, "sword-attack");
    assert.doesNotThrow(() =>
        preparedAttackCue({
            ...attack,
            source: "projectile:99",
            mode: "throw",
        }),
    );
});

test("hand stacks keep exact copies and choose a free copy after reservation or cooldown", () => {
    let battle = createRealtime(setup);
    const player = battle.duel.players[0];
    const shield = player.hand.find(
        (card) => card.itemId === "republican_scutum",
    );
    const second = player.deck.find((card) => card.itemId === shield.itemId);
    player.deck = player.deck.filter((card) => card !== second);
    player.hand.push(second);
    const before = structuredClone(player.hand);
    const stack = realtimeHandStacks(player.hand).find(
        (stack) => stack.cards[0].itemId === shield.itemId,
    );
    assert.equal(stack.cards.length, 2);
    assert.deepEqual(player.hand, before);
    battle = enqueue(battle, 0, {
        type: "guard",
        defense: "block",
        source: shield.itemId,
        instanceId: shield.instanceId,
    });
    assert.equal(
        availableStackCard(battle, stack).instanceId,
        second.instanceId,
    );
    battle.cooldowns[second.instanceId] = battle.elapsed + 10000;
    assert.equal(
        realtimeCard(battle, 0, availableStackCard(battle, stack)).allowed,
        false,
    );
    battle = editQueue(battle, 0, battle.queues[0][0].id, 0);
    assert.equal(
        availableStackCard(battle, stack).instanceId,
        shield.instanceId,
    );
});

test("hand stacks group stratagem copies while keeping different firearm states distinct", () => {
    const cards = [
        { instanceId: "a", definitionId: "mighty-blow" },
        { instanceId: "b", definitionId: "mighty-blow" },
        {
            instanceId: "c",
            definitionId: "equipment",
            itemId: "test-pistol",
            loaded: true,
        },
        {
            instanceId: "d",
            definitionId: "equipment",
            itemId: "test-pistol",
            loaded: false,
        },
        {
            instanceId: "e",
            definitionId: "equipment",
            itemId: "test-pistol",
            loaded: true,
            aimed: true,
        },
    ];
    const stacks = realtimeHandStacks(cards);
    assert.equal(stacks.length, 4);
    assert.deepEqual(
        stacks[0].cards.map((card) => card.instanceId),
        ["a", "b"],
    );
    assert.equal(stacks.flatMap((stack) => stack.cards).length, cards.length);
});

test("solo opponent closes distance and damages an idle player without player input", () => {
    const original = createRealtime(setup);
    const battle = advanceSoloRealtime(planOpponent(original), 120000);
    assert.ok(
        battle.duel.players[0].combatant.state.hp <
            original.duel.players[0].combatant.state.hp,
    );
    assert.deepEqual(original.queues, [[], []]);
    assert.deepEqual(battle.queues[0], []);
    assert.ok(battle.duel.players[1].ap >= 0);
});

test("solo simulation is independent of browser tick size", () => {
    const initial = planOpponent(createRealtime(setup));
    let stepped = initial;
    for (let time = 100; time <= 45000; time += 100)
        stepped = advanceSoloRealtime(stepped, time);
    assert.deepEqual(advanceSoloRealtime(initial, 45000), stepped);
});

test("opponent prepares defense against a visible attack and preserves player orders", () => {
    let battle = createRealtime({ ...setup, positions: [1, 1] });
    const weapon = battle.duel.players[0].hand.find(
        (card) => card.itemId === "gladius",
    );
    battle = enqueue(battle, 0, {
        type: "attack",
        mode: "thrust",
        weaponId: "gladius",
        instanceId: weapon.instanceId,
    });
    battle = advanceRealtime(battle, 1000);
    battle = enqueue(battle, 0, { type: "move", direction: "retreat" });
    const planned = planOpponent(battle);
    assert.equal(planned.queues[1][0].action.type, "guard");
    assert.deepEqual(planned.queues[0], battle.queues[0]);
    const defended = advanceSoloRealtime(planned, 2000);
    assert.ok(defended.duel.players[1].defenses.length > 0);
});

test("opponent waits for resources, replans invalid orders and stops at victory", () => {
    let battle = createRealtime(setup);
    battle.duel.players[1].ap = 0;
    assert.deepEqual(planOpponent(battle).queues[1], []);
    battle = enqueue(createRealtime(setup), 1, {
        type: "move",
        direction: "advance",
    });
    battle.duel.players[1].position = 1;
    battle.duel.players[0].position = 1;
    const planned = planOpponent(battle);
    assert.notDeepEqual(planned.queues[1][0]?.action, {
        type: "move",
        direction: "advance",
    });
    planned.duel.winner = 0;
    assert.deepEqual(advanceSoloRealtime(planned, 30000), planned);
});

test("every roster opponent can fight from the default starting range", () => {
    for (let index = 1; index <= 12; index++) {
        const fighterId = `fighter-${String(index).padStart(2, "0")}`;
        const initial = createRealtime({
            ...setup,
            fighterIds: [index === 1 ? "fighter-07" : "fighter-01", fighterId],
        });
        const battle = advanceSoloRealtime(planOpponent(initial), 120000);
        assert.ok(
            battle.duel.players[0].combatant.state.hp <
                initial.duel.players[0].combatant.state.hp,
            fighterId,
        );
        assert.ok(battle.duel.players[1].ap >= 0, fighterId);
    }
});

test("turn undo restores complete state and stops at the committed turn boundary", () => {
    const original = createRealtime(setup).duel;
    let session = createTurnSession(original);
    assert.throws(() => undoTurnAction(session), /нет действий/);
    session = applyTurnAction(session, { type: "move", direction: "retreat" });
    const afterMove = session.duel;
    session = applyTurnAction(session, { type: "guard", defense: "dodge" });
    assert.equal(session.undo.length, 2);
    session = undoTurnAction(session);
    assert.deepEqual(session.duel, afterMove);
    session = undoTurnAction(session);
    assert.deepEqual(session.duel, original);
    session = applyTurnAction(session, { type: "move", direction: "retreat" });
    session = applyTurnAction(session, { type: "end" });
    const committed = session.duel;
    assert.equal(session.undo.length, 0);
    assert.throws(() => undoTurnAction(session), /нет действий/);
    session = undoTurnAction(
        applyTurnAction(session, { type: "move", direction: "retreat" }),
    );
    assert.deepEqual(session.duel, committed);
});

test("undo restores card selection, draw order, resources, log and RNG exactly", () => {
    let session = createTurnSession(createRealtime(setup).duel);
    const original = structuredClone(session.duel);
    const player = session.duel.players[0];
    const card = player.hand.find((entry) => entry.definitionId === "evaluate");
    const action = {
        type: "card",
        instanceId: card.instanceId,
        choiceId: player.deck[0].instanceId,
    };
    session = applyTurnAction(session, action);
    const evaluated = structuredClone(session.duel);
    session = undoTurnAction(session);
    assert.deepEqual(session.duel, original);
    session = applyTurnAction(session, action);
    assert.deepEqual(session.duel, evaluated);
    const beforeFailure = structuredClone(session);
    assert.throws(() => applyTurnAction(session, action));
    assert.deepEqual(session, beforeFailure);
});
function shieldAction(state, side = 0) {
    const card = state.duel.players[side].hand.find(
        (card) => card.itemId === "republican_scutum",
    );
    return {
        type: "attack",
        mode: "thrust",
        weaponId: card.itemId,
        instanceId: card.instanceId,
    };
}
test("realtime begins with three selected plus two random cards; draw defaults to twenty seconds", () => {
    let state = createRealtime(setup);
    assert.equal(state.drawInterval, 20);
    assert.equal(state.duel.players[0].hand.length, 5);
    state = advanceRealtime(state, 10000);
    assert.equal(state.duel.players[0].hand.length, 5);
    state = advanceRealtime(state, 20000);
    assert.equal(state.duel.players[0].hand.length, 6);
    assert.equal(state.duel.players[1].hand.length, 6);
});
test("queues reserve the exact card even without AP; cancel makes it available", () => {
    const original = createRealtime({ ...setup, positions: [1, 1] });
    original.duel.players[0].ap = 0;
    const card = original.duel.players[0].hand.find(
        (entry) => entry.itemId === "gladius",
    );
    const action = {
        type: "attack",
        mode: "thrust",
        weaponId: "gladius",
        instanceId: card.instanceId,
    };
    let state = enqueue(original, 0, action);
    assert.equal(original.queues[0].length, 0);
    assert.equal(queueAvailability(state, 0, action).allowed, false);
    assert.equal(realtimeCard(state, 0, card).reason, "В очереди");
    state = advanceRealtime(state, 9999);
    assert.equal(state.queues[0].length, 1);
    assert.equal(state.duel.players[0].attacks.length, 0);
    state = editQueue(state, 0, state.queues[0][0].id, 0);
    assert.equal(queueAvailability(state, 0, action).allowed, true);
});
test("unpaid movement queue resumes after regeneration at one AP per step", () => {
    let state = createRealtime(setup);
    state.duel.players[0].ap = 0;
    state = enqueue(state, 0, { type: "move", direction: "retreat" });
    state = enqueue(state, 0, { type: "move", direction: "retreat" });
    state = advanceRealtime(state, 10000);
    assert.equal(state.queues[0].length, 1);
    assert.equal(state.duel.players[0].ap, 1);
    state = advanceRealtime(state, 11000);
    assert.equal(state.queues[0].length, 0);
    assert.equal(state.duel.players[0].ap, 0);
    assert.equal(state.duel.players[0].movementSteps, 2);
    state = advanceRealtime(state, 20000);
    assert.equal(state.duel.players[0].ap, 2);
    assert.equal(state.duel.players[0].movementSteps, 0);
});
test("attacks stay visible until target boundary and ordinary card returns after execution", () => {
    let state = createRealtime({ ...setup, positions: [1, 1] });
    const card = state.duel.players[0].hand.find(
        (entry) => entry.itemId === "gladius",
    );
    const hp = state.duel.players[1].combatant.state.hp;
    state = enqueue(state, 0, {
        type: "attack",
        mode: "thrust",
        weaponId: "gladius",
        instanceId: card.instanceId,
    });
    state = advanceRealtime(state, 1000);
    assert.equal(state.duel.players[0].attacks.length, 1);
    assert.equal(state.duel.players[1].combatant.state.hp, hp);
    assert.ok(
        state.duel.players[0].hand.some(
            (entry) => entry.instanceId === card.instanceId,
        ),
    );
    state = advanceRealtime(state, 9999);
    assert.equal(state.duel.players[0].attacks.length, 1);
    state = advanceRealtime(state, 10000);
    assert.equal(state.duel.players[0].attacks.length, 0);
    assert.ok(state.duel.log.some((line) => line.includes("атака")));
});
test("heavy card gets exactly ten seconds of cooldown, not a turn cooldown", () => {
    let state = createRealtime({ ...setup, positions: [1, 1] });
    const action = shieldAction(state);
    state = enqueue(state, 0, action);
    state = advanceRealtime(state, 1000);
    assert.equal(state.cooldowns[action.instanceId], 11000);
    assert.equal(queueAvailability(state, 0, action).allowed, false);
    state = advanceRealtime(state, 10999);
    assert.equal(queueAvailability(state, 0, action).allowed, false);
    state = advanceRealtime(state, 11000);
    assert.equal(queueAvailability(state, 0, action).allowed, true);
});

test("pilum locks only the blocking shield copy for fifty realtime segments", () => {
    let state = createRealtime({
        ...setup,
        fighterIds: ["fighter-07", "fighter-01"],
    });
    const attacker = state.duel.players[0];
    const projectileIndex = attacker.deck.findIndex(
        (card) => card.itemId === "pilum",
    );
    const [pilum] = attacker.deck.splice(projectileIndex, 1);
    attacker.hand.push(pilum);
    const defender = state.duel.players[1];
    const shield = defender.hand.find(
        (card) => card.itemId === "republican_scutum",
    );
    const spareIndex = defender.deck.findIndex(
        (card) => card.itemId === shield.itemId,
    );
    const [spare] = defender.deck.splice(spareIndex, 1);
    defender.hand.push(spare);
    const guard = {
        type: "guard",
        defense: "block",
        source: shield.itemId,
        instanceId: shield.instanceId,
    };
    state = enqueue(state, 0, { type: "card", instanceId: pilum.instanceId });
    state = enqueue(state, 1, guard);
    state = advanceRealtime(state, 10000);
    assert.equal(queueAvailability(state, 1, guard).allowed, false);
    assert.equal(
        queueAvailability(state, 1, { ...guard, instanceId: spare.instanceId })
            .allowed,
        true,
    );
    const locked = state.duel.players[1].hand.find(
        (card) => card.instanceId === shield.instanceId,
    );
    assert.match(realtimeCard(state, 1, locked).reason, /500 с/);
    state = advanceRealtime(state, 509999);
    assert.equal(queueAvailability(state, 1, guard).allowed, false);
    state = advanceRealtime(state, 510000);
    assert.equal(queueAvailability(state, 1, guard).allowed, true);
});
test("both queues run independently; input count cannot accelerate execution", () => {
    let state = createRealtime(setup);
    for (const side of [0, 1]) {
        state = enqueue(state, side, { type: "move", direction: "retreat" });
        state = enqueue(state, side, { type: "move", direction: "retreat" });
    }
    state = advanceRealtime(state, 1000);
    assert.deepEqual(
        state.queues.map((queue) => queue.length),
        [1, 1],
    );
    state = advanceRealtime(state, 1000);
    assert.deepEqual(
        state.queues.map((queue) => queue.length),
        [1, 1],
    );
    state = advanceRealtime(state, 2000);
    assert.deepEqual(
        state.queues.map((queue) => queue.length),
        [0, 0],
    );
});
test("queue order can change explicitly; backward time is rejected", () => {
    let state = createRealtime(setup);
    state = enqueue(state, 0, { type: "move", direction: "retreat" });
    state = enqueue(state, 0, { type: "guard", defense: "dodge" });
    const id = state.queues[0][1].id;
    state = editQueue(state, 0, id, -1);
    assert.equal(state.queues[0][0].id, id);
    state = advanceRealtime(state, 500);
    assert.throws(() => advanceRealtime(state, 400), /возрастать/);
});

test("physical defenses reserve and return the same card in both modes", () => {
    let state = createRealtime({ ...setup, positions: [1, 1] });
    const card = state.duel.players[0].hand.find(
        (entry) => entry.itemId === "republican_scutum",
    );
    const action = {
        type: "guard",
        defense: "block",
        source: card.itemId,
        instanceId: card.instanceId,
    };
    const turn = performAction(state.duel, action);
    state = advanceRealtime(enqueue(state, 0, action), 1000);
    assert.deepEqual(state.duel.players[0], turn.players[0]);
    assert.equal(queueAvailability(state, 0, action).allowed, false);
    state = applyRealtimeControl(state, 0, {
        type: "release-defense",
        defenseId: state.duel.players[0].defenses[0].id,
    });
    const released = performAction(turn, {
        type: "release-defense",
        defenseId: turn.players[0].defenses[0].id,
    });
    assert.deepEqual(state.duel.players[0], released.players[0]);
    assert.equal(queueAvailability(state, 0, action).allowed, true);
});

test("shared action costs, resources and effects match both modes for every fighter", () => {
    const {
        PREGENERATED_FIGHTERS,
    } = require("@wohex/domain-data/rps/characters");
    for (const fighter of PREGENERATED_FIGHTERS) {
        for (const action of [
            { type: "move", direction: "retreat" },
            { type: "guard", defense: "dodge" },
        ]) {
            const state = createRealtime({
                ...setup,
                fighterIds: [
                    fighter.id,
                    fighter.id === "fighter-01" ? "fighter-07" : "fighter-01",
                ],
            });
            const turn = performAction(state.duel, action);
            const realtime = advanceRealtime(enqueue(state, 0, action), 1000);
            assert.deepEqual(
                realtime.duel.players,
                turn.players,
                `${fighter.name}: ${action.type}`,
            );
            assert.equal(realtime.duel.rng, turn.rng);
        }
    }
});

test("damage, armor and defense matching share resolution across modes", () => {
    for (const source of ["gladius", "republican_scutum"]) {
        for (const defense of [null, "block", "parry", "dodge"]) {
            for (const seed of [1, 43, 43117]) {
                let state = createRealtime({
                    ...setup,
                    positions: [1, 1],
                    seed,
                });
                const attacker = state.duel.players[0];
                const card = attacker.hand.find(
                    (entry) => entry.itemId === source,
                );
                const attack = {
                    type: "attack",
                    mode: "thrust",
                    weaponId: source,
                    instanceId: card.instanceId,
                };
                let turn = performAction(state.duel, attack);
                state = advanceRealtime(enqueue(state, 0, attack), 1000);
                if (defense) {
                    const itemId =
                        defense === "block" ? "parma_velita" : "gladius";
                    const instance = state.duel.players[1].hand.find(
                        (entry) => entry.itemId === itemId,
                    );
                    const guard = {
                        type: "guard",
                        defense,
                        ...(defense === "dodge"
                            ? {}
                            : {
                                  source: itemId,
                                  instanceId: instance.instanceId,
                              }),
                    };
                    turn.active = 1;
                    turn = performAction(turn, guard);
                    state = advanceRealtime(enqueue(state, 1, guard), 2000);
                }
                turn.active = 1;
                turn = performAction(turn, { type: "end" });
                state = advanceRealtime(state, 10000);
                assert.deepEqual(
                    state.duel.players[1].combatant.state,
                    turn.players[1].combatant.state,
                    `${source}/${defense}/${seed}`,
                );
                assert.deepEqual(
                    state.duel.players[1].armor,
                    turn.players[1].armor,
                );
                assert.deepEqual(
                    state.duel.players[1].defenses,
                    turn.players[1].defenses,
                );
            }
        }
    }
});

test("current stratagems and projectiles share effects and FP costs", () => {
    const {
        PREGENERATED_FIGHTERS,
    } = require("@wohex/domain-data/rps/characters");
    const { availability } = require(path.join(output, "duel.js"));
    let compared = 0;
    for (const fighter of PREGENERATED_FIGHTERS) {
        for (const reach of [1, 3]) {
            const fixture = createRealtime({
                ...setup,
                fighterIds: [
                    fighter.id,
                    fighter.id === "fighter-01" ? "fighter-07" : "fighter-01",
                ],
                positions: reach === 1 ? [1, 1] : [2, 2],
            });
            const player = fixture.duel.players[0];
            player.hand.push(...player.deck.splice(0, 8));
            for (const card of player.hand.filter(
                (entry) => entry.definitionId !== "equipment",
            )) {
                const action = {
                    type: "card",
                    instanceId: card.instanceId,
                    ...(card.definitionId === "evaluate"
                        ? { choiceId: player.deck[0].instanceId }
                        : {}),
                };
                if (!availability(fixture.duel, action).allowed) continue;
                const expected = performAction(fixture.duel, action);
                // Only the release timing of attack cards differs.
                const actor = expected.players[0];
                for (const attack of actor.attacks) {
                    if (!attack.card) continue;
                    delete attack.card.availableFromTurn;
                    attack.card.receivedTurn = expected.turn;
                    actor.hand.push(attack.card);
                    delete attack.card;
                }
                const actual = advanceRealtime(
                    enqueue(fixture, 0, action),
                    1000,
                );
                assert.deepEqual(
                    actual.duel.players,
                    expected.players,
                    fighter.name + "/" + card.definitionId,
                );
                assert.equal(actual.duel.rng, expected.rng);
                compared++;
            }
        }
    }
    assert.ok(compared > 50);
});
