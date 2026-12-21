import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { WildBattle } from "./engine.js";
import type { TurnResult, WildBattleInput } from "./types.js";

const data = await GameData.load();

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  return { ...createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level)), ...overrides };
}

/** Pikachu nível 30 (Intimidate não, Static) contra um Gastly ou o Marowak da Pokémon Tower. */
function start(ghost: WildBattleInput["ghost"], overrides: Partial<WildBattleInput> = {}) {
  return WildBattle.start(data, {
    party: [mon(25, 30, { moves: moves("thunderbolt", "quick-attack") })],
    wild: mon(92, 18, { moves: moves("lick", "night-shade") }),
    bag: { "poke-ball": 3, "poke-doll": 1 },
    versionGroup: "firered-leafgreen",
    environment: "building",
    alreadyCaught: () => true,
    seed: 77,
    playerOtId: 1,
    ...(ghost ? { ghost } : {}),
    ...overrides,
  });
}

const messages = (result: TurnResult) => result.events.flatMap((event) => (event.type === "message" ? [event.key] : []));

test("Fantasma sem a Silph Scope: aparece como Fantasma e ninguém consegue atacar (CANCELLER_GHOST)", () => {
  const { battle, result } = start("hidden");
  assert.equal(result.view.foe.name, "Fantasma");
  assert.equal(result.view.foe.ghost, "hidden");
  assert.equal(result.view.foe.gender, "genderless");
  const opening = result.events.find((event) => event.type === "battle-start");
  assert.equal(opening?.type === "battle-start" && opening.foe.ghost, "hidden");
  const hp = result.view.foe.hp;
  const turn = battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(messages(turn).sort(), ["ghost-get-out", "ghost-too-scared"]);
  assert.ok(!turn.events.some((event) => event.type === "move-used"), "nenhum golpe sai");
  assert.equal(turn.view.foe.hp, hp);
  assert.equal(turn.view.player.hp, turn.view.player.maxHp);
  assert.equal(turn.view.player.moves[0]!.pp, data.move("thunderbolt")!.pp, "o PP não é gasto");
});

test("Fantasma: a bola desvia e é gasta; fugir sempre dá certo", () => {
  const { battle } = start("hidden");
  const ball = battle.submit({ type: "item", item: "poke-ball" });
  assert.ok(messages(ball).includes("ghost-dodged-ball"));
  assert.ok(!ball.events.some((event) => event.type === "ball-thrown"));
  assert.equal(ball.consumedItems["poke-ball"], 1);
  assert.equal(ball.outcome, undefined);
  // Gastly bem mais rápido que um Pikachu lento: mesmo assim a fuga dá certo
  const slow = start("hidden", { party: [mon(25, 5, { moves: moves("thunder-shock") })], wild: mon(92, 40, { moves: moves("lick") }) });
  const run = slow.battle.submit({ type: "run" });
  assert.deepEqual(run.outcome, { type: "fled" });
});

test("Marowak com a Silph Scope: a Silph Scope revela o Fantasma, dá para lutar mas não para capturar", () => {
  const { battle, result } = start("unveiled", { party: [mon(131, 50, { moves: moves("surf", "body-slam") })], wild: mon(105, 30, { moves: moves("bone-club") }) });
  assert.equal(result.view.foe.name, "Marowak");
  assert.deepEqual(messages(result), ["silph-scope-unveiled", "ghost-was"]);
  const ball = battle.submit({ type: "item", item: "poke-ball" });
  assert.ok(messages(ball).includes("ghost-dodged-ball"));
  const turn = battle.submit({ type: "move", moveIndex: 1 });
  assert.ok(turn.events.some((event) => event.type === "move-used" && event.side === "player"));
  assert.ok(!messages(turn).includes("ghost-too-scared"));
});

test("Fantasma: o Poké Doll ainda tira o jogador da batalha", () => {
  const { battle } = start("hidden");
  assert.deepEqual(battle.submit({ type: "item", item: "poke-doll" }).outcome, { type: "fled" });
});

test("Fantasma sem a Silph Scope: a tempestade de areia não machuca o lado dele (Cmd_weatherdamage)", () => {
  const sandstorm = (ghost: WildBattleInput["ghost"]) => {
    const { battle, result } = start(ghost, { party: [mon(248, 40, { moves: moves("splash") })] });
    assert.ok(result.events.some((event) => event.type === "weather" && event.weather === "sandstorm" && event.state === "start"), "Sand Stream ainda age na entrada");
    return battle.submit({ type: "move", moveIndex: 0 }).events.filter((event) => event.type === "damage" && event.side === "foe" && event.cause === "weather");
  };
  assert.deepEqual(sandstorm("hidden"), []);
  assert.equal(sandstorm(undefined).length, 1, "o mesmo Gastly sem ser Fantasma sofre");
});
