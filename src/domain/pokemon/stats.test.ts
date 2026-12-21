import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "./create.js";
import { seededRng } from "./rng.js";
import { abilityOf, baseStatsOf, pokemonStats } from "./stats.js";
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

test("formas do Deoxys: no FireRed todas usam a Attack fora de link e a Normal na link (GetDeoxysStat)", () => {
  const deoxys = data.species(386)!;
  assert.equal(pokemonStats(maxed(386), deoxys).attack, 356);
  assert.equal(pokemonStats(maxed(386, { form: "attack" }), deoxys).attack, 356);
  assert.equal(pokemonStats(maxed(386, { form: "defense" }), deoxys).defense, 76);
  assert.equal(pokemonStats(maxed(386, { form: "attack" }), deoxys, { link: true }).attack, 302);
});

test("abilityOf respeita o slot e cai no primeiro quando a espécie só tem uma", () => {
  const tentacool = data.species(72)!;
  assert.equal(abilityOf(maxed(72, { abilitySlot: 0 }), tentacool), tentacool.abilities[0]);
  assert.equal(abilityOf(maxed(72, { abilitySlot: 1 }), tentacool), tentacool.abilities[1]);
  assert.equal(abilityOf(maxed(292, { abilitySlot: 1 }), data.species(292)!), "wonder-guard");
  assert.throws(() => abilityOf(maxed(72), data.species(1)!));
});

test("Deoxys: fora de link valem os atributos da forma Attack do FireRed em qualquer forma guardada; na link, os da Normal (GetDeoxysStat, pokemon.c:1642 e 6157)", () => {
  const deoxys = data.species(386)!;
  const at50 = (form: string): PokemonInstance => ({ ...maxed(386, { form }), level: 50, evs: { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 }, nature: "hardy" });
  const attack = { hp: 125, attack: 200, defense: 40, speed: 170, spAttack: 200, spDefense: 40 };
  for (const form of ["normal", "attack", "speed"]) assert.deepEqual(pokemonStats(at50(form), deoxys), attack, form);
  assert.deepEqual(pokemonStats(at50("attack"), deoxys, { link: true }), { hp: 125, attack: 170, defense: 70, speed: 170, spAttack: 170, spDefense: 70 });
  assert.deepEqual(baseStatsOf(deoxys), { hp: 50, attack: 180, defense: 20, speed: 150, spAttack: 180, spDefense: 20 });
  assert.deepEqual(baseStatsOf(data.species(25)!), data.species(25)!.baseStats);
});
