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

test("PC: 14 caixas de 30; com a equipe e o PC cheios não entra mais nenhum (SendMonToPC/MON_CANT_GIVE, pokemon.c:3708)", async () => {
  const { game, pokemon, add } = await setup();
  for (const species of [1, 4, 7, 10, 13, 16]) await add(species);
  assert.equal(await game.roomFor("u1"), "pc");
  const boxed = await add(19);
  assert.equal(boxed.partySlot, null);
  // as 14 caixas cheias sem criar 420 Pokémon: a contagem vem do repositório
  const real = pokemon.boxCount.bind(pokemon);
  pokemon.boxCount = async (owner: string) => (await real(owner)) + 419;
  assert.equal(await game.boxedCount("u1"), 420);
  assert.equal(await game.storageFull("u1"), true);
  assert.equal(await game.roomFor("u1"), null);
  assert.equal(await game.partyAndStorageFull("u1"), true);
  await assert.rejects(add(25), /As CAIXAS de Pokémon estão cheias/);
  // guardar da equipe também não cabe (gText_BoxIsFull2)
  const party = await game.party("u1");
  assert.equal(await game.deposit("u1", party[5]!), "box-full");
  // uma vaga numa caixa e volta a caber
  pokemon.boxCount = async (owner: string) => (await real(owner)) + 418;
  assert.equal(await game.roomFor("u1"), "pc");
});
