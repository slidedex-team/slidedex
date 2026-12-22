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

test("sono e EVs do último cálculo ficam no banco, passam pela troca (trade_scene.c:1069) e saem com o status ou com o recálculo", async () => {
  const { trainers, pokemon, ids } = await setup();
  const [charmander, pidgey] = ids.a!;
  const zero = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };
  const read = async (id: number) => (await pokemon.findById(id))!.data;
  await pokemon.update(pidgey!, { ...(await read(pidgey!)), status: "sleep", sleepTurns: 3, evs: { ...zero, hp: 9 }, statEvs: { ...zero, hp: 2 } });
  // andar só mexe na amizade: a contagem fica
  await pokemon.update(pidgey!, { hp: 5, status: "sleep", friendship: 80 });
  assert.equal((await read(pidgey!)).sleepTurns, 3);

  const [squirtle] = ids.b!;
  await pokemon.trade(
    { id: pidgey!, ownerId: "a", newIndex: await trainers.reserveIndex("b"), data: await read(pidgey!) },
    { id: squirtle!, ownerId: "b", newIndex: await trainers.reserveIndex("a"), data: await read(squirtle!) },
  );
  const traded = (await pokemon.party("b"))[0]!.data;
  assert.deepEqual([traded.status, traded.sleepTurns, traded.statEvs], ["sleep", 3, { ...zero, hp: 2 }]);

  await pokemon.update(pidgey!, { status: null });
  assert.equal((await read(pidgey!)).sleepTurns, undefined);
  const { statEvs: _statEvs, ...recalculated } = traded;
  await pokemon.update(pidgey!, recalculated);
  assert.equal((await read(pidgey!)).statEvs, undefined);
  assert.ok(!("statEvs" in (await read(charmander!))), "quem nunca ganhou EV em batalha não tem nada guardado");
});

test("BoxMonToMon (pokemon.c:2172): guardar no PC tira o sono e a contagem e recalcula os atributos; capturado direto para o PC também", async () => {
  const db = await openDatabase("file::memory:");
  const pokemon = new PokemonRepository(db);
  const game = new TrainerService(data, new TrainerRepository(db), pokemon, new BagRepository(db));
  await game.register("a", { trainerId: 1, secretId: 3 }, { gender: "male", clockOffset: 0 });
  const zero = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };
  const tired = { ...createPokemon(data, { species: 16, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(1)), hp: 3, status: "sleep" as const, sleepTurns: 4, evs: { ...zero, hp: 9 }, statEvs: { ...zero, hp: 2 } };
  const added = [];
  for (let i = 0; i < 7; i++) added.push(await game.addPokemon("a", structuredClone(tired), null));
  assert.equal(added[5]!.location, "party");
  assert.equal(added[5]!.owned.data.sleepTurns, 4);
  assert.equal(added[6]!.location, "pc");
  assert.equal(await game.deposit("a", (await pokemon.party("a"))[0]!), "deposited");
  for (const { owned } of [added[6]!, added[0]!]) {
    const boxed = (await pokemon.findById(owned.id))!.data;
    assert.deepEqual([boxed.hp, boxed.status, boxed.sleepTurns, boxed.statEvs, boxed.evs.hp], [null, null, undefined, undefined, 9]);
  }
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
