import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import type { SpriteVersionGroup } from "../games.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { attackCanceler, effectiveSpeed } from "./actions.js";
import { BattleCore } from "./core.js";
import { WildBattle } from "./engine.js";
import { MoveContext } from "./move.js";
import { NpcBattle } from "./npc.js";
import type { BattleState, TrainerBattleState } from "./state.js";
import type { FieldEvent, WildBattleInput } from "./types.js";

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };
const PIKACHU = 25;
const MEOWTH = 52;
const SLOWPOKE = 79;
const SNORLAX = 143;
const CATERPIE = 10;
const TENTACOOL = 72;

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", abilitySlot: 0, moves: moves("splash"), ...overrides };
}

/** Batalha selvagem com o estado ajustado depois da entrada. */
function wild(input: Pick<WildBattleInput, "party" | "wild"> & Partial<WildBattleInput>, adjust: (state: BattleState) => void = () => {}): WildBattle {
  const { battle } = WildBattle.start(data, {
    bag: {},
    versionGroup: "firered-leafgreen",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 1234,
    playerOtId: 1,
    ...input,
  });
  const state = stateOf(battle);
  adjust(state);
  return WildBattle.restore(data, JSON.stringify(state));
}

const stateOf = (battle: WildBattle) => JSON.parse(battle.serialize()) as BattleState;

const damageOf = (events: readonly FieldEvent[], cause: string) => events.flatMap((event) => (event.type === "damage" && event.cause === cause ? [event.side] : []));

function secondaryApplies(versionGroup: SpriteVersionGroup, roll: number): boolean {
  const state = stateOf(wild({ party: [mon(PIKACHU, 20)], wild: mon(SNORLAX, 20), versionGroup }));
  const core = new BattleCore(data, state);
  core.random = () => roll;
  new MoveContext(core, "player", data.move("thunderbolt")!, 0).setEffectWithChance({ type: "status", status: "paralysis" });
  return state.wild.status === "paralysis";
}

test("Cmd_seteffectwithchance (battle_script_commands.c:2789): no FireRed Random() % 100 <= chance, então Thunderbolt (10) paralisa com 10; no Emerald é <", () => {
  assert.equal(data.move("thunderbolt")!.effectChance, 10);
  assert.deepEqual([9, 10, 11].map((roll) => secondaryApplies("firered-leafgreen", roll)), [true, true, false]);
  assert.deepEqual([9, 10].map((roll) => secondaryApplies("emerald", roll)), [true, false]);
});

test("BattleScript_LeechSeedTurnDrain (battle_scripts_1.s:3228): a cura é o gHpDealt, não 1/8 do máximo", () => {
  const battle = wild({ party: [mon(PIKACHU, 20, { hp: 10 })], wild: mon(SNORLAX, 20) }, (state) => {
    state.wild.hp = 3;
    state.volatile.foe.seededBy = "player";
  });
  const { events, party } = battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(events.flatMap((event) => (event.type === "heal" ? [event.amount] : [])), [3]);
  assert.equal(party[0]!.hp, 13);
});

test("checkteamslost em BattleScript_DoTurnDmg (battle_scripts_1.s:3686): o selvagem cai pela queimadura e o veneno do jogador, mais lento, não age", () => {
  const battle = wild({ party: [mon(SLOWPOKE, 20, { status: "poison", hp: 30 })], wild: mon(PIKACHU, 20, { status: "burn" }) }, (state) => {
    state.wild.hp = 1;
  });
  const { events, party, outcome } = battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(damageOf(events, "status"), ["foe"]);
  assert.equal(party[0]!.hp, 30);
  assert.equal(outcome?.type, "foe-fainted");
});

test("checkteamslost em BattleScript_DamagingWeatherContinues (battle_scripts_1.s:3175): a areia para quando a batalha acaba", () => {
  const battle = wild({ party: [mon(SLOWPOKE, 20, { status: "poison", hp: 30 })], wild: mon(PIKACHU, 20) }, (state) => {
    state.wild.hp = 1;
    state.weather = { kind: "sandstorm", turns: 5, permanent: false };
  });
  const { events, party } = battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(damageOf(events, "weather"), ["foe"]);
  assert.deepEqual(damageOf(events, "status"), []);
  assert.equal(party[0]!.hp, 30);
});

test("FaintClearSetData (battle_main.c:2450): quem prendia desmaia no fim do turno e o Wrap acaba antes de machucar", () => {
  const battle = wild({ party: [mon(PIKACHU, 20, { status: "poison", hp: 1 }), mon(SNORLAX, 20)], wild: mon(SLOWPOKE, 20) }, (state) => {
    state.volatile.foe.wrap = { turns: 4, move: "wrap", by: "player" };
  });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(result.view.awaiting, "switch");
  assert.equal(result.view.foe.hp, result.view.foe.maxHp);
  assert.equal(stateOf(battle).volatile.foe.wrap, null);
});

test("ENDTURN_ORDER (battle_util.c:484): contra treinador o fim de turno segue a velocidade, não quem usou item primeiro", () => {
  const { battle } = NpcBattle.create(data, {
    format: "single",
    player: { id: "u1", name: "Ana", party: [mon(SLOWPOKE, 20, { status: "poison", hp: 20 })], otId: 1, bag: { potion: 1 } },
    trainer: { id: "TRAINER_X", name: "Rick", aiFlags: [], party: [mon(PIKACHU, 20, { status: "poison" })] },
    versionGroup: "firered-leafgreen",
    environment: "grass",
    prizeMoney: 100,
    seed: 77,
  });
  const { events } = battle.submit("player", { type: "item", item: "potion", partyIndex: 0 });
  assert.deepEqual(damageOf(events, "status"), ["foe", "player"]);
});

test("ENDTURN_ORDER usa o golpe que está agora na posição escolhida (battle_main.c:3490): o substituto não herda a prioridade do Quick Attack", () => {
  const battle = wild({
    party: [mon(SLOWPOKE, 20, { hp: 1, moves: moves("quick-attack") }), mon(SLOWPOKE, 20, { status: "burn" })],
    wild: mon(PIKACHU, 20, { status: "burn", moves: moves("swift") }),
  });
  const fainted = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(fainted.view.awaiting, "switch");
  assert.deepEqual(damageOf(battle.chooseSwitch(1).events, "status"), ["foe", "player"]);
});

test("AtkCanceller_UnableToUseMove (battle_util.c:1266 e 1451): contra o Fantasma o sono vem antes do medo e continua contando", () => {
  const battle = wild({ party: [mon(PIKACHU, 20, { status: "sleep" })], wild: mon(92, 20, { moves: moves("lick") }), ghost: "hidden" }, (state) => {
    state.sleepTurns.party[0] = 3;
  });
  const { events } = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(events.some((event) => event.type === "status-tick" && event.side === "player" && event.status === "sleep"));
  assert.ok(!events.some((event) => event.type === "message" && event.key === "ghost-too-scared"));
  assert.ok(events.some((event) => event.type === "message" && event.key === "ghost-get-out"));
  assert.equal(stateOf(battle).sleepTurns.party[0], 2);
});

test("CANCELLER_ASLEEP (battle_util.c:1289-1297): o turno dormido com Sleep Talk não vai para a equipe, e trocar devolve a contagem", () => {
  const start = () =>
    wild({ party: [mon(SNORLAX, 20, { status: "sleep", moves: moves("sleep-talk", "splash") }), mon(SLOWPOKE, 20)], wild: mon(PIKACHU, 20) }, (state) => {
      state.sleepTurns.party[0] = 4;
    });
  const talking = start();
  talking.submit({ type: "move", moveIndex: 0 });
  assert.equal(stateOf(talking).sleepTurns.party[0], 3);
  talking.submit({ type: "switch", partyIndex: 1 });
  assert.equal(stateOf(talking).sleepTurns.party[0], 4);

  const sleeping = start();
  sleeping.submit({ type: "move", moveIndex: 0 });
  sleeping.submit({ type: "move", moveIndex: 1 });
  sleeping.submit({ type: "switch", partyIndex: 1 });
  assert.equal(stateOf(sleeping).sleepTurns.party[0], 2);
});

test("CalculateMonStats (pokemon.c:2159): o PS máximo ganho com o EV da mesma batalha também soma no PS atual ao subir de nível", () => {
  // Meowth (base 40, IV 31): nível 50 = 111 * 50 / 100 + 60 = 115; com 4 EVs, nível 51 = 112 * 51 / 100 + 61 = 118
  assert.equal(data.species(CATERPIE)!.evYield.hp, 1);
  const battle = wild({
    party: [mon(MEOWTH, 50, { hp: 100, evs: { ...ZERO, hp: 3 }, experience: 51 ** 3 - 1, moves: moves("slash") })],
    wild: mon(CATERPIE, 2),
  });
  const { party } = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(party[0]!.level, 51);
  assert.equal(party[0]!.evs.hp, 4);
  assert.equal(party[0]!.hp, 100 + 118 - 115);
});

test("BattleScript_LeechSeedTurnPrintAndUpdateHp (battle_scripts_1.s:3242): com Liquid Ooze, quem perdeu PS desmaia antes de quem semeou", () => {
  const battle = wild({ party: [mon(PIKACHU, 20, { hp: 1 }), mon(SNORLAX, 20)], wild: mon(TENTACOOL, 20, { abilitySlot: 1 }) }, (state) => {
    state.wild.hp = 3;
    state.volatile.foe.seededBy = "player";
  });
  const { events } = battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(events.flatMap((event) => (event.type === "faint" ? [event.side] : [])), ["foe", "player"]);
});

test("ShouldGetStatBadgeBoost (pokemon.c:2382): contra o treinador do e-Reader só a insígnia de Speed vale (battle_main.c:3443)", () => {
  // Nível 50, IV 31, EV 0: Snorlax tem Attack 130 e Speed 50, Slowpoke tem Defense 85.
  // Tackle (35): 130 * 35 * 22 / 85 / 50 + 2 = 25, com STAB 37; com a Boulder Badge o Attack vai a 143: 27, com STAB 40.
  const start = (eReader: boolean) => {
    const { battle } = NpcBattle.create(data, {
      format: "single",
      player: { id: "u1", name: "Ana", party: [mon(SNORLAX, 50, { moves: moves("tackle") })], otId: 1, bag: {}, badges: new Array<boolean>(8).fill(true) },
      trainer: { id: "TRAINER_X", name: "Rick", aiFlags: [], party: [mon(SLOWPOKE, 50)] },
      versionGroup: "firered-leafgreen",
      environment: "grass",
      prizeMoney: 0,
      trainerTower: true,
      ...(eReader ? { eReader: true } : {}),
      seed: 77,
    });
    const core = new BattleCore(data, JSON.parse(battle.serialize()) as TrainerBattleState);
    const ctx = new MoveContext(core, "player", data.move("tackle")!, 0);
    ctx.damageCalc();
    ctx.typeCalc();
    return { damage: ctx.damage, speed: effectiveSpeed(core, "player", 0xffff) };
  };
  assert.equal(data.move("tackle")!.power, 35);
  assert.deepEqual(start(false), { damage: 40, speed: 55 });
  assert.deepEqual(start(true), { damage: 37, speed: 55 });
});

test("Cmd_adjustnormaldamage2 (battle_script_commands.c:1644): com Substitute a Focus Band não segura o dano da confusão", () => {
  const remaining = (substituteHp: number) => {
    const state = stateOf(wild({ party: [mon(PIKACHU, 20, { hp: 1, heldItem: "focus-band" }), mon(SNORLAX, 20)], wild: mon(SNORLAX, 20) }));
    state.volatile.player.confusion = 3;
    state.volatile.player.substituteHp = substituteHp;
    const core = new BattleCore(data, state);
    core.random = () => 0;
    assert.equal(attackCanceler(core, "player", data.move("splash")!), false);
    return core.hp("player");
  };
  assert.equal(remaining(0), 1);
  assert.equal(remaining(5), 0);
});
