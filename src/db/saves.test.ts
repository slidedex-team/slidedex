import assert from "node:assert/strict";
import { test } from "node:test";
import { createPokemon } from "../domain/pokemon/create.js";
import { seededRng } from "../domain/pokemon/rng.js";
import type { CampaignState } from "../modules/campaign/state.js";
import { GameData } from "../modules/gamedata/GameData.js";
import { openDatabase } from "./client.js";
import { BagRepository } from "./repositories/BagRepository.js";
import { BattleRepository } from "./repositories/BattleRepository.js";
import { CampaignRepository } from "./repositories/CampaignRepository.js";
import { PokedexRepository } from "./repositories/PokedexRepository.js";
import { PokemonRepository } from "./repositories/PokemonRepository.js";
import { TrainerRepository } from "./repositories/TrainerRepository.js";
import { discordId, inRegion, regionOf, saveIn, SaveRepository, saveKey, saveOwner } from "./saves.js";

const data = await GameData.load();
const USER = "123456789012345678";
const OTHER = "223456789012345678";
const state = (map: string) => ({ map, player: { x: 1, y: 1 }, flags: [], vars: {} }) as unknown as CampaignState;
const mon = (species: number) => createPokemon(data, { species, level: 5, versionGroup: "firered-leafgreen", otId: 1 }, seededRng(species));

async function setup() {
  const db = await openDatabase("file::memory:");
  const saves = new SaveRepository(db);
  await saves.load();
  return { db, saves, trainers: new TrainerRepository(db), pokemon: new PokemonRepository(db), bag: new BagRepository(db), battles: new BattleRepository(db), campaigns: new CampaignRepository(db), pokedex: new PokedexRepository(db) };
}

test("saves: a chave é o ID do Discord em Kanto e o ID com a região nas outras, e a volta diz se o save é o ativo", async () => {
  const { saves } = await setup();
  assert.deepEqual([regionOf(USER), saveKey(USER), saveOwner(USER)], ["kanto", USER, USER]);
  assert.equal(saveOwner(USER + ".hoenn"), USER + ".hoenn", "Hoenn não é o ativo");
  await saves.activate(USER, "hoenn");
  assert.deepEqual([regionOf(USER), saveKey(USER), saveOwner(USER + ".hoenn")], ["hoenn", USER + ".hoenn", USER]);
  assert.equal(saveOwner(USER), USER + ".kanto", "a linha de Kanto não passa por dona do save de Hoenn");
  assert.equal(saveKey(USER + ".kanto"), USER, "o nome inteiro pede aquele save");
  assert.equal(discordId(USER + ".kanto"), USER);
  assert.deepEqual([saveIn(OTHER, "hoenn"), saveKey(saveIn(OTHER, "hoenn")), saveKey(saveIn(USER, "kanto"))], [OTHER + ".hoenn", OTHER + ".hoenn", USER], "o save de uma região, seja qual for o ativo");
  assert.equal(saveKey(OTHER), OTHER, "cada pessoa tem o seu ativo");
  assert.deepEqual(inRegion("kanto", () => [regionOf(USER), saveKey(USER), saveOwner(USER)]), ["kanto", USER, USER]);
  // o bot reiniciou: o ativo volta do banco
  await saves.load();
  assert.equal(regionOf(USER), "hoenn");
  await saves.activate(USER, "kanto");
  await saves.load();
  assert.equal(regionOf(USER), "kanto");
});

test("saves: dinheiro, mochila, Pokémon, Pokédex, batalha e campanha de uma região não aparecem nem mudam na outra", async () => {
  const { saves, trainers, pokemon, bag, battles, campaigns, pokedex } = await setup();
  const start = async (map: string, money: number, species: number) => {
    await trainers.create(USER, { trainerId: money, secretId: 2 }, { gender: "female", clockOffset: 0 });
    await trainers.setMoney(USER, money);
    await bag.add(USER, "potion", species);
    const owned = await pokemon.insert(USER, await trainers.reserveIndex(USER), mon(species), null);
    await pokemon.setPartyOrder(USER, [owned.id]);
    await pokedex.markCaught(USER, [species]);
    await campaigns.save(USER, state(map));
    return owned.id;
  };
  const read = async () => ({
    dinheiro: (await trainers.find(USER))!.money,
    ot: (await trainers.find(USER))!.trainerId,
    pocoes: (await bag.get(USER)).potion,
    equipe: (await pokemon.party(USER)).map((owned) => [owned.ownerId, owned.data.species]),
    dex: [...(await pokedex.get(USER)).caught],
    mapa: (await campaigns.get(USER))!.state.map,
  });
  const kanto = { dinheiro: 3000, ot: 3000, pocoes: 4, equipe: [[USER, 4]], dex: [4], mapa: "MAP_PALLET_TOWN" };
  const hoenn = { dinheiro: 500, ot: 500, pocoes: 25, equipe: [[USER, 25]], dex: [25], mapa: "MAP_LITTLEROOT_TOWN" };
  const charmander = await start("MAP_PALLET_TOWN", 3000, 4);
  await saves.activate(USER, "hoenn");
  assert.equal(await trainers.find(USER), undefined, "o save novo começa vazio");
  assert.equal(await campaigns.get(USER), undefined);
  const pikachu = await start("MAP_LITTLEROOT_TOWN", 500, 25);
  assert.deepEqual(await read(), hoenn);
  assert.deepEqual(await inRegion("kanto", read), kanto);
  // o botão antigo do Pokémon de Kanto: a dona não é a pessoa em Hoenn, e soltar não pega
  assert.equal((await pokemon.findById(charmander))!.ownerId, USER + ".kanto");
  assert.equal(await pokemon.release(USER, charmander), false);
  await battles.save({ userId: USER, guildId: "g", channelId: "c", messageId: null, partyIds: [pikachu], state: "{}", log: [], updatedAt: new Date() });
  assert.equal((await battles.get(USER))!.userId, USER);
  assert.equal(await inRegion("kanto", () => battles.get(USER)), undefined);
  assert.equal(await trainers.spend(USER, 100), true);
  await saves.activate(USER, "kanto");
  assert.deepEqual(await read(), kanto);
  assert.equal(await battles.get(USER), undefined);
  assert.equal((await inRegion("hoenn", read)).dinheiro, 400);
});

test("saves: as listas de todo mundo trazem um save por pessoa, o que ela está jogando, e o ranking é o de Kanto", async () => {
  const { saves, trainers, campaigns } = await setup();
  for (const [user, map] of [[USER, "MAP_PALLET_TOWN"], [OTHER, "MAP_ROUTE1"]] as const) {
    await trainers.create(user, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    await campaigns.save(user, state(map));
  }
  await saves.activate(USER, "hoenn");
  await trainers.create(USER, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  await trainers.setMoney(USER, 7);
  await campaigns.save(USER, state("MAP_LITTLEROOT_TOWN"));
  const maps = async () => (await campaigns.places()).map((row) => row.userId + " " + row.map).sort();
  assert.deepEqual(await maps(), [USER + " MAP_LITTLEROOT_TOWN", OTHER + " MAP_ROUTE1"]);
  assert.deepEqual((await campaigns.userIds()).sort(), [USER, OTHER]);
  assert.deepEqual(await campaigns.onMap("MAP_PALLET_TOWN"), [], "o save parado não aparece no mapa");
  assert.deepEqual(await inRegion("kanto", maps), [USER + " MAP_PALLET_TOWN", OTHER + " MAP_ROUTE1"]);
  assert.deepEqual((await trainers.ids()).sort(), [USER, OTHER]);
  assert.deepEqual((await trainers.rankingStats()).map((entry) => [entry.userId, entry.money]).sort(), [[USER, 3000], [OTHER, 3000]]);
  assert.equal((await trainers.rankingStats(USER))[0]!.money, 7);
});
