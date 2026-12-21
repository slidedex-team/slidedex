import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { flailPower, hiddenPower, weightPower } from "./effects/extra.js";
import { effectHandler, hasEffectHandler, registerEffect, registeredEffects } from "./effects/index.js";
import { WildBattle } from "./engine.js";
import type { WildBattleInput } from "./types.js";

const data = await GameData.load();

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species + level));
  return { ...base, ...overrides };
}

function start(overrides: Partial<WildBattleInput>) {
  return WildBattle.start(data, {
    party: [mon(258, 30, { moves: moves("splash") })],
    wild: mon(263, 30, { moves: moves("splash") }),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 5,
    ...overrides,
  });
}

test("o registro normaliza o prefixo EFFECT_", () => {
  assert.equal(hasEffectHandler("EFFECT_HIT"), true);
  assert.equal(effectHandler("EFFECT_HIT"), effectHandler("HIT"));
  assert.ok(registeredEffects().includes("PROTECT"));
});

test("todos os golpes do FireRed (1 a 354) têm handler de EFFECT", () => {
  const unhandled = Array.from({ length: 354 }, (_, index) => data.move(index + 1)!).filter((move) => !hasEffectHandler(move.effect));
  assert.deepEqual(unhandled.map((move) => move.name + " " + move.effect), []);
});

/** O mesmo GameData, mas com um golpe apontando para um EFFECT que ninguém registrou. */
function withUnhandledEffect(name: string): GameData {
  const fake = Object.create(data) as GameData;
  fake.move = (query) => {
    const move = data.move(query);
    return move?.name === name ? { ...move, effect: "EFFECT_SLIDEDEX_SEM_HANDLER" } : move;
  };
  return fake;
}

test("EFFECT sem handler aplica só o dano e avisa effect-not-implemented", () => {
  const { battle } = WildBattle.start(withUnhandledEffect("tackle"), {
    party: [mon(258, 30, { moves: moves("tackle") })],
    wild: mon(263, 30, { moves: moves("splash") }),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 5,
  });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(result.events.some((event) => event.type === "message" && event.key === "effect-not-implemented" && event.params?.effect === "EFFECT_SLIDEDEX_SEM_HANDLER"));
  const hits = result.events.filter((event) => event.type === "damage" && event.side === "foe" && event.cause === "move");
  const missed = result.events.some((event) => event.type === "move-missed");
  assert.ok(hits.length === 1 || missed);
});

test("EFFECT de status sem handler não causa dano", () => {
  const { battle } = WildBattle.start(withUnhandledEffect("growl"), {
    party: [mon(258, 30, { moves: moves("growl") })],
    wild: mon(263, 30, { moves: moves("splash") }),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 5,
  });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(result.events.some((event) => event.type === "message" && event.key === "effect-not-implemented"));
  assert.ok(!result.events.some((event) => event.type === "damage" && event.side === "foe"));
});

test("registerEffect permite plugar um handler novo", () => {
  registerEffect("EFFECT_SPIKES", (ctx) => ctx.message("custom-spikes", { side: ctx.attacker }));
  const { battle } = start({ party: [mon(258, 30, { moves: moves("spikes") })] });
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(result.events.some((event) => event.type === "message" && event.key === "custom-spikes"));
  assert.ok(!result.events.some((event) => event.type === "message" && event.key === "effect-not-implemented"));
});

test("Hidden Power, Low Kick e Flail seguem as tabelas do decomp", () => {
  assert.deepEqual(hiddenPower({ hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 }), { type: "dark", power: 70 });
  assert.deepEqual(hiddenPower({ hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 }), { type: "fighting", power: 30 });
  assert.deepEqual(hiddenPower({ hp: 31, attack: 30, defense: 30, speed: 30, spAttack: 30, spDefense: 30 }), { type: "fighting", power: 70 });
  assert.equal(weightPower(99), 20);
  assert.equal(weightPower(100), 40);
  assert.equal(weightPower(2100), 120);
  assert.equal(flailPower(1, 100), 200);
  assert.equal(flailPower(100, 100), 20);
  assert.equal(flailPower(10, 100), 150);
  assert.equal(flailPower(18, 100), 100);
});

test("Teleport encerra a batalha selvagem como fuga", () => {
  const { battle } = start({ party: [mon(63, 30, { moves: moves("teleport") })] });
  assert.deepEqual(battle.submit({ type: "move", moveIndex: 0 }).outcome, { type: "fled" });
});
