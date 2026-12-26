import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { inRegion, SaveRepository } from "../../db/saves.js";
import { editionsOf } from "../../domain/games.js";
import { withEdition } from "../campaign/edition.js";
import { newGame, newHoennGame } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { outbreakFor, OUTBREAKS, type GameEvent } from "../events/rules.js";
import { describeEvent, eventTitle } from "../events/service.js";
import { GameData } from "../gamedata/GameData.js";
import { RaidHerald } from "../raid/herald.js";
import { enterRaid, resetRaids } from "../raid/service.js";
import { claimSighting, resetSightings, SightingHerald, siteSighting } from "../sighting/service.js";
import { sightingView } from "../../site/feed.js";

const data = await GameData.load();
const NOW = Date.UTC(2026, 11, 19, 18);

async function setup(open: boolean) {
  const db = await openDatabase("file::memory:");
  const saves = new SaveRepository(db);
  await saves.load();
  const trainers = new TrainerRepository(db);
  const campaigns = new CampaignRepository(db);
  for (const [index, userId] of ["ash", "may"].entries()) await trainers.create(userId, { trainerId: index + 1, secretId: 1 }, { gender: "male", clockOffset: 0 });
  await campaigns.save("ash", { ...newGame(), map: "MAP_PALLET_TOWN", visited: ["MAP_ROUTE12"] });
  await campaigns.save("may", { ...newGame(), map: "MAP_PALLET_TOWN", visited: [] });
  await inRegion("hoenn", async () => {
    await trainers.create("may", { trainerId: 2, secretId: 1 }, { gender: "female", clockOffset: 0 });
    await campaigns.save("may", { ...newHoennGame(), map: "MAP_ROUTE110", visited: ["MAP_ROUTE110"] });
  });
  await saves.activate("may", "hoenn");
  const members = new Map(["ash", "may"].map((id) => [id, { user: { username: id } }]));
  const guild = { id: "g-twin", members: { cache: new Map(), fetch: async () => members } } as never;
  const client = { guilds: { cache: new Map() }, channels: { fetch: async () => null } } as never;
  const container = { gameData: data, campaigns, trainers, access: { hoennOpen: async () => open }, pokemon: { party: async () => [] }, guildSettings: { get: async () => ({ spawnChannelIds: [] }) }, emojis: { pokemon: () => "" }, logger: { warn: () => undefined }, config: { discord: { prefix: "." } } } as unknown as Container;
  return { container, guild, client };
}

test("aparição e raid: com Hoenn liberada, o mesmo Pokémon fica num lugar de cada região, e cada um só enfrenta no seu", async () => {
  resetSightings();
  resetRaids();
  const { container, guild, client } = await setup(true);
  const sightings = new SightingHerald(client, container);
  const sighting = (await sightings.spawn(guild, NOW))!;
  assert.deepEqual([sighting.map, sighting.hoenn], ["MAP_ROUTE12", { map: "MAP_ROUTE110", place: "Route 110" }]);
  assert.ok("error" in claimSighting("g-twin", "may", "MAP_ROUTE12", NOW), "quem joga em Hoenn não está na Route 12");
  assert.ok("error" in claimSighting("g-twin", "ash", "MAP_ROUTE110", NOW));
  assert.ok("sighting" in claimSighting("g-twin", "may", "MAP_ROUTE110", NOW));
  const seen = (region: "kanto" | "hoenn") => sightingView({ data } as never, siteSighting(sighting, NOW), region);
  assert.deepEqual([seen("kanto").mapa, seen("hoenn").mapa], ["MAP_ROUTE12", "MAP_ROUTE110"]);

  const raids = new RaidHerald(client, container);
  const raid = (await raids.spawn(guild, { slot: "teste", start: NOW, now: NOW }))!;
  assert.deepEqual([raid.map, raid.hoenn?.map], ["MAP_ROUTE12", "MAP_ROUTE110"]);
  const may = enterRaid("g-twin", "may", "MAP_ROUTE110", NOW);
  const ash = enterRaid("g-twin", "ash", "MAP_ROUTE12", NOW);
  assert.ok("raid" in may && "raid" in ash && may.raid === ash.raid, "os dois tiram o HP do mesmo chefe");
  assert.ok("error" in enterRaid("g-twin", "may", "MAP_ROUTE12", NOW));
  sightings.stop();
  raids.stop();
  resetSightings();
  resetRaids();
});

test("aparição: com Hoenn trancada, só Kanto", async () => {
  resetSightings();
  const { container, guild, client } = await setup(false);
  const herald = new SightingHerald(client, container);
  const sighting = (await herald.spawn(guild, NOW))!;
  assert.deepEqual([sighting.map, sighting.hoenn], ["MAP_ROUTE12", undefined]);
  herald.stop();
  resetSightings();
});

test("Surto: todo lugar de Hoenn tem mato, e o Pokémon não vive nele em nenhuma das três versões", () => {
  for (const outbreak of OUTBREAKS) for (const edition of editionsOf("hoenn")) {
    const own = outbreakFor(outbreak, edition);
    const land = withEdition(loadWorld("hoenn"), edition).maps[own.map]?.encounters?.land;
    assert.ok(land && own.map === outbreak.hoenn?.map, outbreak.map);
    assert.ok(!land.mons.some((mon) => mon.species === own.species), own.species + " já vive em " + own.map);
    assert.ok(data.species(own.species.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-")), own.species);
  }
});

test("Surto: cada um lê o da sua versão, e o aviso de todo mundo só fala de Hoenn depois de liberada", () => {
  const container = { gameData: data, emojis: { pokemon: () => "" } } as unknown as Container;
  const event: GameEvent = { id: "x", kind: "surto", start: NOW, end: NOW + 1, outbreak: OUTBREAKS.find((entry) => entry.map === "MAP_ROUTE24")! };
  assert.match(eventTitle(container, event, false, { edition: "leafgreen" }), /Surto de Oddish$/);
  assert.match(describeEvent(container, event, false, { edition: "firered" }), /Route 24\*\* são \*\*Bellsprout\*\* \(Nv\. 12 a 14\)\.$/);
  assert.match(describeEvent(container, event, false, { edition: "ruby" }), /Route 110\*\* são \*\*Roselia/);
  assert.doesNotMatch(describeEvent(container, event, false), /Hoenn/);
  assert.match(describeEvent(container, event, false, { hoenn: true }), /Em Hoenn, \*\*Roselia\*\* em \*\*Route 110\*\*\./);
});
