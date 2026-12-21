import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { createGiftEgg } from "../../domain/pokemon/egg.js";
import { lcgRng } from "../../domain/pokemon/rng.js";
import { openSession, type Session } from "../campaign/service.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { IN_GAME_TRADE, metLocationOf, metPlaceLabel, summaryMetPlace } from "./metLocation.js";
import { summaryMon } from "./summary.js";

const data = await GameData.load();

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const session = (await openSession(container, "u1", "Leaf", null)) as Session;
  session.state.script = undefined;
  return { container, session, pokemon, game, db };
}

test("o inicial do laboratório do Oak guarda MAPSEC_PALLET_TOWN e a massagem da Daisy na casa do rival dá +1 de amizade (AdjustFriendship, pokemon.c:5499)", async () => {
  const { session, pokemon } = await setup();
  session.state.map = "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB";
  const id = (await session.host.giveMon(4, 5))!;
  const starter = (await pokemon.findById(id))!;
  assert.equal(starter.data.metLocation, "MAPSEC_PALLET_TOWN");
  const before = starter.data.friendship;
  session.state.map = "MAP_PALLET_TOWN_RIVALS_HOUSE";
  await session.host.massage!(id);
  // FRIENDSHIP_EVENT_MASSAGE dá 3, e a casa da Daisy é a mesma MAPSEC do laboratório: mais 1
  assert.equal((await pokemon.findById(id))!.data.friendship, before + 3 + 1);
});

test("registro antigo com o nome do mapa vira a MAPSEC na leitura, sem mudar o banco, e conta para a amizade", async () => {
  const { session, pokemon, game, db } = await setup();
  const make = (metLocation: string) => createPokemon(data, { species: 25, level: 10, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null, metLocation }, lcgRng(1));
  const { owned: pallet } = await game.addPokemon("u1", make("Pallet Town"), null);
  const { owned: route } = await game.addPokemon("u1", make("Route 1"), null);
  assert.equal(pallet.data.metLocation, "MAPSEC_PALLET_TOWN");
  assert.equal(route.data.metLocation, "MAPSEC_ROUTE_1");
  session.state.map = "MAP_PALLET_TOWN_RIVALS_HOUSE";
  await session.host.massage!(pallet.id);
  await session.host.massage!(route.id);
  assert.equal((await pokemon.findById(pallet.id))!.data.friendship, pallet.data.friendship + 4);
  assert.equal((await pokemon.findById(route.id))!.data.friendship, route.data.friendship + 3);
  const rows = await db.query.pokemon.findMany();
  assert.deepEqual(rows.map((row) => row.metLocation).sort(), ["Pallet Town", "Route 1"]);
});

test("o ovo choca guardando a MAPSEC de onde chocou e nível de encontro 0 (daycare.c:1663-1669)", async () => {
  const { session, pokemon, game } = await setup();
  const { owned } = await game.addPokemon("u1", createGiftEgg(data, 175, 1, lcgRng(2)), null);
  await pokemon.setPartySlot(owned.id, 0);
  session.state.map = "MAP_FIVE_ISLAND_WATER_LABYRINTH";
  const index = (await pokemon.party("u1")).findIndex((entry) => entry.id === owned.id);
  await session.host.eggs!.hatch(index);
  const hatched = (await pokemon.findById(owned.id))!.data;
  assert.equal(hatched.metLocation, "MAPSEC_WATER_LABYRINTH");
  assert.equal(hatched.metLevel, 0);
});

test("resumo: o memo leva o nome da seção, e o Pokémon da troca com NPC (METLOC_IN_GAME_TRADE) é \"obtido em uma troca\"", async () => {
  const { container, game } = await setup();
  const make = (metLocation: string) => createPokemon(data, { species: 25, level: 10, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null, metLocation }, lcgRng(3));
  const owner = { name: "Leaf", gender: "female" as const };
  const { owned: forest } = await game.addPokemon("u1", make("MAPSEC_VIRIDIAN_FOREST"), null);
  const { owned: trade } = await game.addPokemon("u1", make(IN_GAME_TRADE), null);
  const { owned: lab } = await game.addPokemon("u1", make("Laboratório do Prof. Oak"), null);
  const memo = (owned: typeof forest) => {
    const mon = summaryMon(container, owned, "firered-leafgreen", owner);
    return { metLocation: mon.metLocation, origin: mon.origin };
  };
  assert.deepEqual(memo(forest), { metLocation: "VIRIDIAN FOREST", origin: "met" });
  assert.deepEqual(memo(trade), { metLocation: null, origin: "trade" });
  assert.deepEqual(memo(lab), { metLocation: "PALLET TOWN", origin: "met" });
});

test("resumo e mensagens: o nome da seção como o jogo (gRegionMapEntries) e fora de Kanto e Sevii vira uma troca", () => {
  assert.equal(summaryMetPlace("MAPSEC_PALLET_TOWN"), "PALLET TOWN");
  assert.equal(summaryMetPlace("MAPSEC_POKEMON_TOWER"), "POKéMON TOWER");
  assert.equal(summaryMetPlace("Pallet Town"), "PALLET TOWN");
  assert.equal(summaryMetPlace("MAPSEC_LITTLEROOT_TOWN"), null);
  assert.equal(metPlaceLabel("MAPSEC_S_S_ANNE"), "S.S. Anne");
  assert.equal(metPlaceLabel("MAPSEC_POKEMON_TOWER"), "Pokémon Tower");
  assert.equal(metPlaceLabel("Kanto"), "Kanto");
  assert.equal(metLocationOf("Presente"), "Presente");
});
