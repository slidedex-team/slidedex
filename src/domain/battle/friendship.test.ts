import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { adjustFriendship, isLeagueTrainerClass, type FriendshipEvent } from "./friendship.js";

const data = await GameData.load();

function mon(friendship: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  return { ...createPokemon(data, { species: 25, level: 10, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null, metLocation: "Viridian Forest" }, seededRng(1)), friendship, ...overrides };
}

const after = (event: FriendshipEvent, friendship: number, location?: string, overrides: Partial<PokemonInstance> = {}) => adjustFriendship(data, mon(friendship, overrides), event, location);

test("sFriendshipEventDeltas (pokemon.c:1618): LEAGUE_BATTLE 3/2/1, LEARN_TMHM 1/1/0 e WALKING 1/1/1 pelas faixas 0-99, 100-199 e 200-255", () => {
  assert.deepEqual([50, 150, 220].map((friendship) => after("league-battle", friendship)), [53, 152, 221]);
  assert.deepEqual([50, 150, 220].map((friendship) => after("learn-tmhm", friendship)), [51, 151, 220]);
  assert.deepEqual([50, 150, 220].map((friendship) => after("walking", friendship)), [51, 151, 221]);
});

test("AdjustFriendship (pokemon.c:5489-5503): ganho positivo soma +1 com Luxury Ball e +1 no lugar onde foi encontrado; perda e ganho zero não", () => {
  assert.equal(after("grow-level", 50, "Viridian Forest"), 56);
  assert.equal(after("grow-level", 50, "Route 2"), 55);
  assert.equal(after("league-battle", 50, "Viridian Forest", { ball: "luxury-ball" }), 55);
  assert.equal(after("learn-tmhm", 220, "Viridian Forest", { ball: "luxury-ball" }), 220);
  assert.equal(after("faint-small", 50, "Viridian Forest", { ball: "luxury-ball" }), 49);
  // Soothe Bell: 150 * 3 / 100 = 4, mais o lugar
  assert.equal(after("league-battle", 50, "Viridian Forest", { heldItem: "soothe-bell" }), 55);
  assert.equal(after("walking", 255, "Viridian Forest"), 255);
});

test("AdjustFriendship ignora ovos (SPECIES_EGG): a amizade deles é o contador de chocar", () => {
  assert.equal(after("league-battle", 20, undefined, { isEgg: true }), 20);
});

test("FRIENDSHIP_EVENT_LEAGUE_BATTLE só para Líder, Elite Four e Campeão (pokemon.c:5478-5486)", () => {
  assert.deepEqual(["TRAINER_CLASS_LEADER", "TRAINER_CLASS_ELITE_FOUR", "TRAINER_CLASS_CHAMPION", "TRAINER_CLASS_RIVAL_LATE", "TRAINER_CLASS_YOUNGSTER"].map(isLeagueTrainerClass), [true, true, true, false, false]);
});
