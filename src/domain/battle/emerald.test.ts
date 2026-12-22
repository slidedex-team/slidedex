import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { SpriteVersionGroup } from "../games.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { battleData } from "./data.js";
import { BattleError, pokeblockGain, WildBattle } from "./engine.js";
import { NpcBattle } from "./npc.js";
import type { BattleState, TrainerBattleState } from "./state.js";
import type { BattleAction, FieldEvent, Pokeblock, WildBattleInput } from "./types.js";

/** As diferenças do Emerald (docs/hoenn-batalha.md): cada uma no Emerald e, ao lado, o FireRed como sempre foi. */

const data = await GameData.load();
const GAMES = ["emerald", "firered-leafgreen"] as const satisfies readonly SpriteVersionGroup[];
const SPLASH = { type: "move", moveIndex: 0 } as const;
const IVS = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 31 + level));
  return { ...base, ivs: { ...IVS }, nature: "hardy", heldItem: null, status: null, ...overrides };
}

function ability(species: number, name: string): { abilitySlot: 0 | 1 } {
  return { abilitySlot: data.species(species)!.abilities.indexOf(name) as 0 | 1 };
}

function wild(versionGroup: SpriteVersionGroup, overrides: Partial<WildBattleInput>, seed = 7) {
  return WildBattle.start(data, {
    party: [mon(258, 30, { moves: moves("splash") })],
    wild: mon(263, 30, { moves: moves("splash") }),
    bag: {},
    versionGroup,
    environment: "grass",
    alreadyCaught: () => false,
    seed,
    playerOtId: 1,
    ...overrides,
  }).battle;
}

function double(versionGroup: SpriteVersionGroup, player: PokemonInstance[], foe: PokemonInstance[], seed = 3) {
  return NpcBattle.create(data, {
    format: "double",
    player: { id: "u1", name: "Ana", party: player, otId: 1 },
    trainer: { id: "t", name: "Gêmeas", party: foe, aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"], items: [] },
    versionGroup,
    environment: "grass",
    prizeMoney: 100,
    seed,
  }).battle;
}

const stateOf = (battle: WildBattle) => JSON.parse(battle.serialize()) as BattleState;
const keys = (events: readonly FieldEvent[]) => events.flatMap((event) => (event.type === "message" ? [event.key] : []));
const used = (events: readonly FieldEvent[], side: string) => events.flatMap((event) => (event.type === "move-used" && event.side === side ? [event.move] : []));

test("Kinesis: o Magic Coat devolve no FireRed e não no Emerald (battle_moves.h:1755)", () => {
  const bounced = GAMES.map((game) => {
    const battle = wild(game, { party: [mon(65, 50, { moves: moves("kinesis") })], wild: mon(202, 50, { moves: moves("magic-coat") }) });
    return keys(battle.submit(SPLASH).events).includes("move-bounced");
  });
  assert.deepEqual(bounced, [false, true]);
});

test("Nature Power: 95 de precisão no Emerald e 0 no FireRed (battle_moves.h:3479); os outros golpes são os mesmos", () => {
  assert.equal(battleData(data, "emerald").move("nature-power")!.accuracy, 95);
  assert.equal(battleData(data, "firered-leafgreen").move("nature-power")!.accuracy, 0);
  const changed = data.allMoves.filter((move) => JSON.stringify(battleData(data, "emerald").move(move.name)) !== JSON.stringify(move)).map((move) => move.name);
  assert.deepEqual(changed.sort(), ["kinesis", "nature-power", "snatch"]);
  assert.equal(battleData(data, "emerald").species(25)!.name, "pikachu");
});

test("Snatch: o Mirror Move copia no Emerald e falha no FireRed (battle_moves.h:3770)", () => {
  const copied = GAMES.map((game) => {
    const battle = wild(game, { party: [mon(16, 50, { moves: moves("mirror-move") })], wild: mon(215, 50, { moves: moves("snatch") }) });
    battle.submit(SPLASH);
    return used(battle.submit(SPLASH).events, "player");
  });
  assert.deepEqual(copied, [["mirror-move", "snatch"], ["mirror-move"]]);
});

test("Teeter Dance na dupla: quem já caiu é pulado e os outros ficam confusos (battle_scripts_1.s:2583)", () => {
  const battle = double(
    "emerald",
    [mon(327, 60, { moves: moves("teeter-dance") }), mon(101, 100, { moves: moves("quick-attack") })],
    [mon(263, 5, { moves: moves("splash") }), mon(143, 60, { moves: moves("splash") })],
  );
  battle.submit("player", { type: "move", moveIndex: 0 });
  const { events } = battle.submit("player2", { type: "move", moveIndex: 0, target: "foe" });
  const start = events.findIndex((event) => event.type === "move-used" && event.move === "teeter-dance");
  assert.ok(events.slice(0, start).some((event) => event.type === "faint" && event.side === "foe"), "o Zigzagoon caiu antes");
  const after = events.slice(start + 1);
  assert.ok(!after.some((event) => (event.type === "confused" || event.type === "move-missed" || event.type === "move-failed") && event.side === "foe"));
});

test("Thief contra Sticky Hold: diz que não funcionou, e quem caiu desmaia na hora (battle_script_commands.c:2767)", () => {
  const battle = wild("emerald", { party: [mon(302, 80, { moves: moves("thief") })], wild: mon(88, 5, { moves: moves("splash"), heldItem: "nugget", ...ability(88, "sticky-hold") }) });
  const { events } = battle.submit(SPLASH);
  const sticky = events.findIndex((event) => event.type === "ability" && event.ability === "sticky-hold" && event.message === "made-ineffective");
  const faint = events.findIndex((event) => event.type === "faint" && event.side === "foe");
  assert.ok(sticky >= 0 && faint > sticky, JSON.stringify(events.map((event) => event.type)));
});

test("Teleport e Roar no selvagem: o Emerald guarda quem usou (setoutcomeonteleport, battle_scripts_1.s:1937 e 3331)", () => {
  const cases = [
    { party: [mon(63, 50, { moves: moves("teleport") })], wild: mon(263, 5, { moves: moves("splash") }), outcome: "fled", by: "player" },
    { party: [mon(143, 5, { moves: moves("splash") })], wild: mon(63, 50, { moves: moves("teleport") }), outcome: "foe-fled", by: "foe" },
    { party: [mon(59, 50, { moves: moves("roar") })], wild: mon(263, 5, { moves: moves("splash") }), outcome: "foe-fled", by: "player" },
    { party: [mon(263, 5, { moves: moves("splash") })], wild: mon(59, 50, { moves: moves("roar") }), outcome: "fled", by: "foe" },
  ];
  for (const { party, wild: foe, outcome, by } of cases) {
    for (const game of GAMES) {
      const battle = wild(game, { party, wild: foe });
      assert.deepEqual(battle.submit(SPLASH).outcome, { type: outcome });
      assert.equal(stateOf(battle).teleportedBy, game === "emerald" ? by : undefined);
    }
  }
});

test("Quem entra só apaga o último golpe recebido dos adversários no Emerald; no FireRed, o do parceiro também (battle_main.c:3240)", () => {
  const taken = GAMES.map((game) => {
    const battle = double(
      game,
      [mon(143, 60, { moves: moves("splash") }), mon(143, 60, { moves: moves("splash") }), mon(143, 60, { moves: moves("splash") })],
      [mon(263, 20, { moves: moves("splash") }), mon(263, 20, { moves: moves("splash") })],
    );
    const state = JSON.parse(battle.serialize()) as TrainerBattleState;
    state.volatile.player.lastTakenMove = "tackle";
    state.volatile.foe.lastTakenMove = "tackle";
    const restored = NpcBattle.restore(data, JSON.stringify(state));
    restored.submit("player", { type: "move", moveIndex: 0 });
    restored.submit("player2", { type: "switch", partyIndex: 2 });
    const { volatile } = JSON.parse(restored.serialize()) as TrainerBattleState;
    return [volatile.player.lastTakenMove, volatile.foe.lastTakenMove];
  });
  assert.deepEqual(taken, [["tackle", null], [null, null]]);
});

const LAX: Pokeblock = { color: "red", spicy: 10, dry: 0, sweet: 0, bitter: 0, sour: 0, feel: 20 };

function safari(overrides: Partial<WildBattleInput> = {}, seed = 4321, pokeblocks: Pokeblock[] = []) {
  return wild("emerald", { party: [mon(25, 30)], wild: mon(111, 25, { nature: "adamant" }), safari: { balls: 30, pokeblocks }, ...overrides }, seed);
}

/** Joga a mesma ação até a semente em que o selvagem não foge em nenhum dos turnos. */
function stays(actions: BattleAction[], pokeblocks: Pokeblock[] = [], overrides: Partial<WildBattleInput> = {}) {
  for (let seed = 1; seed < 5000; seed++) {
    const battle = safari(overrides, seed, pokeblocks);
    const results = [];
    for (const action of actions) {
      results.push(battle.submit(action));
      if (battle.outcome) break;
    }
    if (!battle.outcome) return { battle, results };
  }
  throw new Error("o selvagem fugiu em todas as sementes");
}

test("Safari do Emerald: a fuga começa em 3 para qualquer espécie e não há isca nem pedra (battle_main.c:3116)", () => {
  for (const species of [111, 113]) {
    const state = stateOf(safari({ wild: mon(species, 25) }));
    assert.equal(state.safari!.escapeFactor, 3);
    assert.equal(state.safari!.catchFactor, Math.floor((data.species(species)!.catchRate * 100) / 1275));
  }
  assert.throws(() => safari().submit({ type: "safari", action: "bait" }), BattleError);
  assert.throws(() => safari().submit({ type: "safari", action: "rock" }), BattleError);
  assert.throws(() => safari().submit({ type: "safari", action: "pokeblock", index: 0 }), BattleError);
  const kanto = wild("firered-leafgreen", { party: [mon(25, 30)], safari: { balls: 30 } });
  assert.throws(() => kanto.submit({ type: "safari", action: "near" }), BattleError);
});

test("Safari do Emerald: chegar perto soma 4, 3, 2 e 1 na captura e 4 na fuga, até 20 (battle_util.c:75 e 590)", () => {
  const near = { type: "safari", action: "near" } as const;
  const { battle, results } = stays([near, near, near, near, near]);
  assert.deepEqual(results.map((result) => keys(result.events)[0]), ["crept-closer", "crept-closer", "crept-closer", "cant-get-closer", "cant-get-closer"]);
  // Rhyhorn: 120 * 100 / 1275 = 9; 9 + 4 + 3 + 2 + 1 + 1
  assert.equal(stateOf(battle).safari!.catchFactor, 20);
  assert.equal(stateOf(battle).safari!.escapeFactor, 20);
  assert.equal(stateOf(stays([near, near]).battle).safari!.catchFactor, 16);
  assert.equal(stateOf(stays([near, near]).battle).safari!.escapeFactor, 11);
});

test("Safari do Emerald: o Pokéblock baixa a fuga pelo gosto e pelas vezes, sai do estojo, e a fuga pode chegar a 0 (battle_util.c:52 e 561)", () => {
  const throwIt = { type: "safari", action: "pokeblock", index: 0 } as const;
  const near = { type: "safari", action: "near" } as const;
  // Adamant gosta do ardido (Attack) e não gosta do seco (Sp. Atk)
  assert.equal(pokeblockGain("adamant", LAX), 10);
  assert.equal(pokeblockGain("adamant", { ...LAX, spicy: 0, dry: 5 }), -5);
  assert.equal(pokeblockGain("hardy", LAX), 0);
  const factor = (actions: BattleAction[], pokeblocks: Pokeblock[], nature: PokemonInstance["nature"] = "adamant") =>
    stateOf(stays(actions, pokeblocks, { wild: mon(111, 25, { nature }) }).battle).safari!.escapeFactor;
  const three = [LAX, LAX, LAX, LAX];
  // 3 + 4 + 4 = 11; adorou: -5, -3, -2, -2
  assert.equal(factor([near, near, throwIt], three), 6);
  assert.equal(factor([near, near, throwIt, throwIt], three), 3);
  assert.equal(factor([near, near, throwIt, throwIt, throwIt], three), 1);
  // curioso: -3, -2, -1
  assert.equal(factor([near, near, throwIt, throwIt], three, "hardy"), 6);
  // ignorou: não muda
  assert.equal(factor([near, throwIt], [{ ...LAX, spicy: 0, dry: 5 }]), 7);
  // sem o BUGFIX: 3 - 3 = 0, e com 0 ele nunca mais foge
  const zero = stays([throwIt], three, { wild: mon(111, 25, { nature: "hardy" }) }).battle;
  assert.equal(stateOf(zero).safari!.escapeFactor, 0);
  assert.equal(zero.view().safari!.pokeblocks!.length, 3);
  const { results } = stays([throwIt], [LAX]);
  assert.deepEqual(keys(results[0]!.events), ["threw-pokeblock", "pokeblock-enthralled", "safari-watching"]);
});

test("Batalha do Prof. Birch: não dá para fugir, ninguém acerta crítico e o Zigzagoon foge com o HP do jogador em 20% (battle_main.c:4078, battle_script_commands.c:1281)", () => {
  const start = (hp: number, seed: number) => {
    const lead = mon(258, 5, { moves: moves("tackle") });
    return wild("emerald", { party: [{ ...lead, hp }], wild: mon(263, 2, { moves: moves("tackle", "growl") }), firstBattle: true }, seed);
  };
  const run = start(19, 1).submit({ type: "run" });
  assert.deepEqual(keys(run.events), ["dont-leave-birch"]);
  assert.equal(run.outcome, undefined);
  for (let seed = 1; seed <= 60; seed++) {
    const { events } = start(19, seed).submit(SPLASH);
    assert.ok(!events.some((event) => event.type === "damage" && event.critical), "semente " + seed);
  }
  const max = start(1, 1).view().player.maxHp;
  assert.deepEqual(start(Math.floor(max / 5), 2).submit({ type: "move", moveIndex: 0 }).outcome?.type, "foe-fled");
});
