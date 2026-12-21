import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { WildBattle } from "./engine.js";
import { itemKind } from "./items.js";
import type { BattleState } from "./state.js";
import type { TurnResult, WildBattleInput } from "./types.js";

const data = await GameData.load();
const SNORLAX = 143;
const VOLTORB = 100;
const PIDGEY = 16;

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, nature: "hardy", abilitySlot: 0, ...overrides };
}

function start(overrides: Partial<WildBattleInput>) {
  return WildBattle.start(data, {
    party: [mon(PIDGEY, 20, { moves: moves("splash") })],
    wild: mon(SNORLAX, 20, { moves: moves("splash") }),
    bag: { "poke-flute": 1 },
    versionGroup: "firered-leafgreen",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 11,
    ...overrides,
  }).battle;
}

const keys = (result: TurnResult) => result.events.filter((event) => event.type === "message").map((event) => (event as { key: string }).key);
const stateOf = (battle: WildBattle) => JSON.parse(battle.serialize()) as BattleState;

test("Poké Flute na batalha: acorda os dois lados e o reserva, e a flauta continua na mochila (BattleScript_UsePokeFlute)", () => {
  assert.equal(itemKind("poke-flute"), "flute");
  const battle = start({
    party: [mon(PIDGEY, 20, { moves: moves("splash"), status: "sleep" }), mon(PIDGEY, 20, { moves: moves("splash"), status: "sleep" })],
    wild: mon(SNORLAX, 20, { moves: moves("splash"), status: "sleep" }),
  });
  const result = battle.submit({ type: "item", item: "poke-flute" });
  assert.deepEqual(keys(result).slice(0, 2), ["poke-flute-played", "poke-flute-awoke"]);
  assert.ok(!result.events.some((event) => event.type === "item-used"), "HandleAction_UseItem vai direto para o script da flauta");
  const state = stateOf(battle);
  assert.deepEqual([state.party[0]!.status, state.party[1]!.status, state.wild.status], [null, null, null]);
  assert.equal(state.bag["poke-flute"], 1);
  assert.equal(state.consumed["poke-flute"] ?? 0, 0);
});

test("Poké Flute: só o selvagem dormindo é 'que música animada', mas ele acorda; Soundproof não ouve", () => {
  const catchy = start({ wild: mon(SNORLAX, 20, { moves: moves("splash"), status: "sleep" }) });
  const result = catchy.submit({ type: "item", item: "poke-flute" });
  assert.equal(keys(result)[0], "poke-flute-catchy");
  assert.equal(stateOf(catchy).wild.status, null);
  const deaf = start({ party: [mon(VOLTORB, 20, { moves: moves("splash"), status: "sleep" })] });
  assert.equal(data.species(VOLTORB)!.abilities[0], "soundproof");
  deaf.submit({ type: "item", item: "poke-flute" });
  assert.equal(stateOf(deaf).party[0]!.status, "sleep");
});
