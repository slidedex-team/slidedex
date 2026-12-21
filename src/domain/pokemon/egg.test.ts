import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "./create.js";
import { createDaycareEgg, createGiftEgg, daycareCompatibility, eggParents, eggSpecies, hatchEgg, HATCHED_FRIENDSHIP } from "./egg.js";
import { seededRng } from "./rng.js";
import type { PokemonInstance } from "./types.js";

const data = await GameData.load();
const mon = (species: number, gender: "male" | "female", otId = 1, extra: Partial<PokemonInstance> = {}): PokemonInstance => ({
  ...createPokemon(data, { species, level: 30, versionGroup: "firered-leafgreen", otId, shiny: false, gender, heldItem: null }, seededRng(species * 7 + (gender === "male" ? 1 : 2))),
  ...extra,
});

test("ovo: GetEggSpecies volta até o primeiro estágio (com os bebês da Gen 2/3)", () => {
  assert.equal(eggSpecies(data, 6), 4);
  assert.equal(eggSpecies(data, 26), 172);
  assert.equal(eggSpecies(data, 143), 143, "o Munchlax é da Gen 4");
  assert.equal(eggSpecies(data, 184), 298);
});

test("ovo: GetDaycareCompatibilityScore (mesma espécie, Ditto, mesmo treinador, grupos e gêneros)", () => {
  assert.equal(daycareCompatibility(data, mon(4, "male"), mon(4, "female")), 50);
  assert.equal(daycareCompatibility(data, mon(4, "male"), mon(4, "female", 9)), 70);
  assert.equal(daycareCompatibility(data, mon(4, "male"), mon(1, "female")), 20, "monstro e dragão com Bulbasaur (monster)");
  assert.equal(daycareCompatibility(data, mon(4, "male"), mon(132, "male")), 20);
  assert.equal(daycareCompatibility(data, mon(4, "male"), mon(132, "male", 9)), 50);
  assert.equal(daycareCompatibility(data, mon(4, "male"), mon(4, "male")), 0);
  assert.equal(daycareCompatibility(data, mon(4, "male"), mon(25, "female")), 0, "grupos diferentes");
  assert.equal(daycareCompatibility(data, mon(31, "female"), mon(32, "male")), 0, "Nidoqueen não procria");
  assert.equal(daycareCompatibility(data, mon(132, "male"), mon(132, "male")), 0);
});

test("ovo: a mãe decide a espécie; Nidoran e Illumise mudam com o bit do macho; o Ditto faz o outro ser a mãe", () => {
  assert.equal(eggParents([mon(32, "male"), mon(29, "female")], 0x0001, data).species, 29);
  assert.equal(eggParents([mon(32, "male"), mon(29, "female")], 0x8001, data).species, 32);
  const ditto = eggParents([mon(132, "male"), mon(6, "male")], 1, data);
  assert.equal(ditto.species, 4);
  assert.equal(ditto.mother.species, 132, "com um macho, o Ditto vira a mãe");
  assert.equal(eggParents([mon(184, "female"), mon(183, "male")], 1, data).species, 183, "sem Sea Incense não sai Azurill");
  assert.equal(eggParents([mon(184, "female", 1, { heldItem: "sea-incense" }), mon(183, "male")], 1, data).species, 298);
});

test("ovo: a Day-Care cria o ovo com 3 IVs dos pais, golpes de ovo e TMs do pai, e o ovo choca no nível 5", () => {
  const father = mon(4, "male", 1, { ivs: { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 }, moves: [{ move: "bite", pp: 25, ppUps: 0 }, { move: "dragon-claw", pp: 15, ppUps: 0 }, { move: "ember", pp: 25, ppUps: 0 }] });
  const mother = mon(4, "female", 1, { ivs: { hp: 30, attack: 30, defense: 30, speed: 30, spAttack: 30, spDefense: 30 }, moves: [{ move: "ember", pp: 25, ppUps: 0 }] });
  const egg = createDaycareEgg(data, [father, mother], 0x1234, 77, seededRng(5));
  assert.equal(egg.species, 4);
  assert.equal(egg.isEgg, true);
  assert.equal(egg.level, 5);
  assert.equal(egg.metLevel, 0);
  assert.equal(egg.friendship, data.species(4)!.eggCycles);
  assert.equal(egg.personality & 0xffff, 0x1234);
  const inherited = Object.values(egg.ivs).filter((iv) => iv >= 30).length;
  assert.ok(inherited >= 3, "três IVs vêm dos pais");
  const moves = egg.moves.map((slot) => slot.move);
  assert.ok(moves.includes("bite"), "golpe de ovo do pai");
  assert.ok(moves.includes("dragon-claw"), "TM do pai que o filhote aprende");
  assert.ok(moves.includes("ember"), "golpe de nível que os dois sabem");
  assert.ok(moves.length <= 4);

  const hatched = hatchEgg(data, { ...egg, friendship: 0 }, 77, "Four Island");
  assert.equal(hatched.isEgg, undefined);
  assert.equal(hatched.friendship, HATCHED_FRIENDSHIP);
  assert.equal(hatched.metLevel, 0);
  assert.equal(hatched.metLocation, "Four Island");
  assert.equal(hatched.level, 5);
  assert.deepEqual(hatched.ivs, egg.ivs);
  assert.deepEqual(hatched.moves.map((slot) => slot.move), moves);
});

test("ovo: o Togepi do Water Labyrinth é um ovo de presente", () => {
  const egg = createGiftEgg(data, 175, 9, seededRng(1));
  assert.equal(egg.isEgg, true);
  assert.equal(egg.species, 175);
  assert.equal(egg.metLocation, "Ovo especial");
  assert.equal(egg.friendship, data.species(175)!.eggCycles);
});

test("ovo: InheritIVs tira da lista pela posição (RemoveIVIndexFromList, daycare.c:772), então o atributo sorteado pode repetir", () => {
  const father = mon(4, "male", 1, { ivs: { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 } });
  const mother = mon(4, "female", 1, { ivs: { hp: 30, attack: 30, defense: 30, speed: 30, spAttack: 30, spDefense: 30 } });
  // Random() sempre 0: sorteia a posição 0 três vezes. A lista [0..5] perde o HP, depois a posição 1 (a Defesa) e o Ataque
  // sai duas vezes; os três vêm do primeiro da Day-Care.
  const zero = { next32: () => 0, next16: () => 0 };
  const egg = createDaycareEgg(data, [father, mother], 0x1234, 77, zero);
  const own = createPokemon(data, { species: 4, level: 5, versionGroup: "firered-leafgreen", otId: 77, shiny: false }, { next32: () => 0 }).ivs;
  assert.notEqual(own.defense, 31);
  assert.deepEqual(egg.ivs, { ...own, hp: 31, attack: 31 });
});
