import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import type { SpriteVersionGroup } from "../games.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { decidePendingMove, learnMoves, levelUpMovesAt, levelUpMovesSince } from "./moves.js";

const data = await GameData.load();

function makePokemon(species: number, level: number, overrides: Partial<PokemonInstance> = {}, versionGroup: SpriteVersionGroup = "emerald"): PokemonInstance {
  const mon = createPokemon(data, { species, level, versionGroup, otId: 1, shiny: false }, seededRng(species * 1000 + level));
  return { ...mon, ...overrides };
}

const names = (mon: PokemonInstance) => mon.moves.map((slot) => slot.move);

test("learnset de nível segue a versão do Pokémon", () => {
  assert.deepEqual(levelUpMovesAt(data, makePokemon(4, 13, {}, "firered-leafgreen"), 13), ["metal-claw"]);
  assert.deepEqual(levelUpMovesAt(data, makePokemon(4, 13, {}, "emerald"), 13), ["smokescreen"]);
  assert.deepEqual(levelUpMovesAt(data, makePokemon(291, 20), 20), ["double-team", "fury-cutter", "screech"]);
  assert.deepEqual(levelUpMovesSince(data, makePokemon(1, 15, {}, "firered-leafgreen"), 5), ["leech-seed", "vine-whip", "poison-powder", "sleep-powder"]);
});

test("com vaga aprende sozinho; com 4 golpes vira pendência; golpe conhecido é pulado", () => {
  const bulbasaur = makePokemon(1, 9, {}, "firered-leafgreen");
  assert.deepEqual(names(bulbasaur), ["tackle", "growl", "leech-seed"]);
  const result = learnMoves(data, bulbasaur, ["growl", "vine-whip", "poison-powder", "sleep-powder"]);
  assert.deepEqual(result.learned, ["vine-whip"]);
  assert.deepEqual(result.pending, ["poison-powder", "sleep-powder"]);
  assert.deepEqual(result.pokemon.moves.at(-1), { move: "vine-whip", pp: 10, ppUps: 0 });
  assert.deepEqual(names(bulbasaur), ["tackle", "growl", "leech-seed"]);
});

test("decidePendingMove substitui, zera PP Ups e reavalia o resto da fila", () => {
  const mon = makePokemon(1, 10, {
    moves: [
      { move: "tackle", pp: 35, ppUps: 0 },
      { move: "growl", pp: 10, ppUps: 3 },
      { move: "leech-seed", pp: 10, ppUps: 0 },
      { move: "vine-whip", pp: 10, ppUps: 0 },
    ],
  }, "firered-leafgreen");
  const { pending } = learnMoves(data, mon, ["poison-powder", "growl"]);
  assert.deepEqual(pending, ["poison-powder", "growl"]);

  const replaced = decidePendingMove(data, mon, pending, 1);
  assert.ok(replaced.ok);
  assert.equal(replaced.forgotten, "growl");
  assert.deepEqual(replaced.pokemon.moves[1], { move: "poison-powder", pp: 35, ppUps: 0 });
  assert.deepEqual(replaced.learned, ["poison-powder"]);
  assert.deepEqual(replaced.pending, ["growl"]);

  const skipped = decidePendingMove(data, mon, pending, null);
  assert.ok(skipped.ok);
  assert.equal(skipped.forgotten, null);
  assert.deepEqual(skipped.pending, []);
  assert.deepEqual(skipped.pokemon.moves, mon.moves);

  assert.deepEqual(decidePendingMove(data, mon, pending, 4), { ok: false, reason: "invalid-slot" });
  assert.deepEqual(decidePendingMove(data, mon, [], 0), { ok: false, reason: "nothing-pending" });
});

test("golpe de HM não pode ser esquecido", () => {
  const mon = makePokemon(1, 10, {
    moves: [
      { move: "cut", pp: 30, ppUps: 0 },
      { move: "growl", pp: 40, ppUps: 0 },
      { move: "leech-seed", pp: 10, ppUps: 0 },
      { move: "vine-whip", pp: 10, ppUps: 0 },
    ],
  });
  assert.deepEqual(decidePendingMove(data, mon, ["poison-powder"], 0), { ok: false, reason: "hm-move" });
  assert.ok(decidePendingMove(data, mon, ["poison-powder"], 1).ok);
});
