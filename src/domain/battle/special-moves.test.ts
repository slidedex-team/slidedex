import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { BattleCore } from "./core.js";
import { requireMove } from "./data.js";
import { effectHandler } from "./effects/index.js";
import { freshMultiTurn } from "./effects/multiturn.js";
import { WildBattle } from "./engine.js";
import { MoveContext } from "./move.js";
import type { BattleState } from "./state.js";
import { TrainerBattle, type TrainerBattleAction, type TrainerTurnResult } from "./trainer.js";
import type { BattleEvent, BattlerId, FieldEvent, Side, TurnResult, WildBattleInput } from "./types.js";

/** Auditoria dos golpes com regra especial contra battle_script_commands.c e data/battle_scripts_1.s (pokefirered). */

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 53 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", heldItem: null, status: null, abilitySlot: 0, ...overrides };
}

function start(overrides: Partial<WildBattleInput>, seed = 11): WildBattle {
  return WildBattle.start(data, {
    party: [mon(258, 30, { moves: moves("splash") })],
    wild: mon(263, 30, { moves: moves("splash") }),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed,
    playerOtId: 1,
    ...overrides,
  }).battle;
}

function edit(battle: WildBattle, mutate: (state: BattleState) => void): WildBattle {
  const state = JSON.parse(battle.serialize()) as BattleState;
  mutate(state);
  return WildBattle.restore(data, JSON.stringify(state));
}

function stateOf(battle: WildBattle): BattleState {
  return JSON.parse(battle.serialize()) as BattleState;
}

/** Precisão +6 para quem usa. */
function sureHit(battle: WildBattle, side: Side = "player"): WildBattle {
  return edit(battle, (state) => {
    state.volatile[side].stages.accuracy = 6;
  });
}

function of<T extends BattleEvent["type"]>(result: TurnResult, type: T): Extract<BattleEvent, { type: T }>[] {
  return result.events.filter((event): event is Extract<BattleEvent, { type: T }> => event.type === type);
}

function has(result: TurnResult, key: string): boolean {
  return of(result, "message").some((event) => event.key === key);
}

/** Núcleo da batalha com Random() roteirizado: cada chamada tira o próximo número da lista (depois, 0). */
function scripted(battle: WildBattle, rolls: number[], mutate: (state: BattleState) => void = () => {}): BattleCore {
  const state = stateOf(battle);
  mutate(state);
  const core = new BattleCore(data, state);
  core.random = () => rolls.shift() ?? 0;
  return core;
}

function run(core: BattleCore, attacker: Side, name: string, slot = 0): MoveContext {
  const move = requireMove(data, name);
  const ctx = new MoveContext(core, attacker, move, slot, attacker === "player" ? "foe" : "player");
  effectHandler(move.effect)!(ctx);
  return ctx;
}

function events<T extends FieldEvent["type"]>(core: BattleCore, type: T): Extract<FieldEvent, { type: T }>[] {
  return core.events.filter((event): event is Extract<FieldEvent, { type: T }> => event.type === type);
}

const move = (index: number) => ({ type: "move" as const, moveIndex: index });

test("Present: o Random() do presentdamagecalculation vem logo depois da precisão, sem adjustnormaldamage antes", () => {
  // BattleScript_EffectPresent: accuracycheck, attackstring, ppreduce, typecalc, presentdamagecalculation (Random() & 0xFF).
  const battle = start({ party: [mon(175, 30, { moves: moves("present") })] });
  const core = scripted(battle, [0, 210], (state) => {
    state.wild.hp = 1;
  });
  run(core, "player", "present");
  const heal = events(core, "heal").find((event) => event.side === "foe");
  assert.ok(heal, "210 >= 204: Present cura o alvo");
  assert.equal(heal.amount, Math.trunc(core.combatant("foe").maxHp / 4));
  assert.deepEqual(events(core, "damage"), []);
});

test("Belly Drum só imprime STRINGID_PKMNCUTHPMAXEDATTACK: o Ataque vai a +6 sem mensagem de atributo", () => {
  const battle = start({ party: [mon(143, 30, { moves: moves("belly-drum") })] });
  const result = battle.submit(move(0));
  assert.ok(has(result, "belly-drum"));
  assert.equal(stateOf(battle).volatile.player.stages.attack, 6);
  assert.deepEqual(
    of(result, "stat-change").filter((event) => event.side === "player"),
    [],
  );
});

/** O selvagem no ar (primeiro turno do Fly); com `lockedOn`, o jogador tem Lock-On nele. */
const airborne = (lockedOn: boolean) => (state: BattleState) => {
  state.volatile.foe.multiturn = { ...freshMultiTurn(), multipleTurns: true, semiInvulnerable: "air", lockedMove: "fly", lockedSlot: 0 };
  if (lockedOn) Object.assign(state.volatile.foe.multiturn, { lockOn: 1, lockOnBy: "player" });
  state.volatile.foe.lastMove = "fly";
  state.party[0]!.hp = 5;
};
const flyer = () => mon(16, 30, { moves: moves("fly") });

test("Pain Split (NO_ACC_CALC_CHECK_LOCK_ON) falha contra quem está no Fly, a não ser com Lock-On", () => {
  const wild = flyer();
  const split = start({ party: [mon(113, 30, { moves: moves("pain-split") })], wild });
  const missed = scripted(split, [], airborne(false));
  const hp = missed.combatant("foe").hp;
  run(missed, "player", "pain-split");
  assert.ok(events(missed, "move-failed").length > 0);
  assert.equal(missed.combatant("foe").hp, hp);
  assert.equal(missed.combatant("player").hp, 5);
  const aimed = scripted(split, [], airborne(true));
  run(aimed, "player", "pain-split");
  assert.ok(aimed.events.some((event) => event.type === "message" && event.key === "shared-pain"));
  assert.ok(aimed.combatant("player").hp > 5);
});

test("Curse de fantasma (NO_ACC_CALC_CHECK_LOCK_ON) falha contra quem está no Fly, a não ser com Lock-On", () => {
  const wild = flyer();
  const curse = start({ party: [mon(94, 30, { moves: moves("curse") })], wild });
  const blocked = scripted(curse, [], airborne(false));
  run(blocked, "player", "curse");
  assert.ok(events(blocked, "move-failed").length > 0);
  assert.equal(blocked.combatant("foe").volatile.cursed, false);
  const cursed = scripted(curse, [], airborne(true));
  run(cursed, "player", "curse");
  assert.equal(cursed.combatant("foe").volatile.cursed, true);
});

test("Mimic (NO_ACC_CALC_CHECK_LOCK_ON) copia mesmo de quem está no Fly quando há Lock-On", () => {
  const wild = flyer();
  const mimic = start({ party: [mon(122, 30, { moves: moves("mimic", "splash") })], wild });
  const noCopy = scripted(mimic, [], airborne(false));
  run(noCopy, "player", "mimic");
  assert.ok(events(noCopy, "move-failed").length > 0);
  const copied = scripted(mimic, [], airborne(true));
  run(copied, "player", "mimic");
  assert.ok(copied.events.some((event) => event.type === "message" && event.key === "learned-move"));
});

test("Counter usa typecalc2: devolve o dobro sem marcar super efetivo (o flags local não vai para gMoveResultFlags)", () => {
  const battle = sureHit(sureHit(start({ party: [mon(66, 30, { moves: moves("counter") })], wild: mon(263, 30, { moves: moves("tackle") }) }), "foe"));
  const result = battle.submit(move(0));
  const taken = of(result, "damage").find((event) => event.side === "player" && event.cause === "move");
  const dealt = of(result, "damage").find((event) => event.side === "foe" && event.cause === "move");
  assert.ok(taken && dealt);
  assert.equal(dealt.amount, Math.min(taken.amount * 2, dealt.hp + dealt.amount));
  assert.equal(dealt.effectiveness, 1);
  assert.deepEqual(
    of(result, "effectiveness").filter((event) => event.side === "foe"),
    [],
  );
});

test("Fury Cutter barrado pela Wonder Guard zera o contador (jumpifmovehadnoeffect volta ao furycuttercalc)", () => {
  const battle = sureHit(start({ party: [mon(123, 30, { moves: moves("fury-cutter") })], wild: mon(292, 30, { moves: moves("splash") }) }));
  for (let turn = 0; turn < 2; turn++) {
    const result = battle.submit(move(0));
    assert.deepEqual(
      of(result, "damage").filter((event) => event.side === "foe"),
      [],
    );
    assert.equal(stateOf(battle).volatile.player.multiturn!.furyCutter, 0);
  }
});

test("Rapid Spin solta Wrap, Leech Seed e Spikes no mesmo golpe (Cmd_rapidspinfree volta para si mesmo)", () => {
  const battle = sureHit(
    edit(start({ party: [mon(121, 30, { moves: moves("rapid-spin") })] }), (state) => {
      state.volatile.player.wrap = { turns: 4, move: "wrap", by: "foe" };
      state.volatile.player.seededBy = "foe";
      state.sides.player.spikes = 2;
    }),
  );
  const result = battle.submit(move(0));
  const keys = of(result, "message").map((event) => event.key);
  assert.deepEqual(
    keys.filter((key) => key === "freed-from-wrap" || key === "freed-from-leech-seed" || key === "spikes-blown-away"),
    ["freed-from-wrap", "freed-from-leech-seed", "spikes-blown-away"],
  );
  const state = stateOf(battle);
  assert.equal(state.volatile.player.wrap, null);
  assert.equal(state.volatile.player.seededBy, null);
  assert.equal(state.sides.player.spikes ?? 0, 0);
});

test("Spikes com 3 camadas falha sem o PP extra da Pressure (ppNotAffectedByPressure); com espaço a Pressure cobra", () => {
  const full = edit(start({ party: [mon(225, 30, { moves: moves("spikes") })], wild: mon(356, 30, { moves: moves("splash") }) }), (state) => {
    state.sides.foe.spikes = 3;
  });
  const failed = full.submit(move(0));
  assert.ok(of(failed, "move-failed").some((event) => event.side === "player"));
  assert.equal(failed.party[0]!.moves[0]!.pp, 19);
  const room = start({ party: [mon(225, 30, { moves: moves("spikes") })], wild: mon(356, 30, { moves: moves("splash") }) });
  const scattered = room.submit(move(0));
  assert.ok(has(scattered, "spikes-scattered"));
  assert.equal(scattered.party[0]!.moves[0]!.pp, 18);
});

test("Protect olha gLastResultingMoves: Protect chamado pelo Sleep Talk mantém a chance caindo", () => {
  let failures = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const battle = edit(
      start({ party: [mon(25, 50, { status: "sleep", moves: moves("sleep-talk", "protect") })], wild: mon(213, 5, { moves: moves("splash") }) }, seed),
      (state) => {
        state.sleepTurns.party[0] = 7;
      },
    );
    const first = battle.submit(move(0));
    assert.ok(has(first, "protected-itself"), `seed ${seed}`);
    const volatile = stateOf(battle).volatile.player;
    assert.equal(volatile.lastMove, "sleep-talk");
    assert.equal(volatile.lastResultingMove, "protect");
    const second = battle.submit(move(0));
    if (of(second, "move-failed").some((event) => event.side === "player")) failures++;
  }
  assert.ok(failures > 0, "o segundo Protect seguido tem 1/2 de chance");
});

// ---------------------------------------------------------------------------
// Dupla

function doubleMon(species: number, overrides: Partial<PokemonInstance>): PokemonInstance {
  return mon(species, 50, overrides);
}

function multi(teams: Record<"a" | "b" | "c" | "d", PokemonInstance[]>) {
  return TrainerBattle.start(data, {
    format: "multi",
    player: [
      { id: "a", name: "Ana", party: teams.a },
      { id: "b", name: "Bia", party: teams.b },
    ],
    foe: [
      { id: "c", name: "Caio", party: teams.c },
      { id: "d", name: "Davi", party: teams.d },
    ],
    versionGroup: "emerald",
    environment: "building",
    seed: 1234,
  }).battle;
}

function turn(battle: TrainerBattle, actions: Partial<Record<BattlerId, TrainerBattleAction>>): TrainerTurnResult {
  let last: TrainerTurnResult | undefined;
  for (const [position, action] of Object.entries(actions) as [BattlerId, TrainerBattleAction][]) last = battle.submit(position, action);
  return last!;
}

const splash = { type: "move", moveIndex: 0 } as const;

test("Destiny Bond na dupla só leva junto quem é do outro lado (TrySetDestinyBondToHappen)", () => {
  const battle = multi({
    a: [doubleMon(25, { hp: 1, moves: moves("destiny-bond") })],
    b: [doubleMon(74, { moves: moves("splash", "earthquake") })],
    c: [doubleMon(263, { moves: moves("splash") })],
    d: [doubleMon(16, { moves: moves("splash") })],
  });
  const result = turn(battle, { player: { type: "move", moveIndex: 0 }, player2: { type: "move", moveIndex: 1 }, foe: splash, foe2: splash });
  assert.ok(result.events.some((event) => event.type === "message" && event.key === "destiny-bond-start"));
  assert.ok(result.events.some((event) => event.type === "faint" && event.side === "player"));
  assert.ok(!result.events.some((event) => event.type === "message" && event.key === "destiny-bond-took-foe"));
  assert.ok(!result.events.some((event) => event.type === "faint" && event.side === "player2"));
});

test("Mirror Move na dupla: depois que uma troca limpa o lastTakenMove, sorteia entre os golpes recebidos de cada batalhador", () => {
  const battle = multi({
    a: [doubleMon(16, { moves: moves("splash", "mirror-move") })],
    b: [doubleMon(74, { moves: moves("splash") })],
    c: [doubleMon(263, { moves: moves("splash", "tackle") })],
    d: [doubleMon(19, { moves: moves("splash") }), doubleMon(19, { moves: moves("splash") })],
  });
  const hit = turn(battle, { player: splash, player2: splash, foe: { type: "move", moveIndex: 1, target: "player" }, foe2: splash });
  assert.ok(hit.events.some((event) => event.type === "move-used" && event.side === "foe" && event.move === "tackle"));
  const mirrored = turn(battle, { player: { type: "move", moveIndex: 1 }, player2: splash, foe: splash, foe2: { type: "switch", partyIndex: 1 } });
  const used = mirrored.events.filter((event) => event.type === "move-used" && event.side === "player").map((event) => (event.type === "move-used" ? event.move : ""));
  assert.deepEqual(used, ["mirror-move", "tackle"]);
});

test("Imprison na dupla procura golpe em comum com qualquer oponente; sem nenhum, falha", () => {
  const sealed = multi({
    a: [doubleMon(65, { moves: moves("imprison", "tackle") })],
    b: [doubleMon(74, { moves: moves("splash") })],
    c: [doubleMon(263, { moves: moves("splash", "growl") })],
    d: [doubleMon(16, { moves: moves("splash", "tackle") })],
  });
  const ok = turn(sealed, { player: { type: "move", moveIndex: 0 }, player2: splash, foe: splash, foe2: splash });
  assert.ok(ok.events.some((event) => event.type === "message" && event.key === "sealed-moves"));

  const lonely = multi({
    a: [doubleMon(65, { moves: moves("imprison", "tackle") })],
    b: [doubleMon(74, { moves: moves("splash") })],
    c: [doubleMon(263, { moves: moves("splash", "growl") })],
    d: [doubleMon(16, { moves: moves("splash", "gust") })],
  });
  const failed = turn(lonely, { player: { type: "move", moveIndex: 0 }, player2: splash, foe: splash, foe2: splash });
  assert.ok(!failed.events.some((event) => event.type === "message" && event.key === "sealed-moves"));
  assert.ok(failed.events.some((event) => event.type === "move-failed" && event.side === "player"));
});

/** A falha do golpe, sem o `move` (o nome do golpe já está no teste). */
const failures = (core: BattleCore) => events(core, "move-failed").map(({ type: _type, move: _move, ...rest }) => rest);

test("Mean Look, Block e Spider Web (NO_ACC_CALC) falham contra quem está no Fly, mesmo com Lock-On, com \"falhou\" e não \"errou\"", () => {
  for (const name of ["mean-look", "block", "spider-web"]) {
    const battle = start({ party: [mon(94, 30, { moves: moves(name) })], wild: flyer() });
    for (const lockedOn of [false, true]) {
      const core = scripted(battle, [], airborne(lockedOn));
      run(core, "player", name);
      assert.deepEqual(failures(core), [{ side: "player", reason: "failed" }], `${name}, Lock-On: ${lockedOn}`);
      assert.deepEqual(events(core, "move-missed"), []);
      assert.equal(core.combatant("foe").volatile.trappedBy, null);
    }
  }
});

test("Roar e Whirlwind (NO_ACC_CALC_CHECK_LOCK_ON) falham contra quem está no Fly com \"falhou\"; com Lock-On, sopram para longe", () => {
  for (const name of ["roar", "whirlwind"]) {
    const battle = start({ party: [mon(58, 30, { moves: moves(name) })], wild: flyer() });
    const flying = scripted(battle, [], airborne(false));
    run(flying, "player", name);
    assert.deepEqual(failures(flying), [{ side: "player", reason: "failed" }], name);
    assert.deepEqual(events(flying, "move-missed"), []);
    const aimed = scripted(battle, [], airborne(true));
    run(aimed, "player", name);
    assert.ok(aimed.events.some((event) => event.type === "message" && event.key === "blown-away"), name);
  }
});

test("OHKO (NO_ACC_CALC_CHECK_LOCK_ON) falha contra quem está no Fly; com Lock-On, nocauteia", () => {
  for (const name of ["horn-drill", "guillotine"]) {
    const battle = start({ party: [mon(128, 30, { moves: moves(name) })], wild: flyer() });
    const flying = scripted(battle, [], airborne(false));
    const hp = flying.combatant("foe").hp;
    run(flying, "player", name);
    assert.deepEqual(failures(flying), [{ side: "player", reason: "failed" }], name);
    assert.equal(flying.combatant("foe").hp, hp);
    const aimed = scripted(battle, [], airborne(true));
    run(aimed, "player", name);
    assert.equal(aimed.combatant("foe").hp, 0, name);
  }
});

test("NO_ACC_CALC_CHECK_LOCK_ON: o Protect sai como \"se protegeu\", e o Lock-On passa por ele antes do JumpIfMoveAffectedByProtect", () => {
  const battle = start({ party: [mon(113, 30, { moves: moves("pain-split") })] });
  const guarded = (lockedOn: boolean) => (state: BattleState) => {
    state.volatile.foe.protected = true;
    if (lockedOn) state.volatile.foe.multiturn = { ...freshMultiTurn(), lockOn: 1, lockOnBy: "player" };
    state.party[0]!.hp = 5;
  };
  const shielded = scripted(battle, [], guarded(false));
  run(shielded, "player", "pain-split");
  assert.deepEqual(failures(shielded), [{ side: "player", reason: "protected", target: "foe" }]);
  const aimed = scripted(battle, [], guarded(true));
  run(aimed, "player", "pain-split");
  assert.ok(aimed.events.some((event) => event.type === "message" && event.key === "shared-pain"));
});

test("accuracycheck BattleScript_ButItFailed, ACC_CURR_MOVE: quando erra, o resultmessage diz que o ataque errou (gMissStringIds)", () => {
  for (const name of ["disable", "taunt", "torment", "attract", "spite", "lock-on", "trick", "tickle"]) {
    const battle = start({ party: [mon(94, 30, { moves: moves(name) })] });
    const core = scripted(battle, [99], (state) => {
      state.volatile.player.stages.accuracy = -6;
      state.volatile.foe.lastMove = "splash";
    });
    run(core, "player", name);
    assert.deepEqual(failures(core), [{ side: "player", reason: "missed" }], name);
  }
});

test("a falha leva quem a frase do jogo nomeia: o alvo (já dormindo, Shadow Tag) ou quem usou (HP cheio)", () => {
  const asleep = scripted(start({ party: [mon(94, 30, { moves: moves("hypnosis") })] }), [], (state) => {
    state.wild.status = "sleep";
  });
  run(asleep, "player", "hypnosis");
  assert.deepEqual(failures(asleep), [{ side: "player", reason: "already-asleep", target: "foe" }]);
  const trapped = scripted(start({ party: [mon(94, 30, { moves: moves("teleport") })], wild: mon(202, 30, { moves: moves("splash") }) }), []);
  run(trapped, "player", "teleport");
  assert.deepEqual(failures(trapped), [{ side: "player", reason: "made-ineffective", target: "foe", ability: "shadow-tag" }]);
  const full = scripted(start({ party: [mon(113, 30, { moves: moves("soft-boiled") })] }), []);
  run(full, "player", "soft-boiled");
  assert.deepEqual(failures(full), [{ side: "player", reason: "hp-full" }]);
});
