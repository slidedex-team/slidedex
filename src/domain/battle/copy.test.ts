import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import { pokemonStats } from "../pokemon/stats.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { effectiveSpeed } from "./actions.js";
import { BattleCore } from "./core.js";
import { calculateBaseDamage } from "./damage.js";
import { METRONOME_FORBIDDEN } from "./effects/copy.js";
import { WildBattle } from "./engine.js";
import type { BattleState } from "./state.js";
import type { BattleEvent, TurnResult, WildBattleInput } from "./types.js";

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 31 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", heldItem: null, status: null, ...overrides };
}

function start(overrides: Partial<WildBattleInput>, seed = 7) {
  return WildBattle.start(data, {
    party: [mon(258, 30, { moves: moves("splash") })],
    wild: mon(263, 5, { moves: moves("splash") }),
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

function of<T extends BattleEvent["type"]>(result: TurnResult, type: T): Extract<BattleEvent, { type: T }>[] {
  return result.events.filter((event): event is Extract<BattleEvent, { type: T }> => event.type === type);
}

function has(result: TurnResult, key: string): boolean {
  return result.events.some((event) => event.type === "message" && event.key === key);
}

function used(result: TurnResult, side: "player" | "foe"): string[] {
  return of(result, "move-used")
    .filter((event) => event.side === side)
    .map((event) => event.move);
}

const move = (index: number) => ({ type: "move" as const, moveIndex: index });

test("Transform: Ditto copia espécie, tipos, atributos, habilidade, estágios e golpes com 5 PP; nada persiste na equipe", () => {
  const pidgey = mon(16, 10, { moves: moves("tackle", "gust", "sand-attack") });
  let battle = start({ party: [mon(132, 30, { moves: moves("transform") })], wild: pidgey });
  battle = edit(battle, (state) => {
    state.volatile.foe.stages.attack = 2;
  });
  const first = battle.submit(move(0));
  assert.ok(has(first, "transformed-into"));
  const view = first.view.player;
  assert.equal(view.species, 16);
  assert.deepEqual(view.types, ["normal", "flying"]);
  assert.equal(view.name, "Ditto");
  assert.equal(view.level, 30);
  assert.deepEqual(
    view.moves.map((slot) => [slot.move, slot.pp, slot.maxPp]),
    [
      ["tackle", 5, 35],
      ["gust", 5, 35],
      ["sand-attack", 5, 15],
    ],
  );
  const state = stateOf(battle);
  const transform = state.volatile.player.transform!;
  const { hp: _hp, ...pidgeyStats } = pokemonStats(state.wild, data.species(16)!);
  assert.deepEqual(transform.stats, pidgeyStats);
  assert.equal(state.volatile.player.ability, "keen-eye");
  assert.deepEqual(state.volatile.player.stages, state.volatile.foe.stages);
  assert.equal(state.volatile.player.stages.attack, 2);
  assert.equal(first.party[0]!.species, 132);
  assert.deepEqual(first.party[0]!.moves, [{ move: "transform", pp: 9, ppUps: 0 }]);

  const second = battle.submit(move(0));
  assert.deepEqual(used(second, "player"), ["tackle"]);
  assert.equal(second.view.player.moves[0]!.pp, 4);
  assert.deepEqual(second.party[0]!.moves, [{ move: "transform", pp: 9, ppUps: 0 }]);
  assert.equal(second.party[0]!.species, 132);

  const restored = WildBattle.restore(data, battle.serialize());
  assert.equal(restored.view().player.species, 16);
  const ran = restored.submit({ type: "run" });
  assert.equal(ran.outcome?.type, "fled");
  assert.equal(ran.party[0]!.species, 132);
  assert.deepEqual(ran.party[0]!.moves, [{ move: "transform", pp: 9, ppUps: 0 }]);
});

test("Transform falha contra alvo transformado ou semi-invulnerável e ignora Substitute (decomp)", () => {
  const base = () => start({ party: [mon(132, 30, { moves: moves("transform") })], wild: mon(16, 10, { moves: moves("splash") }) });
  const invulnerable = edit(base(), (state) => {
    (state.volatile.foe as { multiturn?: unknown }).multiturn = { semiInvulnerable: "air" };
  }).submit(move(0));
  assert.ok(of(invulnerable, "move-failed").some((event) => event.side === "player"));
  assert.equal(invulnerable.view.player.species, 132);

  const sub = edit(base(), (state) => {
    state.volatile.foe.substituteHp = 5;
  }).submit(move(0));
  assert.equal(sub.view.player.species, 16);
});

test("Metronome nunca sorteia golpe proibido e executa o golpe sorteado", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const battle = start({ party: [mon(151, 50, { moves: moves("metronome") })], wild: mon(213, 50, { moves: moves("splash") }) }, seed);
    const result = battle.submit(move(0));
    const player = used(result, "player");
    assert.equal(player[0], "metronome");
    assert.equal(player.length, 2, `seed ${seed}`);
    assert.ok(!METRONOME_FORBIDDEN.has(player[1]!));
    assert.equal(result.party[0]!.moves[0]!.pp, 9);
  }
});

test("Mirror Move repete o último golpe recebido com MIRROR_MOVE_AFFECTED; sem golpe falha", () => {
  const battle = start({ party: [mon(16, 30, { moves: moves("mirror-move") })], wild: mon(19, 5, { moves: moves("tackle") }) });
  const first = battle.submit(move(0));
  assert.equal(used(first, "player").length, 1);
  assert.ok(has(first, "mirror-move-failed"));
  const second = battle.submit(move(0));
  assert.deepEqual(used(second, "player"), ["mirror-move", "tackle"]);
});

test("Assist usa golpes do resto da equipe (sem os proibidos); o selvagem não tem equipe", () => {
  const partner = mon(25, 20, { moves: moves("protect", "thunderbolt", "metronome") });
  const battle = start({ party: [mon(52, 30, { moves: moves("assist") }), partner], wild: mon(213, 50, { moves: moves("splash") }) });
  const result = battle.submit(move(0));
  assert.deepEqual(used(result, "player"), ["assist", "thunderbolt"]);

  const wild = start({ party: [mon(213, 50, { moves: moves("splash") })], wild: mon(52, 10, { moves: moves("assist") }) });
  const failed = wild.submit(move(0));
  assert.ok(of(failed, "move-failed").some((event) => event.side === "foe"));
});

test("Sleep Talk só funciona dormindo e nunca escolhe golpes inválidos", () => {
  for (let seed = 1; seed <= 15; seed++) {
    const asleep = start(
      { party: [mon(143, 40, { status: "sleep", moves: moves("sleep-talk", "focus-punch", "tackle", "metronome") })], wild: mon(213, 50, { moves: moves("splash") }) },
      seed,
    );
    const result = asleep.submit(move(0));
    if (!result.events.some((event) => event.type === "move-used" && event.side === "player")) continue;
    assert.deepEqual(used(result, "player"), ["sleep-talk", "tackle"]);
    assert.equal(result.party[0]!.moves[2]!.pp, data.move("tackle")!.pp);
  }
  const awake = start({ party: [mon(143, 40, { moves: moves("sleep-talk", "tackle") })], wild: mon(213, 50, { moves: moves("splash") }) });
  assert.ok(of(awake.submit(move(0)), "move-failed").some((event) => event.side === "player"));
});

test("Mimic troca o golpe só na batalha (5 PP) e Sketch grava o golpe na equipe para sempre", () => {
  const mimic = start({ party: [mon(122, 40, { moves: moves("mimic", "splash") })], wild: mon(19, 10, { moves: moves("quick-attack") }) });
  const first = mimic.submit(move(0));
  assert.ok(has(first, "learned-move"));
  assert.deepEqual(first.view.player.moves[0], { move: "quick-attack", pp: 5, maxPp: 30, disabled: false });
  assert.equal(first.party[0]!.moves[0]!.move, "mimic");
  const second = mimic.submit(move(0));
  assert.deepEqual(used(second, "player"), ["quick-attack"]);
  assert.equal(second.view.player.moves[0]!.pp, 4);
  assert.deepEqual(second.party[0]!.moves[0], { move: "mimic", pp: 9, ppUps: 0 });

  const sketch = start({ party: [mon(235, 40, { moves: moves("sketch", "splash") })], wild: mon(19, 10, { moves: moves("quick-attack") }) });
  const sketched = sketch.submit(move(0));
  assert.ok(has(sketched, "sketched-move"));
  assert.deepEqual(sketched.party[0]!.moves[0], { move: "quick-attack", pp: 30, ppUps: 0 });
  const ran = sketch.submit({ type: "run" });
  assert.equal(ran.party[0]!.moves[0]!.move, "quick-attack");

  const noMove = start({ party: [mon(235, 50, { moves: moves("sketch") })], wild: mon(19, 5, { moves: moves("tackle") }) });
  assert.ok(of(noMove.submit(move(0)), "move-failed").some((event) => event.side === "player"));
});

test("Conversion, Conversion 2 e Camouflage mudam o tipo como o decomp", () => {
  const conversion = start({ party: [mon(137, 30, { moves: moves("conversion", "ember", "tackle") })], wild: mon(213, 50, { moves: moves("splash") }) });
  const converted = conversion.submit(move(0));
  assert.ok(has(converted, "changed-type"));
  assert.deepEqual(converted.view.player.types, ["fire"]);

  const conversion2 = start({ party: [mon(137, 40, { moves: moves("conversion-2") })], wild: mon(4, 10, { moves: moves("ember") }) });
  conversion2.submit(move(0));
  const resisted = conversion2.submit(move(0));
  const type = resisted.view.player.types[0]!;
  assert.ok(["fire", "water", "rock", "dragon"].includes(type), type);

  const camouflage = start({ party: [mon(352, 30, { moves: moves("camouflage") })], environment: "sand" });
  assert.deepEqual(camouflage.submit(move(0)).view.player.types, ["ground"]);
  const fails = start({ party: [mon(352, 30, { moves: moves("camouflage") })], environment: "plain" });
  assert.ok(of(fails.submit(move(0)), "move-failed").some((event) => event.side === "player"));
});

test("Role Play copia e Skill Swap troca habilidades; Wonder Guard bloqueia", () => {
  const rolePlay = start({ party: [mon(151, 30, { moves: moves("role-play") })], wild: mon(94, 10, { moves: moves("splash") }) });
  rolePlay.submit(move(0));
  assert.equal(stateOf(rolePlay).volatile.player.ability, "levitate");

  const swap = start({ party: [mon(151, 30, { moves: moves("skill-swap") })], wild: mon(94, 10, { moves: moves("splash") }) });
  swap.submit(move(0));
  const state = stateOf(swap);
  assert.equal(state.volatile.player.ability, "levitate");
  assert.equal(state.volatile.foe.ability, "synchronize");

  const guard = start({ party: [mon(151, 30, { moves: moves("role-play") })], wild: mon(292, 10, { moves: moves("splash") }) });
  assert.ok(of(guard.submit(move(0)), "move-failed").some((event) => event.side === "player"));
});

test("Counter e Mirror Coat devolvem o dobro do dano físico/especial do turno; sem dano falham", () => {
  const counter = start({ party: [mon(68, 40, { moves: moves("counter") })], wild: mon(19, 20, { moves: moves("tackle") }) });
  const hit = counter.submit(move(0));
  const taken = of(hit, "damage").find((event) => event.side === "player" && event.cause === "move");
  const dealt = of(hit, "damage").find((event) => event.side === "foe" && event.cause === "move");
  if (taken && taken.amount > 0) assert.equal(dealt?.amount, Math.min(taken.amount * 2, dealt!.amount + dealt!.hp));

  const coat = start({ party: [mon(202, 40, { moves: moves("mirror-coat") })], wild: mon(4, 20, { moves: moves("ember") }) });
  const special = coat.submit(move(0));
  const taken2 = of(special, "damage").find((event) => event.side === "player" && event.cause === "move");
  const dealt2 = of(special, "damage").find((event) => event.side === "foe" && event.cause === "move");
  if (taken2 && taken2.amount > 0) assert.equal(dealt2?.amount, Math.min(taken2.amount * 2, dealt2!.amount + dealt2!.hp));

  const wrongKind = start({ party: [mon(68, 40, { moves: moves("counter") })], wild: mon(4, 20, { moves: moves("ember") }) });
  assert.ok(of(wrongKind.submit(move(0)), "move-failed").some((event) => event.side === "player"));
});

test("Focus Punch: aviso no começo do turno e perde a concentração se tomou dano", () => {
  const lost = start({ party: [mon(68, 40, { moves: moves("focus-punch") })], wild: mon(19, 20, { moves: moves("tackle") }) });
  const result = lost.submit(move(0));
  assert.equal(result.events.find((event) => event.type === "message")?.key, "tightening-focus");
  const tackled = of(result, "damage").some((event) => event.side === "player" && event.cause === "move");
  assert.ok(tackled);
  {
    assert.ok(has(result, "lost-focus"));
    assert.deepEqual(used(result, "player"), []);
    assert.equal(result.party[0]!.moves[0]!.pp, 19);
  }
  const clean = start({ party: [mon(68, 40, { moves: moves("focus-punch") })], wild: mon(213, 20, { moves: moves("splash") }) });
  const punched = clean.submit(move(0));
  assert.ok(!has(punched, "lost-focus"));
  assert.deepEqual(used(punched, "player"), ["focus-punch"]);
});

test("Revenge dobra o dano quando o alvo já acertou o usuário no turno", () => {
  const ratios: number[] = [];
  for (let seed = 1; seed <= 6; seed++) {
    const damaged = start({ party: [mon(57, 30, { moves: moves("revenge") })], wild: mon(213, 30, { moves: moves("tackle") }) }, seed).submit(move(0));
    const calm = start({ party: [mon(57, 30, { moves: moves("revenge") })], wild: mon(213, 30, { moves: moves("splash") }) }, seed).submit(move(0));
    const a = of(damaged, "damage").find((event) => event.side === "foe" && event.cause === "move")?.amount;
    const b = of(calm, "damage").find((event) => event.side === "foe" && event.cause === "move")?.amount;
    const hitFirst = of(damaged, "damage").some((event) => event.side === "player" && event.cause === "move" && event.amount > 0);
    if (hitFirst && a && b && !of(damaged, "damage").some((event) => event.critical) && !of(calm, "damage").some((event) => event.critical)) ratios.push(a / b);
  }
  assert.ok(ratios.length > 0);
  for (const ratio of ratios) assert.ok(ratio > 1.6 && ratio < 2.5, String(ratio));
});

test("Thief/Covet: o item roubado do selvagem fica com o Pokémon do jogador; selvagem não rouba; Sticky Hold", () => {
  for (const name of ["thief", "covet"]) {
    const battle = start({ party: [mon(52, 40, { moves: moves(name) })], wild: mon(16, 10, { heldItem: "oran-berry", moves: moves("splash") }) });
    const result = battle.submit(move(0));
    if (!of(result, "damage").some((event) => event.side === "foe")) continue;
    assert.ok(has(result, "stole-item"));
    assert.equal(result.party[0]!.heldItem, "oran-berry");
    assert.equal(stateOf(battle).wild.heldItem, null);
  }
  const wild = start({ party: [mon(213, 50, { heldItem: "leftovers", moves: moves("splash") })], wild: mon(52, 10, { moves: moves("thief") }) });
  const kept = wild.submit(move(0));
  assert.equal(kept.party[0]!.heldItem, "leftovers");
  assert.ok(!has(kept, "stole-item"));

  const sticky = start({ party: [mon(52, 40, { moves: moves("thief") })], wild: mon(88, 10, { abilitySlot: 1, heldItem: "nugget", moves: moves("splash") }) });
  const blocked = sticky.submit(move(0));
  if (of(blocked, "damage").some((event) => event.side === "foe")) {
    assert.equal(stateOf(sticky).wild.heldItem, "nugget");
    assert.equal(blocked.party[0]!.heldItem, null);
    assert.ok(blocked.events.some((event) => event.type === "ability" && event.ability === "sticky-hold"));
  }
});

test("Knock Off tira o item só na batalha: o efeito some, mas o item volta depois", () => {
  const battle = start({ party: [mon(213, 50, { hp: 60, heldItem: "leftovers", moves: moves("splash") })], wild: mon(68, 10, { moves: moves("knock-off") }) });
  const result = battle.submit(move(0));
  assert.ok(has(result, "knocked-off"));
  assert.ok(!result.events.some((event) => event.type === "held-item" && event.item === "leftovers"));
  assert.equal(result.party[0]!.heldItem, "leftovers");
  const next = battle.submit(move(0));
  assert.ok(!next.events.some((event) => event.type === "held-item" && event.item === "leftovers"));
  assert.equal(battle.submit({ type: "run" }).party[0]!.heldItem, "leftovers");
});

test("Knock Off zera o efeito do item em todo o cálculo (Choice Band, Macho Brace, Quick Claw)", () => {
  for (const item of ["choice-band", "macho-brace", "quick-claw", "charcoal"]) {
    const battle = start({ party: [mon(213, 50, { heldItem: item, moves: moves("splash") })], wild: mon(68, 10, { moves: moves("knock-off") }) });
    const result = battle.submit(move(0));
    assert.ok(has(result, "knocked-off"), item);
    const core = new BattleCore(data, stateOf(battle));
    const player = core.combatant("player");
    assert.equal(player.hold.effect, null, item);
    assert.equal(player.instance.heldItem, item);
    const speed = effectiveSpeed(core, "player", 0);
    assert.equal(speed, player.stats.speed, item);
  }
});

test("Trick troca os itens para sempre; o selvagem não consegue usar Trick", () => {
  const battle = start({ party: [mon(65, 40, { heldItem: "choice-band", moves: moves("trick") })], wild: mon(16, 10, { heldItem: "oran-berry", moves: moves("splash") }) });
  const result = battle.submit(move(0));
  assert.ok(has(result, "switched-items"));
  assert.equal(result.party[0]!.heldItem, "oran-berry");
  assert.equal(stateOf(battle).wild.heldItem, "choice-band");

  const wild = start({ party: [mon(213, 50, { heldItem: "leftovers", moves: moves("splash") })], wild: mon(65, 10, { moves: moves("trick") }) });
  const failed = wild.submit(move(0));
  assert.ok(of(failed, "move-failed").some((event) => event.side === "foe"));
  assert.equal(failed.party[0]!.heldItem, "leftovers");
});

test("Recycle devolve o último item consumido pelo batalhador", () => {
  let battle = start({ party: [mon(143, 40, { moves: moves("recycle") })] });
  battle = edit(battle, (state) => {
    state.usedHeldItems.player = "oran-berry";
  });
  const result = battle.submit(move(0));
  assert.ok(has(result, "found-item"));
  assert.equal(result.party[0]!.heldItem, "oran-berry");
  assert.ok(of(battle.submit(move(0)), "move-failed").some((event) => event.side === "player"));
});

test("Substitute: custa 1/4, absorve dano, bloqueia status e efeitos secundários, some ao zerar", () => {
  const battle = start({ party: [mon(143, 40, { moves: moves("substitute", "splash") })], wild: mon(25, 15, { moves: moves("thunder-wave") }) });
  const made = battle.submit(move(0));
  const maxHp = made.view.player.maxHp;
  assert.ok(has(made, "made-substitute"));
  const cost = Math.trunc(maxHp / 4);
  assert.equal(made.view.player.hp, maxHp - cost);
  assert.equal(made.view.player.status, null);
  assert.equal(stateOf(battle).volatile.player.substituteHp, cost);
  const again = battle.submit(move(0));
  assert.ok(has(again, "has-substitute"));

  const hits = start({ party: [mon(143, 40, { moves: moves("substitute", "splash") })], wild: mon(68, 40, { moves: moves("karate-chop") }) });
  const first = hits.submit(move(0));
  const hpAfterSub = first.view.player.hp;
  const second = hits.submit(move(1));
  const subHits = second.events.filter((event) => event.type === "message" && event.key === "substitute-damaged");
  assert.ok(subHits.length > 0);
  {
    assert.equal(second.view.player.hp, hpAfterSub);
    assert.ok(!of(second, "damage").some((event) => event.side === "player" && event.cause === "move"));
  }

  const weak = start({ party: [mon(143, 40, { hp: 10, moves: moves("substitute") })] });
  const tooWeak = weak.submit(move(0));
  assert.ok(has(tooWeak, "substitute-too-weak"));
  assert.equal(tooWeak.view.player.hp, 10);
});

test("Baton Pass passa estágios e Substitute para o escolhido; o selvagem falha", () => {
  let battle = start({ party: [mon(123, 40, { moves: moves("baton-pass") }), mon(143, 30, { moves: moves("splash") })], wild: mon(213, 10, { moves: moves("splash") }) });
  battle = edit(battle, (state) => {
    state.volatile.player.stages.attack = 2;
    state.volatile.player.substituteHp = 20;
    state.volatile.player.minimized = true;
  });
  const passed = battle.submit(move(0));
  assert.equal(passed.view.awaiting, "switch");
  const chosen = battle.chooseSwitch(1);
  assert.equal(chosen.view.player.partyIndex, 1);
  assert.equal(chosen.view.player.statStages.attack, 2);
  const state = stateOf(battle);
  assert.equal(state.volatile.player.substituteHp, 20);
  assert.equal(state.volatile.player.minimized, false);
  assert.equal(chosen.view.awaiting, "action");

  const alone = start({ party: [mon(123, 40, { moves: moves("baton-pass") })] });
  assert.ok(of(alone.submit(move(0)), "move-failed").some((event) => event.side === "player"));
  const wild = start({ party: [mon(213, 50, { moves: moves("splash") })], wild: mon(123, 10, { moves: moves("baton-pass") }) });
  assert.ok(of(wild.submit(move(0)), "move-failed").some((event) => event.side === "foe"));
});

test("Beat Up bate uma vez por membro saudável e sem status da equipe", () => {
  const battle = start({
    party: [mon(215, 40, { moves: moves("beat-up") }), mon(19, 20), mon(16, 20, { status: "poison" }), mon(25, 20, { hp: 0 }), mon(4, 20)],
    wild: mon(213, 60, { moves: moves("splash") }),
  });
  const result = battle.submit(move(0));
  const attacks = result.events.filter((event) => event.type === "message" && event.key === "beat-up-attack");
  assert.deepEqual(
    attacks.map((event) => (event.type === "message" ? event.params?.name : "")),
    ["Sneasel", "Rattata", "Charmander"],
  );
  assert.equal(of(result, "damage").filter((event) => event.side === "foe" && event.cause === "move").length, 3);
});

test("Magic Coat rebate Thunder Wave e Snatch rouba Swords Dance", () => {
  const coat = start({ party: [mon(65, 40, { moves: moves("magic-coat") })], wild: mon(25, 10, { moves: moves("thunder-wave") }) });
  const bounced = coat.submit(move(0));
  assert.ok(has(bounced, "move-bounced"));
  assert.equal(bounced.view.foe.status, "paralysis");
  assert.equal(bounced.view.player.status, null);

  const snatch = start({ party: [mon(215, 40, { moves: moves("snatch") })], wild: mon(19, 10, { moves: moves("swords-dance") }) });
  const stolen = snatch.submit(move(0));
  assert.ok(has(stolen, "snatched-move"));
  assert.equal(stolen.view.player.statStages.attack, 2);
  assert.equal(stolen.view.foe.statStages.attack, 0);

  const last = start({ party: [mon(213, 5, { moves: moves("magic-coat") })], wild: mon(19, 30, { moves: moves("magic-coat") }) });
  assert.ok(of(last.submit(move(0)), "move-failed").some((event) => event.side === "player"));
});

test("Mud Sport e Water Sport cortam pela metade o poder de Elétrico e Fogo", () => {
  const battle = start({ party: [mon(25, 30, { moves: moves("mud-sport", "water-sport") })] });
  const mud = battle.submit(move(0));
  assert.ok(has(mud, "sport-weakened"));
  assert.ok(of(battle.submit(move(0)), "move-failed").some((event) => event.side === "player"));
  battle.submit(move(1));
  const state = stateOf(battle);
  assert.equal(state.volatile.player.mudSport, true);
  assert.equal(state.volatile.player.waterSport, true);
  const core = new BattleCore(data, state);
  const params = (sport: boolean, type: "electric" | "fire") => ({
    attacker: core.combatant("foe"),
    defender: core.combatant("player"),
    power: 100,
    type,
    critical: false,
    defenderSide: null,
    weather: null,
    explosion: false,
    solarBeam: false,
    plusOnField: false,
    minusOnField: false,
    mudSport: sport,
    waterSport: sport,
  });
  const full = calculateBaseDamage(params(false, "electric"));
  const halved = calculateBaseDamage(params(true, "electric"));
  assert.equal(halved, calculateBaseDamage({ ...params(false, "electric"), power: 50 }));
  assert.ok(halved < full);
  assert.equal(calculateBaseDamage({ ...params(false, "fire"), mudSport: undefined, waterSport: undefined }), calculateBaseDamage({ ...params(false, "fire"), power: 50 }));
});
