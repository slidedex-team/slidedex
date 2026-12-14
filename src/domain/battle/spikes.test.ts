import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { WildBattle } from "./engine.js";
import type { BattleState } from "./state.js";

const data = await GameData.load();

function mon(species: number, level: number, moves: string[]): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 7 + level));
  return { ...base, heldItem: null, moves: moves.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 })) };
}

const state = (battle: WildBattle) => JSON.parse(battle.serialize()) as BattleState;

test("Spikes do selvagem: até 3 camadas e dano de maxHP/8, /6, /4 em quem entra (Flying não sofre)", () => {
  const { battle } = WildBattle.start(data, {
    party: [mon(143, 50, ["splash"]), mon(1, 50, ["growl"]), mon(16, 50, ["growl"])],
    wild: mon(204, 50, ["spikes"]),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 1,
  });
  for (let turn = 0; turn < 3; turn++) battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(state(battle).sides.player.spikes, 3);
  const fourth = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(fourth.events.some((event) => event.type === "move-failed" && event.side === "foe"));
  assert.equal(state(battle).sides.player.spikes, 3);

  const bulbasaur = battle.submit({ type: "switch", partyIndex: 1 });
  const hurt = bulbasaur.events.find((event) => event.type === "damage" && event.side === "player" && event.cause === "other");
  assert.ok(hurt && hurt.type === "damage");
  assert.equal(hurt.amount, Math.floor(hurt.maxHp / 4));

  const pidgey = battle.submit({ type: "switch", partyIndex: 2 });
  assert.ok(!pidgey.events.some((event) => event.type === "damage" && event.side === "player" && event.cause === "other"));
});

test("Rapid Spin tira os Spikes do próprio lado", () => {
  const { battle } = WildBattle.start(data, {
    party: [mon(7, 50, ["rapid-spin"])],
    wild: mon(204, 50, ["spikes"]),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 3,
  });
  let cleared = false;
  for (let turn = 0; turn < 6 && !cleared; turn++) {
    const result = battle.submit({ type: "move", moveIndex: 0 });
    cleared = result.events.some((event) => event.type === "message" && event.key === "spikes-blown-away");
  }
  assert.ok(cleared);
  assert.ok((state(battle).sides.player.spikes ?? 0) <= 1);
});
