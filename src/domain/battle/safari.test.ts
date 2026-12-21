import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { BattleError, WildBattle } from "./engine.js";
import type { BattleState } from "./state.js";
import type { TurnResult, WildBattleInput } from "./types.js";

const data = await GameData.load();

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number): PokemonInstance {
  return { ...createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level)), moves: moves("tackle") };
}

/** Na Safari Zone com um Pikachu na equipe contra um Rhyhorn (catchRate 120, foge 75) ou um Chansey (catchRate 30, foge 125). */
function start(wild = mon(111, 25), overrides: Partial<WildBattleInput> = {}) {
  return WildBattle.start(data, {
    party: [mon(25, 30)],
    wild,
    bag: { "poke-ball": 5 },
    versionGroup: "firered-leafgreen",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 4321,
    playerOtId: 1,
    safari: { balls: 30 },
    ...overrides,
  });
}

const stateOf = (battle: WildBattle) => JSON.parse(battle.serialize()) as BattleState;
const messages = (result: TurnResult) => result.events.flatMap((event) => (event.type === "message" ? [event.key] : []));

test("Safari: o jogador não manda Pokémon e os fatores saem da espécie (BattleStartClearSetData)", () => {
  const { battle, result } = start();
  assert.ok(!result.events.some((event) => event.type === "send-out"), "sem Vai! X!");
  assert.deepEqual(result.view.safari, { balls: 30 });
  // Rhyhorn: catchRate 120 -> 120*100/1275 = 9; safariZoneFleeRate 75 -> 5
  assert.deepEqual(stateOf(battle).safari, { balls: 30, catchFactor: 9, escapeFactor: 5, rock: 0, bait: 0 });
  assert.throws(() => battle.submit({ type: "move", moveIndex: 0 }), BattleError);
  assert.throws(() => battle.submit({ type: "item", item: "poke-ball" }), BattleError);
});

test("Safari: isca deixa comendo e mais difícil de pegar; pedra deixa bravo e mais fácil (HandleAction_ThrowBait/ThrowRock)", () => {
  const { battle } = start(mon(111, 25), { seed: 1 });
  let turn = battle.submit({ type: "safari", action: "bait" });
  assert.equal(turn.outcome, undefined);
  const safari = stateOf(battle).safari!;
  assert.equal(safari.catchFactor, 4, "9 >> 1");
  assert.ok(safari.bait >= 1 && safari.bait <= 5, "isca de 2 a 6, menos o turno observando");
  assert.equal(messages(turn)[0], "threw-bait");
  assert.ok(["safari-eating", "safari-watching"].includes(messages(turn)[1]!));
  const rocky = start(mon(111, 25), { seed: 2 });
  turn = rocky.battle.submit({ type: "safari", action: "rock" });
  assert.equal(turn.outcome, undefined);
  const angry = stateOf(rocky.battle).safari!;
  assert.equal(angry.catchFactor, 18, "9 << 1");
  assert.equal(angry.bait, 0);
  assert.deepEqual(messages(turn), ["threw-rock", "safari-angry"]);
});

test("Safari: a pedra não passa de 20 e a isca não desce de 3", () => {
  const { battle } = start(mon(111, 25), { seed: 9 });
  for (let i = 0; i < 6 && battle.awaiting === "action"; i++) battle.submit({ type: "safari", action: "rock" });
  assert.equal(stateOf(battle).safari!.catchFactor, 20);
  const baited = start(mon(111, 25), { seed: 11 });
  for (let i = 0; i < 6 && baited.battle.awaiting === "action"; i++) baited.battle.submit({ type: "safari", action: "bait" });
  assert.equal(stateOf(baited.battle).safari!.catchFactor, 3);
});

test("Safari: cada bola sai das Safari Balls, não da Mochila; a última que erra acaba o jogo (B_OUTCOME_NO_SAFARI_BALLS)", () => {
  // Chansey quase nunca é pego na primeira: com 1 bola só, o mais provável é errar
  for (let seed = 1; seed < 200; seed++) {
    const { battle } = start(mon(113, 30), { seed, safari: { balls: 1 } });
    const turn = battle.submit({ type: "safari", action: "ball" });
    assert.ok(turn.events.some((event) => event.type === "ball-thrown" && event.ball === "safari-ball"));
    assert.equal(turn.view.bag["poke-ball"], 5);
    assert.equal(turn.view.safari?.balls, 0);
    if (turn.outcome?.type === "caught") continue;
    assert.deepEqual(turn.outcome, { type: "no-safari-balls" });
    assert.ok(messages(turn).includes("out-of-safari-balls"));
    assert.equal(turn.consumedItems["safari-ball"], undefined, "a Safari Ball não sai da Mochila");
    return;
  }
  assert.fail("nenhuma semente errou a bola");
});

test("Safari: capturado vem na Safari Ball; fugir sempre dá certo; o selvagem também foge", () => {
  let caught = false;
  let fled = false;
  for (let seed = 1; seed < 400 && !(caught && fled); seed++) {
    const { battle } = start(mon(111, 25), { seed });
    const turn = battle.submit({ type: "safari", action: "ball" });
    if (turn.outcome?.type === "caught") {
      assert.equal(turn.outcome.ball, "safari-ball");
      caught = true;
    }
    if (turn.outcome?.type === "foe-fled") {
      assert.ok(messages(turn).includes("fled-from-battle"));
      fled = true;
    }
  }
  assert.ok(caught && fled);
  assert.deepEqual(start().battle.submit({ type: "run" }).outcome, { type: "fled" });
});

test("Safari: a IA (BattleAI_SetupAIData) sorteia os 4 simulatedRNG antes do if_random_safari_flee (battle_ai_script_commands.c:310 e :1825)", () => {
  const next = (value: number) => (Math.imul(value, 0x41c64e6d) + 0x6073) >>> 0;
  let differs = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { battle } = start(mon(113, 25), { seed });
    let value = stateOf(battle).rng;
    const outputs: number[] = [];
    for (let call = 0; call < 5; call++) outputs.push((value = next(value)) >>> 16);
    // Chansey: safariZoneFleeRate 125 -> 125*100/1275 = 9; sem isca nem pedra, 9*5 = 45%
    const flees = (outputs[4]! % 100 & 0xff) < 45;
    if (flees !== (outputs[0]! % 100 & 0xff) < 45) differs++;
    const turn = battle.submit({ type: "safari", action: "bait" });
    assert.equal(turn.outcome?.type === "foe-fled", flees, "semente " + seed);
  }
  assert.ok(differs > 0, "alguma semente separa o 1º do 5º Random()");
});

test("equipe e PC cheios: a bola não é lançada, nem da mochila nem a Safari Ball (BattleUseFunc_PokeBallEtc, battle_main.c:3223)", () => {
  const { battle } = start(mon(111, 25), { boxFull: true });
  const before = stateOf(battle);
  const turn = battle.submit({ type: "safari", action: "ball" });
  assert.deepEqual(messages(turn), ["box-full-catch"]);
  assert.equal(turn.outcome, undefined);
  const after = stateOf(battle);
  assert.equal(after.safari!.balls, 30, "a Safari Ball não sai");
  assert.equal(after.turn, before.turn, "o turno não passa");
  assert.equal(after.rng, before.rng, "nem o sorteio da fuga");
  const wild = WildBattle.start(data, { party: [mon(25, 30)], wild: mon(16, 3), bag: { "poke-ball": 5 }, versionGroup: "firered-leafgreen", environment: "grass", alreadyCaught: () => false, seed: 7, playerOtId: 1, boxFull: true });
  const thrown = wild.battle.submit({ type: "item", item: "poke-ball" });
  assert.deepEqual(messages(thrown), ["box-full"]);
  assert.equal(stateOf(wild.battle).bag["poke-ball"], 5, "a Poké Ball fica na mochila");
  assert.equal(stateOf(wild.battle).turn, 0);
});
