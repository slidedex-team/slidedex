import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase } from "../client.js";
import { BagRepository } from "./BagRepository.js";
import { PokemonRepository } from "./PokemonRepository.js";
import { TrainerRepository } from "./TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";

const data = await GameData.load();

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const game = new TrainerService(data, trainers, pokemon, new BagRepository(db));
  const ids: Record<string, number[]> = {};
  for (const [user, species] of [["a", [4, 16]], ["b", [7, 19]]] as const) {
    await game.register(user, { trainerId: user === "a" ? 1 : 2, secretId: 3 }, { gender: "male", clockOffset: 0 });
    ids[user] = [];
    for (const s of species) ids[user]!.push((await game.addPokemon(user, createPokemon(data, { species: s, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(s)), null)).owned.id);
  }
  return { trainers, pokemon, ids };
}

test("trade troca os donos e cada Pokémon fica na vaga da equipe do que foi enviado", async () => {
  const { trainers, pokemon, ids } = await setup();
  const [charmander, pidgey] = ids.a!;
  const [squirtle] = ids.b!;
  const fromA = (await pokemon.findById(pidgey!))!;
  const fromB = (await pokemon.findById(squirtle!))!;
  const ok = await pokemon.trade(
    { id: fromA.id, ownerId: "a", newIndex: await trainers.reserveIndex("b"), data: { ...fromA.data, friendship: 70 } },
    { id: fromB.id, ownerId: "b", newIndex: await trainers.reserveIndex("a"), data: { ...fromB.data, friendship: 70 } },
  );
  assert.equal(ok, true);
  const partyA = await pokemon.party("a");
  const partyB = await pokemon.party("b");
  assert.deepEqual(partyA.map((owned) => owned.data.species), [4, 7]);
  assert.deepEqual(partyB.map((owned) => owned.data.species), [16, 19]);
  assert.equal(partyB[0]!.id, pidgey);
  assert.equal(partyB[0]!.data.friendship, 70);
  assert.equal(partyA[0]!.id, charmander);
});

test("apelido salvo com formatação do Discord (de antes do filtro) volta limpo", async () => {
  const { pokemon, ids } = await setup();
  const [charmander, pidgey] = ids.a!;
  await pokemon.update(charmander!, { nickname: "**chu" });
  await pokemon.update(pidgey!, { nickname: "***" });
  assert.equal((await pokemon.findById(charmander!))!.data.nickname, "chu");
  assert.equal((await pokemon.findById(pidgey!))!.data.nickname, null, "só símbolos: fica o nome da espécie");
});

test("trade não faz nada se um dos Pokémon já mudou de dono", async () => {
  const { trainers, pokemon, ids } = await setup();
  const fromA = (await pokemon.findById(ids.a![1]!))!;
  const fromB = (await pokemon.findById(ids.b![0]!))!;
  const ok = await pokemon.trade(
    { id: fromA.id, ownerId: "b", newIndex: await trainers.reserveIndex("b"), data: fromA.data },
    { id: fromB.id, ownerId: "b", newIndex: await trainers.reserveIndex("a"), data: fromB.data },
  );
  assert.equal(ok, false);
  assert.deepEqual((await pokemon.party("a")).map((owned) => owned.data.species), [4, 16]);
});

test("tempo de jogo soma só o tempo entre ações seguidas e ignora pausas de mais de 2 minutos", async () => {
  const { trainers } = await setup();
  const t0 = 1_000_000;
  await trainers.touch("a", t0);
  await trainers.touch("a", t0 + 30_000);
  await trainers.touch("a", t0 + 90_000);
  await trainers.touch("a", t0 + 90_000 + 3_600_000);
  await trainers.touch("a", t0 + 90_000 + 3_600_000 + 120_000);
  assert.equal((await trainers.find("a"))!.playMs, 90_000 + 120_000);
  assert.equal((await trainers.find("b"))!.playMs, 0);
});
