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

test("as 6 curvas batem com gExperienceTables (experience_tables.h), com o nível 1 valendo 1", () => {
  const cube = (n: number) => n * n * n;
  const div = (a: number, b: number) => Math.trunc(a / b);
  const formulas = {
    "medium-fast": (n: number) => cube(n),
    erratic: (n: number) => (n <= 50 ? div((100 - n) * cube(n), 50) : n <= 68 ? div((150 - n) * cube(n), 100) : n <= 98 ? div(div(1911 - 10 * n, 3) * cube(n), 500) : div((160 - n) * cube(n), 100)),
    fluctuating: (n: number) => (n <= 15 ? div((div(n + 1, 3) + 24) * cube(n), 50) : n <= 36 ? div((n + 14) * cube(n), 50) : div((div(n, 2) + 32) * cube(n), 50)),
    "medium-slow": (n: number) => div(6 * cube(n), 5) - 15 * n * n + 100 * n - 140,
    fast: (n: number) => div(4 * cube(n), 5),
    slow: (n: number) => div(5 * cube(n), 4),
  } as const;
  for (const [rate, formula] of Object.entries(formulas)) {
    const growth = rate as keyof typeof formulas;
    assert.equal(data.experienceForLevel(growth, 1), 1, rate);
    for (let level = 2; level <= 100; level++) assert.equal(data.experienceForLevel(growth, level), formula(level), `${rate} nível ${level}`);
  }
  const caterpie = createPokemon(data, { species: 10, level: 1, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(1));
  assert.equal(caterpie.experience, 1);
  assert.equal(levelForExperience(data, "medium-fast", 1), 1);
  assert.equal(levelForExperience(data, "medium-fast", 7), 1);
  assert.equal(levelForExperience(data, "medium-fast", 8), 2);
});
