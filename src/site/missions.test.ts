import assert from "node:assert/strict";
import { test } from "node:test";
import { dayKey, weekKey } from "../modules/chat/rules.js";
import { dailyMissions } from "../modules/missions/rules.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { canEncounter, missionAreasOf, missionsView, NEAREST, parseMissions, placesFor, regionPoints, type MissionArea } from "./missions.js";
import { createSite, type SiteRequest } from "./server.js";

const NOW = Date.parse("2026-12-22T15:00:00Z");
const DAY = dayKey(NOW);
const WEEK = weekKey(NOW);
const area = (map: string, label: string, dex: number[], soon = false, method = "land"): MissionArea => ({ map, label, soon, encounters: [{ method, rows: dex.map((entry) => ({ dex: entry })) }] });
const AREAS = [area("MAP_ROUTE1", "Route 1", [16, 19]), area("MAP_ROUTE12", "Route 12", [72, 129]), area("MAP_ROUTE19", "Route 19", [72]), area("MAP_ROUTE12", "Route 12", [72]), area("MAP_ONE_ISLAND", "One Island", [72], true), area("MAP_VIRIDIAN_FOREST", "Viridian Forest", [25, 10]), area("MAP_ROUTE21_NORTH", "Route 21", [72], false, "water")];
const SPECIES: Record<number, { slug: string; nome: string; types: ("water" | "normal" | "flying" | "electric" | "bug" | "poison")[] }> = {
  16: { slug: "pidgey", nome: "Pidgey", types: ["normal", "flying"] },
  19: { slug: "rattata", nome: "Rattata", types: ["normal"] },
  72: { slug: "tentacool", nome: "Tentacool", types: ["water", "poison"] },
  129: { slug: "magikarp", nome: "Magikarp", types: ["water"] },
  25: { slug: "pikachu", nome: "Pikachu", types: ["electric"] },
  10: { slug: "caterpie", nome: "Caterpie", types: ["bug"] },
};
const species = (dex: number) => SPECIES[dex];

test("missões no mapa: os lugares de um tipo, um por mapa, os visitados primeiro e sem os que ainda não estão no jogo", () => {
  const water = placesFor(AREAS, (dex) => Boolean(SPECIES[dex]?.types.includes("water")), new Set(["MAP_ROUTE19"]));
  assert.deepEqual(water, [{ mapa: "MAP_ROUTE19", nome: "Route 19" }, { mapa: "MAP_ROUTE12", nome: "Route 12" }]);
  // na água (Surf) só conta para quem já tem o Surf
  const surfing = placesFor(AREAS, (dex) => Boolean(SPECIES[dex]?.types.includes("water")), new Set(), canEncounter({ moves: { surf: "Lapras" }, rods: [] }));
  assert.deepEqual(surfing.map((spot) => spot.mapa), ["MAP_ROUTE12", "MAP_ROUTE19", "MAP_ROUTE21_NORTH"]);
});

test("missões no mapa: a pesca conta por vara (2 da Old Rod, 3 da Good Rod, 5 da Super Rod) e o Rock Smash só com ele", () => {
  const fishing = { mons: ["SPECIES_MAGIKARP", "SPECIES_MAGIKARP", "SPECIES_POLIWAG", "SPECIES_HORSEA", "SPECIES_GOLDEEN", "SPECIES_GYARADOS", "SPECIES_GYARADOS", "SPECIES_GYARADOS", "SPECIES_GYARADOS", "SPECIES_GYARADOS"].map((species) => ({ species })) };
  const dex: Record<string, number> = { SPECIES_MAGIKARP: 129, SPECIES_POLIWAG: 60, SPECIES_HORSEA: 116, SPECIES_GOLDEEN: 118, SPECIES_GYARADOS: 130, SPECIES_GEODUDE: 74 };
  const areas = missionAreasOf([{ id: "MAP_ROUTE4", label: "Route 4", encounters: { fishing, rockSmash: { mons: [{ species: "SPECIES_GEODUDE" }] } } }, { id: "MAP_X", label: "X", encounters: null }], (species) => dex[species]);
  assert.deepEqual(areas[0]!.encounters.map((table) => [table.method, table.rows.map((row) => row.dex)]), [["old-rod", [129, 129]], ["good-rod", [60, 116, 118]], ["super-rod", [130, 130, 130, 130, 130]], ["rock-smash", [74]]]);
  assert.equal(areas.length, 1);
  const where = (can: (method: string) => boolean, target: number) => placesFor(areas, (entry) => entry === target, new Set(), can).length;
  assert.equal(where(canEncounter({ moves: {}, rods: [] }), 129), 0, "sem vara não pesca");
  assert.equal(where(canEncounter({ moves: {}, rods: ["old-rod"] }), 129), 1);
  assert.equal(where(canEncounter({ moves: {}, rods: ["old-rod"] }), 60), 0, "Poliwag é da Good Rod");
  assert.equal(where(canEncounter({ moves: {}, rods: ["good-rod"] }), 60), 1);
  assert.equal(where(canEncounter({ moves: {}, rods: [] }), 74), 0);
  assert.equal(where(canEncounter({ moves: { "rock-smash": "Machop" }, rods: [] }), 74), 1);
});

test("missões no mapa: os lugares mais perto de quem joga primeiro (os de dentro contam pela entrada), só os 8 mais perto", () => {
  const box = (map: string, x: number, places: string[] = []) => ({ map, x, y: 0, w: 100, h: 100, places: places.map((view) => ({ view })) });
  const views = [
    { id: "kanto", areas: [box("MAP_ROUTE1", 0), box("MAP_ROUTE2", 1000, ["MAP_VIRIDIAN_FOREST"]), box("MAP_ROUTE12", 5000), box("MAP_ROUTE19", 3000)] },
    { id: "MAP_VIRIDIAN_FOREST", areas: [box("MAP_VIRIDIAN_FOREST", 0, ["MAP_FOREST_B1F"])] },
    { id: "MAP_FOREST_B1F", areas: [box("MAP_FOREST_B1F", 0)] },
  ];
  const points = regionPoints(views, "kanto");
  assert.deepEqual(points.get("MAP_FOREST_B1F"), { x: 1050, y: 50 }, "o andar de baixo fica na entrada da floresta em Kanto");
  const water = missionsView("1", parseMissions({ day: DAY, week: WEEK, list: [{ id: "d-catch-type", periodo: "dia", kind: "catch-type", target: 2, progress: 0, done: false, type: "water" }] }), { now: NOW, areas: AREAS, species, points, here: "MAP_ROUTE19" });
  assert.deepEqual(water[0]!.lugares!.map((spot) => spot.mapa), ["MAP_ROUTE19", "MAP_ROUTE12"]);
  const many = Array.from({ length: 20 }, (_, index) => area("MAP_R" + index, "R" + index, [72]));
  const manyPoints = new Map(many.map((entry, index) => [entry.map, { x: (20 - index) * 100, y: 0 }]));
  manyPoints.set("MAP_HOME", { x: 0, y: 0 });
  const far = missionsView("1", parseMissions({ day: DAY, week: WEEK, list: [{ id: "d-catch-type", periodo: "dia", kind: "catch-type", target: 2, progress: 0, done: false, type: "water" }] }), { now: NOW, areas: many, species, points: manyPoints, here: "MAP_HOME" });
  assert.equal(far[0]!.lugares!.length, NEAREST);
  assert.equal(far[0]!.total, 20);
  assert.equal(far[0]!.lugares![0]!.mapa, "MAP_R19", "o mais perto de casa vem primeiro");
});

test("missões no mapa: as do bot com o texto e os lugares; o tipo, o Pokémon da semana, o Surto e as aparições", () => {
  const saved = parseMissions({
    day: DAY,
    week: WEEK,
    list: [
      { id: "d-catch-type", periodo: "dia", kind: "catch-type", target: 2, progress: 1, done: false, type: "water" },
      { id: "d-chat", periodo: "dia", kind: "chat", target: 15, progress: 99, done: true },
      { id: "w-featured", periodo: "semana", kind: "featured", target: 1, progress: 0, done: false, species: 25 },
      { id: "w-outbreak", periodo: "semana", kind: "outbreak", target: 3, progress: 0, done: false },
      { id: "w-sighting", periodo: "semana", kind: "sighting", target: 2, progress: 0, done: false },
      { id: "x", periodo: "mes", kind: "catch", target: 1 },
      { id: "y", periodo: "dia", kind: "voar", target: 1 },
    ],
  });
  assert.equal(saved!.list.length, 5, "o que não é missão fica de fora");
  assert.equal(saved!.list[1]!.progress, 15, "o progresso não passa da meta");
  const view = missionsView("123", saved, { now: NOW, areas: AREAS, species });
  const byId = Object.fromEntries(view.map((mission) => [mission.id, mission]));
  assert.equal(byId["d-catch-type"]!.texto, "Capture 2 Pokémon do tipo Água");
  assert.deepEqual(byId["d-catch-type"]!.lugares!.map((spot) => spot.mapa), ["MAP_ROUTE12", "MAP_ROUTE19"]);
  assert.equal(byId["d-chat"]!.onde, undefined);
  assert.equal(byId["d-chat"]!.feita, true);
  assert.equal(byId["w-featured"]!.texto, "Capture o Pokémon da semana: Pikachu");
  assert.equal(byId["w-featured"]!.especie, "pikachu");
  assert.deepEqual(byId["w-featured"]!.lugares, [{ mapa: "MAP_VIRIDIAN_FOREST", nome: "Viridian Forest" }]);
  assert.equal(byId["w-outbreak"]!.onde, "surto");
  assert.equal(byId["w-sighting"]!.onde, "aparicoes");
});

test("missões no mapa: com o dia virado, as do dia saem do mesmo sorteio do bot e sem progresso; a semana velha some", () => {
  const old = parseMissions({ day: "2026-12-01", week: "2026-11-30", list: [{ id: "d-catch", periodo: "dia", kind: "catch", target: 3, progress: 3, done: true }] });
  const view = missionsView("123456789012345678", old, { now: NOW, areas: AREAS, species });
  assert.deepEqual(view.map((mission) => mission.id), dailyMissions("123456789012345678", DAY).map((mission) => mission.id));
  assert.ok(view.every((mission) => mission.valor === 0 && !mission.feita && mission.periodo === "dia"));
  assert.equal(missionsView("1", undefined, { now: NOW, areas: AREAS, species }).length, 3, "sem nada do bot também");
});

test("site: /api/eu/missoes pede login e mostra as missões de quem joga com os lugares do mapa de verdade", async () => {
  const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };
  const site = await createSite({ env: ENV });
  const userId = "323456789012345678";
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: userId, name: "Ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  const get = (pathname: string, extra: Partial<SiteRequest> = {}) => site.handle({ method: "GET", pathname, search: new URLSearchParams(), cookies, ...extra });
  assert.equal((await get("/api/eu/missoes", { cookies: {} })).status, 401);
  assert.deepEqual(JSON.parse((await get("/api/eu/missoes")).body.toString()), { jogo: false, missoes: [] });
  const now = Date.now();
  const state = { map: "MAP_PALLET_TOWN", player: { x: 6, y: 8, facing: "down", elevation: 3 }, flags: [], vars: {}, objectPerm: {}, visited: ["MAP_ROUTE2"] };
  const ranking = { money: 0, playMs: 0, caught: 0, seen: 0, shinies: 0, badges: 0, hallOfFame: 0, firstHallOfFameMs: null, firstHallOfFameAt: null, pokemonJump: 0, dodrio: 0, berryCrush: 0, steps: 0, linkWins: 0, linkLosses: 0, linkDraws: 0 };
  const profile = {
    trainerId: 1, startedAt: now, ranking, title: null, achievements: [], progress: {}, chat: { week: "", points: {}, streak: 0 }, season: { key: "", points: 0 }, team: [], caught: [],
    missions: { day: dayKey(now), week: weekKey(now), list: [{ id: "d-catch-type", periodo: "dia", kind: "catch-type", target: 2, progress: 0, done: false, type: "bug" }, { id: "w-featured", periodo: "semana", kind: "featured", target: 1, progress: 0, done: false, species: 25 }] },
  };
  await site.handle({ method: "POST", pathname: "/api/sincronizar", search: new URLSearchParams(), cookies: {}, authorization: "Bearer token-de-teste", body: { players: [{ userId, name: "Ash", female: false, guilds: ["111111111111111111"], updatedAt: now, state, profile }] } });
  const reply = JSON.parse((await get("/api/eu/missoes")).body.toString());
  const bug = reply.missoes.find((mission: { id: string }) => mission.id === "d-catch-type");
  const maps = bug.lugares.map((spot: { mapa: string }) => spot.mapa);
  assert.ok(maps.includes("MAP_VIRIDIAN_FOREST"), "Caterpie e Weedle na Viridian Forest");
  assert.equal(maps[0], "MAP_ROUTE2", "a rota que já visitou vem primeiro");
  const pikachu = reply.missoes.find((mission: { id: string }) => mission.id === "w-featured");
  assert.equal(pikachu.especie, "pikachu");
  assert.ok(pikachu.lugares.some((spot: { mapa: string }) => spot.mapa === "MAP_VIRIDIAN_FOREST"));
});
