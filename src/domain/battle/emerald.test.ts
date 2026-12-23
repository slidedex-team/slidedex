import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { SpriteVersionGroup } from "../games.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { battleData } from "./data.js";
import { BattleError, pokeblockGain, WildBattle } from "./engine.js";
import { NpcBattle, type NpcBattleInput } from "./npc.js";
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

function twoTrainers(player: PokemonInstance[], a: PokemonInstance[], b: PokemonInstance[], partner?: PokemonInstance[], overrides: Partial<NpcBattleInput> = {}, seed = 5) {
  return NpcBattle.create(data, {
    format: "double",
    player: { id: "u1", name: "Ana", party: player, otId: 1 },
    trainer: { id: "maxie", name: "Maxie", party: a, aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"], items: ["potion"] },
    trainer2: { id: "tabitha", name: "Tabitha", party: b, aiFlags: ["AI_SCRIPT_TRY_TO_FAINT"], items: ["super-potion"] },
    ...(partner ? { partner: { id: "steven", name: "Steven", party: partner } } : {}),
    versionGroup: "emerald",
    environment: "building",
    prizeMoney: 300,
    seed,
    ...overrides,
  });
}

const npcStateOf = (battle: NpcBattle) => JSON.parse(battle.serialize()) as TrainerBattleState;

/** Joga até o fim com o primeiro golpe em quem estiver de pé e o primeiro substituto. */
function playOut(battle: NpcBattle, events: FieldEvent[] = []): FieldEvent[] {
  for (let step = 0; step < 200 && battle.awaiting !== "finished"; step++) {
    const request = battle.requests()[0];
    if (battle.awaiting === "move-learn") events.push(...battle.resolveMoveLearn(null).events);
    else if (request!.kind === "switch") events.push(...battle.chooseSwitch(request!.position, request!.switchTo[0]!).events);
    else {
      const target = request!.moves[0]!.targets.find((position) => position.startsWith("foe"));
      events.push(...battle.submit(request!.position, { type: "move", moveIndex: 0, ...(target ? { target } : {}) }).events);
    }
  }
  assert.equal(battle.awaiting, "finished");
  return events;
}

test("Dois treinadores no Emerald: um Pokémon de cada, até três por treinador, IA somada, itens só do primeiro (battle_main.c:1982, battle_ai_script_commands.c:283 e 373)", () => {
  const team = () => [mon(261, 10, { moves: moves("splash") }), mon(263, 10, { moves: moves("splash") }), mon(265, 10, { moves: moves("splash") }), mon(270, 10, { moves: moves("splash") })];
  const { battle, result } = twoTrainers([mon(258, 40, { moves: moves("water-gun") }), mon(255, 40, { moves: moves("ember") })], team(), team());
  assert.deepEqual(result.events.flatMap((event) => (event.type === "message" && event.key === "two-trainers-battle-start" ? [event.params] : [])), [{ trainer: "Maxie", trainer2: "Tabitha" }]);
  const state = npcStateOf(battle);
  assert.equal(state.format, "double");
  assert.deepEqual(state.trainers.map((trainer) => trainer.party.length), [2, 3, 3]);
  assert.deepEqual(state.positions.foe2, { trainer: 2, partyIndex: 0 });
  assert.equal(state.npc!.aiFlags, npcStateOf(double("emerald", [mon(258, 5), mon(255, 5)], [mon(261, 5)])).npc!.aiFlags | 2);
  assert.deepEqual(state.npc!.history.trainerItems, ["potion", null, null, null]);
  assert.throws(() => twoTrainers([mon(258, 5), mon(255, 5)], team(), team(), undefined, { versionGroup: "firered-leafgreen" }), BattleError);
  assert.throws(() => twoTrainers([mon(258, 5)], team(), team(), undefined, { format: "single" }), BattleError);
});

test("Dois treinadores no Emerald: cada um só manda os seus, os dois primeiros dão EXP e o prêmio sai uma vez (battle_script_commands.c:3252, battle_scripts_1.s:2924)", () => {
  const weak = (species: number) => mon(species, 5, { moves: moves("splash") });
  const { battle } = twoTrainers([mon(258, 60, { moves: moves("water-gun") }), mon(255, 60, { moves: moves("ember") })], [weak(261), weak(263)], [weak(265), weak(270)]);
  const events = playOut(battle);
  const sent = events.flatMap((event) => (event.type === "send-out" ? [event.side + ":" + event.partyIndex] : []));
  assert.deepEqual([...sent].sort(), ["foe2:1", "foe:1"]);
  // quatro derrotados (os dois índices 0 de cada treinador inclusive), cada um com EXP para os dois
  assert.equal(events.filter((event) => event.type === "exp-gained").length, 8);
  assert.deepEqual(npcStateOf(battle).npc!.expGiven.sort(), [0, 1, 3, 4]);
  assert.equal(battle.npcResult!.victory, true);
  assert.equal(battle.npcResult!.prizeMoney, 300);
  assert.deepEqual(keys(events).filter((key) => key.endsWith("defeated")), ["two-trainers-defeated"]);
});

test("Dois treinadores no Emerald: o Roar puxa só da metade do dono (battle_script_commands.c:7258)", () => {
  const foe = (species: number) => mon(species, 20, { moves: moves("splash") });
  const roar = (b: PokemonInstance[], seed: number) => {
    const { battle } = twoTrainers([mon(258, 60, { moves: moves("roar") }), mon(255, 60, { moves: moves("splash") })], [foe(261)], b, undefined, {}, seed);
    battle.submit("player", { type: "move", moveIndex: 0, target: "foe" });
    const alone = battle.submit("player2", { type: "move", moveIndex: 0 }).events;
    battle.submit("player", { type: "move", moveIndex: 0, target: "foe2" });
    return [alone, battle.submit("player2", { type: "move", moveIndex: 0 }).events] as const;
  };
  for (let seed = 1; seed <= 10; seed++) {
    const [alone, reserve] = roar([foe(263), foe(265)], seed);
    // o primeiro treinador só tem um: falha mesmo com a reserva do outro
    assert.ok(!alone.some((event) => event.type === "send-out"), "semente " + seed);
    assert.deepEqual(reserve.flatMap((event) => (event.type === "send-out" ? [[event.side, event.partyIndex]] : [])), [["foe2", 1]]);
  }
});

test("Heal Bell com dois treinadores cura as duas equipes do lado (battle_script_commands.c:8417)", () => {
  const { battle } = twoTrainers(
    [mon(258, 20, { moves: moves("splash") }), mon(255, 20, { moves: moves("splash") })],
    [mon(300, 20, { moves: moves("heal-bell"), status: "poison" }), mon(261, 20, { status: "burn" })],
    [mon(263, 20, { moves: moves("splash") }), mon(265, 20, { status: "paralysis" })],
  );
  battle.submit("player", { type: "move", moveIndex: 0 });
  battle.submit("player2", { type: "move", moveIndex: 0 });
  assert.deepEqual(npcStateOf(battle).trainers.slice(1).map((trainer) => trainer.party.map((member) => member.status)), [[null, null], [null, null]]);
});

test("Com o Steven: ele manda primeiro, joga pela IA e ganha EXP; o jogador só escolhe o dele (battle_controller_player_partner.c:1500, battle_script_commands.c:3225)", () => {
  const foe = (species: number) => mon(species, 20, { moves: moves("splash") });
  const steven = [mon(375, 42, { moves: moves("psychic"), otId: 61226 }), mon(227, 43, { moves: moves("steel-wing"), otId: 61226 })];
  const { battle, result } = twoTrainers([mon(258, 40, { moves: moves("splash") })], [foe(261), foe(263)], [foe(265), foe(270)], steven);
  assert.equal(npcStateOf(battle).format, "multi");
  assert.deepEqual(npcStateOf(battle).npc!.history.itemsNo, 0);
  assert.deepEqual(result.events.flatMap((event) => (event.type === "send-out" ? [event.side] : [])), ["foe", "foe2", "player2", "player"]);
  assert.deepEqual(battle.requests().map((request) => request.position), ["player"]);
  const events = playOut(battle);
  assert.ok(used(events, "player2").length >= 4);
  assert.equal(battle.npcResult!.victory, true);
  // índices de gPlayerParty: 0 é o do jogador e 3 o primeiro do Steven, sem o bônus de Pokémon trocado
  const gained = events.flatMap((event) => (event.type === "exp-gained" ? [[event.partyIndex, event.amount] as const] : []));
  assert.deepEqual([...new Set(gained.map(([index]) => index))].sort(), [0, 3]);
  assert.equal(gained.find(([index]) => index === 0)![1], gained.find(([index]) => index === 3)![1]);
  assert.ok(!keys(events).includes("exp-boosted"));
  assert.ok(battle.parties().steven![0]!.experience > steven[0]!.experience);
});

test("Com o Steven: a batalha acaba quando os do jogador caem, e ele troca sozinho quando o dele cai (Cmd_checkteamslost, battle_script_commands.c:3543)", () => {
  const strong = (species: number) => mon(species, 60, { moves: moves("tackle") });
  const lost = twoTrainers([{ ...mon(258, 5, { moves: moves("splash") }), hp: 1 }], [strong(262)], [strong(264)], [mon(376, 100, { moves: moves("splash") })]).battle;
  playOut(lost);
  assert.equal(lost.outcome!.type, "won");
  assert.equal(lost.npcResult!.victory, false);
  assert.ok(lost.view().positions.player2!.hp > 0);
  const replaced = twoTrainers([mon(376, 100, { moves: moves("splash") })], [strong(262)], [strong(264)], [{ ...mon(375, 5, { moves: moves("splash") }), hp: 1 }, mon(227, 100, { moves: moves("splash") })]).battle;
  const events: FieldEvent[] = [];
  for (let turn = 0; turn < 20 && !events.some((event) => event.type === "send-out"); turn++) events.push(...replaced.submit("player", { type: "move", moveIndex: 0 }).events);
  assert.deepEqual(events.flatMap((event) => (event.type === "send-out" ? [[event.side, event.partyIndex]] : [])), [["player2", 1]]);
  assert.equal(replaced.awaiting, "action");
  assert.throws(() => twoTrainers([mon(258, 5), mon(258, 5), mon(258, 5), mon(258, 5)], [strong(262)], [strong(264)], [strong(376)]), BattleError);
});

test("Clima do mapa: a batalha começa com ele, antes das habilidades, e ele não passa (ABILITYEFFECT_SWITCH_IN_WEATHER, battle_util.c:2476)", () => {
  const input = {
    party: [mon(258, 30, { moves: moves("splash") })],
    wild: mon(263, 30, { moves: moves("splash") }),
    bag: {},
    versionGroup: "emerald" as const,
    environment: "sand" as const,
    alreadyCaught: () => false,
    seed: 7,
    playerOtId: 1,
  };
  const { battle, result } = WildBattle.start(data, { ...input, weather: "sandstorm" });
  assert.deepEqual(result.events.filter((event) => event.type === "weather"), [{ type: "weather", weather: "sandstorm", state: "field" }]);
  assert.equal(result.view.weather, "sandstorm");
  for (let turn = 0; turn < 6; turn++) battle.submit(SPLASH);
  assert.equal(stateOf(battle).weather?.kind, "sandstorm");
  assert.equal(stateOf(battle).fieldWeather, undefined);
  assert.equal(WildBattle.start(data, input).result.view.weather, null);
  // o Drizzle entra depois e troca a areia pela chuva
  const kyogre = WildBattle.start(data, { ...input, weather: "sandstorm", wild: mon(382, 30, { moves: moves("splash") }) });
  assert.deepEqual(kyogre.result.events.flatMap((event) => (event.type === "weather" ? [event.weather] : [])), ["sandstorm", "rain"]);
  const trainer = NpcBattle.create(data, {
    format: "single",
    player: { id: "u1", name: "Ana", party: input.party, otId: 1 },
    trainer: { id: "t", name: "Dusty", party: [input.wild], aiFlags: [], items: [] },
    versionGroup: "emerald",
    environment: "sand",
    prizeMoney: 100,
    seed: 3,
    weather: "sun",
  });
  assert.equal(trainer.result.view.weather, "sun");
});

test("Future Sight: só no Emerald a IA vê que o golpe já está marcado e não repete (battle_script_commands.c:8937)", () => {
  const repeats = GAMES.map((versionGroup) => {
    let count = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { battle } = NpcBattle.create(data, {
        format: "single",
        player: { id: "u1", name: "Ana", party: [mon(143, 60, { moves: moves("splash") })], otId: 1 },
        trainer: { id: "t", name: "Rick", party: [mon(178, 30, { moves: moves("future-sight", "splash") })], aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"], items: [] },
        versionGroup,
        environment: "grass",
        prizeMoney: 100,
        seed,
      });
      const used = [0, 1].map(() => battle.submit("player", SPLASH).events.some((event) => event.type === "move-used" && event.side === "foe" && event.move === "future-sight"));
      if (used[0] && used[1]) count++;
    }
    return count;
  });
  assert.equal(repeats[0], 0);
  assert.ok(repeats[1]! > 0);
});

test("Memória da IA: no Emerald o golpe visto some quando o Pokémon sai; no FireRed fica (ClearBattlerMoveHistory, battle_main.c:3260)", () => {
  const seen = GAMES.map((versionGroup) => {
    const { battle } = NpcBattle.create(data, {
      format: "single",
      player: { id: "u1", name: "Ana", party: [mon(258, 30, { moves: moves("growl") }), mon(263, 30, { moves: moves("splash") })], otId: 1 },
      trainer: { id: "t", name: "Rick", party: [mon(265, 30, { moves: moves("splash") })], aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"], items: [] },
      versionGroup,
      environment: "grass",
      prizeMoney: 100,
      seed: 3,
    });
    const memory = () => (JSON.parse(battle.serialize()) as TrainerBattleState).npc!.history.usedMoves.slice(0, 4).some(Boolean);
    // a IA anota o golpe ao escolher o dela no turno seguinte
    battle.submit("player", SPLASH);
    battle.submit("player", SPLASH);
    const before = memory();
    battle.submit("player", { type: "switch", partyIndex: 1 });
    return [before, memory()];
  });
  assert.deepEqual(seen, [[true, false], [true, true]]);
});
