import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "./TrainerService.js";

const data = await GameData.load();

async function setup() {
  const db = await openDatabase("file::memory:");
  const pokemon = new PokemonRepository(db);
  const game = new TrainerService(data, new TrainerRepository(db), pokemon, new BagRepository(db));
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const add = async (species: number) => (await game.addPokemon("u1", createPokemon(data, { species, level: 20, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(species)), null)).owned;
  return { game, pokemon, add };
}

test("PC: guardar e tirar da caixa deixa o Pokémon com HP cheio e sem status, e os PP como estavam (MonToBoxMon/BoxMonToMon, pokemon.c:2172)", async () => {
  const { game, pokemon, add } = await setup();
  await add(1);
  const squirtle = await add(7);
  await pokemon.update(squirtle.id, { hp: 3, status: "poison", moves: [{ move: "tackle", pp: 4, ppUps: 0 }] });
  assert.equal(await game.deposit("u1", (await pokemon.findById(squirtle.id))!), "deposited");
  const boxed = (await pokemon.findById(squirtle.id))!;
  assert.equal(boxed.data.hp, null);
  assert.equal(boxed.data.status, null);
  // um Pokémon que já estava na caixa com HP e status (salvo antes) também sai curado
  await pokemon.update(squirtle.id, { hp: 5, status: "burn" });
  assert.equal(await game.withdraw("u1", (await pokemon.findById(squirtle.id))!), "added");
  const back = (await pokemon.findById(squirtle.id))!.data;
  assert.equal(back.hp, null);
  assert.equal(back.status, null);
  assert.deepEqual(back.moves, [{ move: "tackle", pp: 4, ppUps: 0 }]);
});

test("PC: não dá para guardar quem sobraria sozinho com os outros desmaiados (CountPartyAliveNonEggMonsExcept)", async () => {
  const { game, pokemon, add } = await setup();
  const bulbasaur = await add(1);
  const squirtle = await add(7);
  await pokemon.update(bulbasaur.id, { hp: 0 });
  assert.equal(await game.deposit("u1", (await pokemon.findById(squirtle.id))!), "last");
  assert.equal(await game.deposit("u1", (await pokemon.findById(bulbasaur.id))!), "deposited");
});
