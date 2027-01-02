import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { ClockLease } from "../../core/clockLease.js";
import { openDatabase } from "../../db/client.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { Pauses } from "../ops/pause.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { newGame } from "../campaign/state.js";
import { SeasonRepository } from "../../db/repositories/SeasonRepository.js";
import { maxHpOf } from "../../domain/evolution/stats.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { GameData } from "../gamedata/GameData.js";
import { seasonKey } from "../season/rules.js";
import {
  applySightingBattle,
  helperRewards,
  hpPercent,
  inSightingHours,
  nextSightingAt,
  SIGHTING_POOL,
  sightingBusy,
  sightingLevel,
  sightingMapAllowed,
  sightingPlace,
  sightingSpecies,
  type Sighting,
} from "./rules.js";
import { claimSighting, putSighting, releaseSighting, resetSightings, settleSightingBattle, SightingHerald, sightingIn } from "./service.js";

const data = await GameData.load();
const NOW = Date.UTC(2026, 11, 19, 18);

function sighting(extra: Partial<Sighting> = {}): Sighting {
  const pokemon = createPokemon(data, { species: 143, level: 30, versionGroup: "firered-leafgreen", otId: 0, shiny: false });
  const maxHp = maxHpOf(data, pokemon);
  return { id: "s1", guildId: "g1", pokemon: { ...pokemon, hp: maxHp }, maxHp, map: "MAP_ROUTE12", place: "Route 12", start: NOW, end: NOW + 3 * 3_600_000, state: "active", damage: {}, ...extra };
}

test("aparição: a espécie cabe no nível (o estágio da família vem dele) e todas existem nos dados", () => {
  for (const entry of SIGHTING_POOL) for (const [name] of entry.stages) assert.ok(data.species(name), name + " existe");
  assert.equal(sightingSpecies(8, 0.99), "eevee", "no nível 8 só cabe o Eevee");
  assert.equal(sightingSpecies(12, 0), "dratini");
  assert.ok(["dratini", "larvitar", "bagon", "beldum", "eevee"].includes(sightingSpecies(12, 0.99)), "no nível 12, as famílias de nível baixo");
  assert.equal(sightingSpecies(60, 0), "dragonite");
  assert.equal(sightingSpecies(40, 0.1), "pupitar");
  assert.equal(sightingSpecies(70, 0.99), "aerodactyl");
});

test("aparição: o nível é a mediana do mais forte de cada um, mais 2, entre 8 e 70", () => {
  assert.equal(sightingLevel([]), 8);
  assert.equal(sightingLevel([10, 30, 50]), 32);
  assert.equal(sightingLevel([5]), 8);
  assert.equal(sightingLevel([100, 99]), 70);
});

test("aparição: o lugar sai dos lugares visitados, com mais chance onde mais gente passou", () => {
  const visits = new Map([["MAP_ROUTE1", 1], ["MAP_ROUTE2", 3]]);
  assert.equal(sightingPlace(visits, 0), "MAP_ROUTE1");
  assert.equal(sightingPlace(visits, 0.3), "MAP_ROUTE2");
  assert.equal(sightingPlace(new Map(), 0.5), undefined);
  assert.ok(!sightingMapAllowed("MAP_SAFARI_ZONE_CENTER") && !sightingMapAllowed("MAP_POKEMON_TOWER_3F") && sightingMapAllowed("MAP_ROUTE12"));
});

test("aparição: a próxima começa sempre das 10h às 22h de Brasília", () => {
  for (let hour = 0; hour < 24; hour++) {
    for (const roll of [0, 0.5, 0.99]) {
      const at = nextSightingAt(Date.UTC(2026, 11, 19, hour), roll, roll);
      assert.ok(inSightingHours(at), "das " + hour + "h UTC, roll " + roll);
      assert.ok(at > Date.UTC(2026, 11, 19, hour));
    }
  }
  assert.ok(inSightingHours(Date.UTC(2026, 11, 19, 13)), "10h de Brasília");
  assert.ok(!inSightingHours(Date.UTC(2026, 11, 20, 1)), "22h de Brasília");
});

test("aparição: quem ficou dormindo guarda quantos turnos faltam para o próximo", () => {
  const slept = applySightingBattle(sighting(), "a", 4, { hp: 10, status: "sleep", sleepTurns: 2 }, NOW);
  assert.deepEqual([slept.pokemon.status, slept.pokemon.sleepTurns], ["sleep", 2]);
  // capturado ou derrotado: o do servidor fica como estava
  assert.equal(applySightingBattle(slept, "b", 7, { hp: 10, status: "sleep", sleepTurns: 1 }, NOW).pokemon.sleepTurns, 2);
});

test("aparição: fugir ou perder deixa o HP e o status; capturar ou derrotar acaba e divide o prêmio", () => {
  const start = sighting();
  const fled = applySightingBattle(start, "a", 4, { hp: Math.floor(start.maxHp / 2), status: "paralysis" }, NOW);
  assert.equal(fled.state, "active");
  assert.equal(fled.pokemon.status, "paralysis");
  assert.equal(hpPercent(fled), Math.round((Math.floor(start.maxHp / 2) / start.maxHp) * 100));
  assert.equal(fled.damage.a, start.maxHp - Math.floor(start.maxHp / 2));
  const lost = applySightingBattle(fled, "b", 2, { hp: 10, status: "paralysis" }, NOW);
  assert.equal(lost.pokemon.hp, 10);
  assert.equal(lost.damage.b, Math.floor(start.maxHp / 2) - 10);
  assert.equal(applySightingBattle(lost, "c", 4, { hp: 50, status: null }, NOW).pokemon.hp, 10, "o HP nunca volta a subir");
  const caught = applySightingBattle(lost, "c", 7, { hp: 10, status: "paralysis" }, NOW);
  assert.deepEqual([caught.state, caught.winner, caught.damage.c], ["caught", "c", undefined]);
  const defeated = applySightingBattle(lost, "c", 1, { hp: 0, status: null }, NOW);
  assert.deepEqual([defeated.state, defeated.winner, defeated.damage.c], ["defeated", "c", 10]);
  const rewards = helperRewards(defeated);
  assert.deepEqual(rewards.map((reward) => reward.userId), ["a", "b", "c"], "quem tirou mais vem primeiro");
  assert.ok(rewards.every((reward) => reward.money >= 300));
  assert.equal(Math.round(rewards.reduce((sum, reward) => sum + reward.share, 0) * 100), 100);
});

test("aparição: uma batalha por vez, e a vez volta quando o tempo dela passa", () => {
  resetSightings();
  putSighting(sighting());
  assert.ok(sightingIn("g1", NOW));
  assert.equal(sightingIn("g2", NOW), undefined);
  assert.equal(sightingIn("g1", NOW + 4 * 3_600_000), undefined, "depois de 3 horas ele vai embora");
  assert.ok("error" in claimSighting("g1", "a", "MAP_ROUTE1", NOW), "só no lugar dele");
  const first = claimSighting("g1", "a", "MAP_ROUTE12", NOW);
  assert.ok("sighting" in first);
  const second = claimSighting("g1", "b", "MAP_ROUTE12", NOW + 60_000);
  assert.ok("error" in second && /batalhando/.test(second.error));
  assert.ok("sighting" in claimSighting("g1", "a", "MAP_ROUTE12", NOW + 60_000), "quem já está com a vez continua");
  assert.ok("sighting" in claimSighting("g1", "b", "MAP_ROUTE12", NOW + 11 * 60_000), "passou o tempo da batalha");
  releaseSighting("s1", "b");
  assert.equal(sightingBusy(sightingIn("g1", NOW)!, "c", NOW), undefined);
});

test("aparição: o fim da batalha guarda o HP e, capturado, paga quem ajudou e dá pontos na temporada", async () => {
  resetSightings();
  const db = await openDatabase("file::memory:");
  const seasons = new SeasonRepository(db);
  const earned: [string, number][] = [];
  const container = { gameData: data, seasons, emojis: { pokemon: () => "" }, trainers: { earn: async (userId: string, amount: number) => void earned.push([userId, amount]) } } as unknown as Container;
  const start = sighting();
  putSighting(start);
  const half = Math.floor(start.maxHp / 2);
  const after = await settleSightingBattle(container, "s1", "a", 4, { hp: half, status: null }, NOW);
  assert.match(after.join("\n"), /ficou com \d+% do HP/);
  assert.equal(sightingIn("g1", NOW)!.pokemon.hp, half);
  const done = await settleSightingBattle(container, "s1", "b", 7, { hp: half, status: null }, NOW);
  assert.match(done[0]!, /Você capturou o \*\*Snorlax\*\* do servidor! \+15 pontos na temporada/);
  assert.equal(sightingIn("g1", NOW), undefined, "capturado, ele some");
  assert.deepEqual(earned.map(([userId]) => userId), ["a"], "só quem tirou HP ganha a parte");
  const points = Object.fromEntries((await seasons.season(seasonKey(NOW))).map((row) => [row.userId, row.points]));
  assert.deepEqual(points, { a: 3, b: 15 });
  assert.deepEqual(await settleSightingBattle(container, "s1", "c", 7, undefined, NOW), [], "depois do fim não vale de novo");
});

test("aparição: a volta do relógio que demora mais de um minuto não faz a seguinte criar outra no mesmo servidor", async () => {
  resetSightings();
  const guild = { id: "g1" };
  const herald = new SightingHerald({ guilds: { cache: new Map([["g1", guild]]) } } as never, {} as Container);
  const at = await herald.schedule("g1", NOW);
  let spawned = 0;
  let release = () => {};
  const slow = new Promise<void>((resolve) => (release = resolve));
  herald.spawn = async () => {
    spawned++;
    await slow;
    putSighting(sighting({ end: at + 3 * 3_600_000 }));
    return sightingIn("g1", at);
  };
  const first = herald.tick(at);
  const second = herald.tick(at);
  release();
  await Promise.all([first, second]);
  assert.equal(spawned, 1, "uma aparição só");
  herald.stop();
  resetSightings();
});

test("aparição: com os avisos pausados nenhuma começa e a que estava lá vai embora sem cartão no canal", async () => {
  resetSightings();
  const sent: unknown[] = [];
  const pauses = new Pauses();
  const container = { gameData: data, emojis: { pokemon: () => "" }, config: { discord: { prefix: "." } }, pauses, guildSettings: { get: async () => ({ spawnChannelIds: ["selvagens"] }) } } as unknown as Container;
  const herald = new SightingHerald({ guilds: { cache: new Map([["g1", { id: "g1" }]]) }, channels: { fetch: async () => ({ isSendable: () => true, send: async (payload: unknown) => void sent.push(payload) }) } } as never, container);
  let spawned = 0;
  herald.spawn = async () => (spawned++, undefined);
  await pauses.pause("avisos", { by: "dono", at: NOW });
  putSighting(sighting({ end: NOW }));
  await herald.tick(NOW + 60_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sightingIn("g1", NOW + 60_000), undefined);
  const at = await herald.schedule("g1", NOW);
  await herald.tick(at);
  assert.deepEqual([spawned, sent.length], [0, 0]);
  await pauses.resume("avisos");
  await herald.tick(at);
  assert.equal(spawned, 1, "sem a pausa, volta ao normal");
  putSighting(sighting({ end: at }));
  await herald.tick(at + 60_000);
  for (let turn = 0; turn < 50 && !sent.length; turn++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent.length, 1);
  herald.stop();
  resetSightings();
});

test("aparição no deploy: a instância que pega o relógio relê o banco e esquece a que a outra já encerrou", async () => {
  resetSightings();
  const rooms = new RoomRepository(await openDatabase("memory:"));
  putSighting(sighting());
  await rooms.save("sighting-next", "g1", { guildId: "g1", at: NOW + 86_400_000 }, NOW + 3 * 86_400_000);
  const herald = new SightingHerald({ guilds: { cache: new Map([["g1", { id: "g1" }]]) } } as never, { rooms, clock: new ClockLease(rooms) } as unknown as Container);
  await herald.tick(NOW + 60_000);
  assert.equal(sightingIn("g1", NOW + 60_000), undefined, "capturada na outra instância, não volta aqui");
  herald.stop();
  resetSightings();
});

test("aparição: o lugar sai de por onde os do servidor passaram, sem carregar todos os saves", async () => {
  resetSightings();
  const db = await openDatabase("memory:");
  const trainers = new TrainerRepository(db);
  const repo = new CampaignRepository(db);
  for (const [index, userId] of ["u1", "u2"].entries()) await trainers.create(userId, { trainerId: index + 1, secretId: 1 }, { gender: "male", clockOffset: 0 });
  await repo.save("u1", { ...newGame(), map: "MAP_PALLET_TOWN", visited: ["MAP_ROUTE12"] });
  await repo.save("u2", { ...newGame(), map: "MAP_ROUTE1", visited: [] });
  const campaigns = Object.assign(Object.create(repo) as CampaignRepository, { all: async () => assert.fail("carregou todos os saves") });
  const guild = { id: "g-spawn", members: { cache: new Map(), fetch: async () => new Map([["u1", { user: { username: "u1" } }]]) } };
  const container = { gameData: data, campaigns, pokemon: { party: async () => [] }, guildSettings: { get: async () => ({ spawnChannelIds: [] }) }, emojis: { pokemon: () => "" }, config: { discord: { prefix: "." } } } as unknown as Container;
  const herald = new SightingHerald({ guilds: { cache: new Map() }, channels: { fetch: async () => null } } as never, container);
  const spawned = await herald.spawn(guild as never, NOW);
  assert.equal(spawned?.map, "MAP_ROUTE12", "só o u1 é do servidor, e só ele passou pela Route 12");
  herald.stop();
  resetSightings();
});
