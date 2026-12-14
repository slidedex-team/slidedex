import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "./create.js";
import { seededRng } from "./rng.js";
import { abilityOf, pokemonStats } from "./stats.js";
import type { PokemonInstance } from "./types.js";

const data = await GameData.load();

function maxed(species: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const mon = createPokemon(data, { species, level: 100, versionGroup: "emerald", otId: 1, shiny: false }, seededRng(9));
  return {
    ...mon,
    ivs: { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 },
    evs: { hp: 252, attack: 0, defense: 0, speed: 252, spAttack: 0, spDefense: 0 },
    nature: "timid",
    ...overrides,
  };
}

test("stats de um Mewtwo nv. 100 com IV 31, 252 EV em PS/Vel e Timid", () => {
  assert.deepEqual(pokemonStats(maxed(150), data.species(150)!), {
    hp: 416,
    attack: 230,
    defense: 216,
    speed: 394,
    spAttack: 344,
    spDefense: 216,
  });
});

test("Shedinja sempre tem 1 PS", () => {
  const shedinja = maxed(292);
  assert.equal(pokemonStats(shedinja, data.species(292)!).hp, 1);
  assert.equal(pokemonStats({ ...shedinja, level: 5 }, data.species(292)!).hp, 1);
});

test("formas do Deoxys usam os stats base da forma", () => {
  const deoxys = data.species(386)!;
  assert.equal(pokemonStats(maxed(386), deoxys).attack, 302);
  assert.equal(pokemonStats(maxed(386, { form: "attack" }), deoxys).attack, 356);
  assert.equal(pokemonStats(maxed(386, { form: "defense" }), deoxys).defense, 356);
});

test("abilityOf respeita o slot e cai no primeiro quando a espécie só tem uma", () => {
  const tentacool = data.species(72)!;
  assert.equal(abilityOf(maxed(72, { abilitySlot: 0 }), tentacool), tentacool.abilities[0]);
  assert.equal(abilityOf(maxed(72, { abilitySlot: 1 }), tentacool), tentacool.abilities[1]);
  assert.equal(abilityOf(maxed(292, { abilitySlot: 1 }), data.species(292)!), "wonder-guard");
  assert.throws(() => abilityOf(maxed(72), data.species(1)!));
});
