import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "./create.js";
import { gainExperience, levelForExperience } from "./experience.js";
import { seededRng } from "./rng.js";

const data = await GameData.load();

test("levelForExperience segue GetLevelFromBoxMonExp", () => {
  assert.equal(levelForExperience(data, "medium-slow", 0), 1);
  assert.equal(levelForExperience(data, "medium-slow", 559), 9);
  assert.equal(levelForExperience(data, "medium-slow", 560), 10);
  assert.equal(levelForExperience(data, "medium-slow", 1_059_860), 100);
  assert.equal(levelForExperience(data, "medium-slow", 9_999_999), 100);
});

test("gainExperience atravessa níveis e lista os golpes novos sem aplicá-los", () => {
  const bulbasaur = createPokemon(data, { species: 1, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(1));
  const result = gainExperience(data, bulbasaur, 560 - 135);
  assert.equal(result.levelsGained, 5);
  assert.equal(result.pokemon.level, 10);
  assert.equal(result.pokemon.experience, 560);
  assert.deepEqual(result.newMoves, ["leech-seed", "vine-whip"]);
  assert.deepEqual(result.pokemon.moves, bulbasaur.moves);
  assert.equal(bulbasaur.level, 5);
  assert.equal(bulbasaur.experience, 135);

  const toFifteen = gainExperience(data, result.pokemon, data.experienceForLevel("medium-slow", 15) - 560);
  assert.deepEqual(toFifteen.newMoves, ["poison-powder", "sleep-powder"]);

  const small = gainExperience(data, bulbasaur, 10);
  assert.equal(small.levelsGained, 0);
  assert.deepEqual(small.newMoves, []);
});

test("golpes já conhecidos não aparecem de novo", () => {
  const charizard = createPokemon(data, { species: 6, level: 6, versionGroup: "emerald", otId: 1, shiny: false }, seededRng(1));
  const result = gainExperience(data, charizard, data.experienceForLevel("medium-slow", 20) - charizard.experience);
  assert.equal(result.pokemon.level, 20);
  assert.deepEqual(result.newMoves, ["rage"]);
});

test("nível 100 é o teto", () => {
  const mon = createPokemon(data, { species: 1, level: 99, versionGroup: "emerald", otId: 1, shiny: false }, seededRng(1));
  const result = gainExperience(data, mon, 5_000_000);
  assert.equal(result.pokemon.level, 100);
  assert.equal(result.pokemon.experience, 1_059_860);
  assert.equal(result.levelsGained, 1);
  const again = gainExperience(data, result.pokemon, 1000);
  assert.equal(again.pokemon.experience, 1_059_860);
  assert.equal(again.levelsGained, 0);
  assert.throws(() => gainExperience(data, mon, -1), RangeError);
});
