import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { ChatRepository } from "../../db/repositories/ChatRepository.js";
import { MissionRepository } from "../../db/repositories/MissionRepository.js";
import { GameData } from "../gamedata/GameData.js";
import { dayKey, weekKey, type WildEntry } from "../chat/rules.js";
import { ACHIEVEMENTS, applyProgress, dailyMissions, featuredSpecies, lifetimeStep, missionStep, newAchievements, TOTAL_PERIOD, WEEKLY_EVENTS_FROM, weeklyMissions, type AchievementStats, type Mission, type ProgressEvent } from "./rules.js";
import { achievementStats, checkAchievements, recordProgress } from "./service.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { SeasonRepository } from "../../db/repositories/SeasonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { newGame } from "../campaign/state.js";

const NOW = Date.UTC(2026, 11, 15, 15);

test("missões: o sorteio é fixo por jogador e período, e cada uma conta o seu acontecimento", () => {
  const day = dayKey(NOW);
  const a = dailyMissions("u1", day);
  assert.equal(a.length, 3);
  assert.deepEqual(dailyMissions("u1", day), a, "o mesmo jogador vê as mesmas o dia todo");
  assert.equal(new Set(a.map((mission) => mission.kind)).size, 3, "sem repetir o tipo");
  const variety = new Set(Array.from({ length: 30 }, (_, index) => dailyMissions("u" + index, day).map((mission) => mission.kind).join()));
  assert.ok(variety.size > 5, "cada jogador tem as suas");
  const weekly = weeklyMissions("u1", weekKey(NOW), 16);
  assert.equal(weekly[0]!.kind, "featured");
  assert.equal(weekly.length, 3);

  const missions = [
    { id: "d-catch", kind: "catch" as const, target: 2, reward: { money: 600, items: [] } },
    { id: "d-catch-type", kind: "catch-type" as const, target: 1, type: "water" as const, reward: { money: 800, items: [] } },
    { id: "w-featured", kind: "featured" as const, target: 1, species: 16, reward: { money: 3000, items: [] } },
  ];
  let saved = { progress: {}, done: [] as string[] };
  let step = applyProgress(missions, saved, { kind: "caught", userId: "u1", species: 16, types: ["normal", "flying"] });
  assert.deepEqual(step.completed.map((mission) => mission.id), ["w-featured"]);
  saved = step.next;
  step = applyProgress(missions, saved, { kind: "wild-defeated", userId: "u1" });
  assert.deepEqual(step.completed, []);
  step = applyProgress(missions, step.next, { kind: "caught", userId: "u1", species: 7, types: ["water"] });
  assert.deepEqual(step.completed.map((mission) => mission.id), ["d-catch", "d-catch-type"]);
  assert.equal(step.all, true, "fechou as três");
  assert.deepEqual(applyProgress(missions, step.next, { kind: "caught", userId: "u1", species: 7, types: ["water"] }).completed, [], "cumprida não conta de novo");
});

test("Pokémon da semana: o mesmo para todos, muda com a semana e não é dos raros", () => {
  const pool: WildEntry[] = [
    { dex: 16, min: 2, weight: 40 },
    { dex: 19, min: 2, weight: 35 },
    { dex: 147, min: 15, weight: 1 },
    { dex: 41, min: 7, weight: 20 },
  ];
  const weeks = Array.from({ length: 12 }, (_, index) => featuredSpecies("2026-W" + index, pool));
  assert.ok(!weeks.includes(147));
  assert.ok(new Set(weeks).size > 1);
  assert.equal(featuredSpecies("2026-12-14", pool), featuredSpecies("2026-12-14", pool));
});

test("conquistas: saem dos números e não repetem", () => {
  const stats: AchievementStats = { caught: 30, shinies: 0, badges: 8, hallOfFame: 1, playMs: 0, hatched: 0, bestStreak: 7, chatMessages: 0, missions: 0, podiums: 0, wins: 0 };
  const ids = newAchievements(stats, []).map((entry) => entry.id);
  assert.deepEqual(ids, ["caught-1", "caught-25", "badge-1", "badge-4", "badge-8", "champion", "streak-7"]);
  assert.deepEqual(newAchievements(stats, ids), []);
  assert.equal(new Set(ACHIEVEMENTS.map((entry) => entry.id)).size, ACHIEVEMENTS.length);
  assert.ok(ACHIEVEMENTS.length + 1 <= 2 * 25, "cabem nos 2 menus de título (com o Sem título)");
});

test("missões no jogo: paga a cumprida, o bônus de fechar todas e desbloqueia a conquista", async () => {
  const db = await openDatabase("file::memory:");
  const missions = new MissionRepository(db);
  const gameData = await GameData.load();
  const money = new Map<string, number>();
  const bag: [string, number][] = [];
  const activity: string[] = [];
  const container = {
    missions,
    chat: new ChatRepository(db),
    gameData,
    config: { discord: { prefix: "." } },
    emojis: { item: () => "", type: () => "" },
    activity: (event: { kind: string; title?: string }) => void activity.push(event.kind + ":" + event.title),
    trainers: {
      find: async () => ({ userId: "u1" }),
      earn: async (id: string, amount: number) => void money.set(id, (money.get(id) ?? 0) + amount),
      achievementCounts: async () => ({ caught: 1, shinies: 0, badges: 0, hallOfFame: 0, playMs: 0 }),
    },
    bag: { get: async () => ({}), add: async (_id: string, item: string, quantity: number) => void bag.push([item, quantity]) },
    campaigns: { get: async () => undefined },
  } as unknown as Container;
  const daily = dailyMissions("u1", dayKey(NOW));
  // manda o acontecimento de cada missão do dia até cumprir todas
  const eventOf = (kind: string): ProgressEvent =>
    kind === "catch" || kind === "catch-type"
      ? ({ kind: "caught", userId: "u1", species: 7, types: [daily.find((mission) => mission.kind === "catch-type")?.type ?? "water"] })
      : kind === "wild"
        ? ({ kind: "wild-defeated", userId: "u1" })
        : kind === "trainer"
          ? ({ kind: "trainer-win", userId: "u1" })
          : kind === "chat"
            ? ({ kind: "chat", userId: "u1", weight: 1 })
            : ({ kind: "journey", userId: "u1" });
  const lines: string[] = [];
  for (const mission of daily) for (let index = 0; index < mission.target; index++) lines.push(...(await recordProgress(container, eventOf(mission.kind), NOW)));
  const saved = await missions.get("u1", "d:" + dayKey(NOW));
  assert.deepEqual([...saved.done].sort(), daily.map((mission) => mission.id).sort());
  assert.equal(lines.filter((line) => line.startsWith("📋 Missão do dia")).length, 3);
  assert.ok(lines.some((line) => line.startsWith("🎉 Todas as missões do dia")));
  assert.ok(bag.some(([item, quantity]) => item === "ultra-ball" && quantity === 3), "bônus do dia");
  assert.ok((money.get("u1") ?? 0) >= daily.reduce((sum, mission) => sum + mission.reward.money, 0));
  assert.ok(lines.some((line) => line.includes("**Novato**")), "a conquista da primeira captura");
  assert.ok(activity.includes("achievement:Novato"));
  assert.ok((await missions.completed("u1")) >= 3);
  const again = await recordProgress(container, { kind: "wild-defeated", userId: "u1" }, NOW);
  assert.ok(!again.some((line) => line.includes("Novato")), "a conquista não sai duas vezes");
});
test("missões da semana com o que é do servidor: só a partir da semana marcada, e cada uma conta o seu acontecimento", () => {
  const before = Array.from({ length: 60 }, (_, index) => weeklyMissions("u" + index, "2026-12-14", 25)).flat();
  assert.ok(before.every((mission) => !["outbreak", "sighting", "link"].includes(mission.kind)), "a semana que já começou não muda");
  const after = new Set(Array.from({ length: 60 }, (_, index) => weeklyMissions("u" + index, WEEKLY_EVENTS_FROM, 25)).flat().map((mission) => mission.kind));
  for (const kind of ["outbreak", "sighting", "link"]) assert.ok(after.has(kind as never), kind);
  const of = (kind: string) => ({ id: "w-" + kind, kind, target: 2, reward: { money: 1, items: [] } }) as Mission;
  assert.equal(missionStep(of("outbreak"), { kind: "caught", userId: "u", species: 35, types: [], outbreak: true }), 1);
  assert.equal(missionStep(of("outbreak"), { kind: "caught", userId: "u", species: 35, types: [] }), 0);
  assert.equal(missionStep(of("sighting"), { kind: "sighting", userId: "u", finished: false }), 1);
  assert.equal(missionStep(of("link"), { kind: "link-battle", userId: "u", won: false }), 1, "perder também conta");
  assert.deepEqual(lifetimeStep({ kind: "sighting", userId: "u", finished: true }), { sightings: 1, sightingWins: 1 });
  assert.deepEqual(lifetimeStep({ kind: "wild-defeated", userId: "u" }), {});
});

test("conquistas do servidor: aparição, Surto, batalhas entre jogadores e torneio", async () => {
  const db = await openDatabase("file::memory:");
  const missions = new MissionRepository(db);
  const container = {
    missions,
    chat: new ChatRepository(db),
    gameData: await GameData.load(),
    config: { discord: { prefix: "." } },
    emojis: { item: () => "", type: () => "" },
    trainers: { find: async () => ({ userId: "u1" }), earn: async () => undefined, achievementCounts: async () => ({ caught: 0, shinies: 0, badges: 0, hallOfFame: 0, playMs: 0, linkWins: 10 }) },
    bag: { get: async () => ({}), add: async () => undefined },
    campaigns: { get: async () => undefined },
    rooms: { count: async (kind: string) => (kind === "tournament-final" ? 1 : 0) },
  } as unknown as Container;
  const lines = await recordProgress(container, { kind: "sighting", userId: "u1", finished: true }, NOW);
  for (const title of ["Caça-Aparições", "Duelista", "Finalista"]) assert.ok(lines.some((line) => line.includes("**" + title + "**")), title);
  for (let index = 0; index < 9; index++) await recordProgress(container, { kind: "sighting", userId: "u1", finished: false }, NOW);
  for (let index = 0; index < 10; index++) await recordProgress(container, { kind: "caught", userId: "u1", species: 35, types: ["fairy" as never], outbreak: true }, NOW);
  assert.deepEqual((await missions.get("u1", TOTAL_PERIOD)).progress, { sightings: 10, sightingWins: 1, outbreak: 10 });
  const unlocked = (await missions.achievements("u1")).map((entry) => entry.id);
  for (const id of ["sighting-1", "sighting-10", "outbreak-10", "link-10", "tournament-final"]) assert.ok(unlocked.includes(id), id);
  assert.deepEqual((await missions.get("u1", TOTAL_PERIOD)).done, [], "o período total não conta como missão cumprida");
});

test("conquistas: duas checagens ao mesmo tempo (o .conquistas e o fim do torneio) anunciam a conquista nova uma vez só", async () => {
  const db = await openDatabase("file::memory:");
  const missions = new MissionRepository(db);
  const activity: string[] = [];
  const container = {
    missions,
    activity: (event: { kind: string; title?: string }) => void activity.push(event.kind + ":" + event.title),
    trainers: { achievementCounts: async () => ({ caught: 1, shinies: 0, badges: 0, hallOfFame: 0, playMs: 0 }) },
    campaigns: { get: async () => undefined },
  } as unknown as Container;
  const [a, b] = await Promise.all([checkAchievements(container, "u1", NOW), checkAchievements(container, "u1", NOW)]);
  assert.equal([...a, ...b].filter((entry) => entry.id === "caught-1").length, 1);
  assert.deepEqual(activity, ["achievement:Novato"]);
});

test("conquistas: os números saem com consultas leves (sem ler o save inteiro nem listar todos os torneios) e dão o mesmo resultado", async () => {
  const db = await openDatabase("memory:");
  const trainers = new TrainerRepository(db);
  const campaigns = new CampaignRepository(db);
  const pokemon = new PokemonRepository(db);
  const pokedex = new PokedexRepository(db);
  const chat = new ChatRepository(db);
  const missions = new MissionRepository(db);
  const seasons = new SeasonRepository(db);
  const rooms = new RoomRepository(db);
  const gameData = await GameData.load();
  await trainers.create("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  await trainers.raisePlayMs("u1", 5 * 3_600_000);
  for (let index = 0; index < 3; index++) await trainers.addLinkBattle(["u1"], "win");
  const game = newGame();
  await campaigns.save("u1", { ...game, flags: [...game.flags, "FLAG_BADGE01_GET", "FLAG_BADGE02_GET", "FLAG_BADGE05_GET"], vars: { ...game.vars, SLIDEDEX_STAT_HATCHED_EGGS: 4 }, hallOfFame: [{ at: "2026-12-01T00:00:00Z", mons: [] }, { at: "2026-12-02T00:00:00Z", mons: [] }] });
  for (const [index, [species, shiny]] of ([[1, false], [4, true], [7, false]] as const).entries()) await pokemon.insert("u1", index + 1, createPokemon(gameData, { species, level: 10, versionGroup: "firered-leafgreen", otId: 1, shiny }), null);
  await pokedex.markCaught("u1", [1, 16, 19]);
  await chat.savePlayer("u1", { day: "2026-12-21", dayMessages: 3, friendshipDay: 0, streak: 2, streakDay: null, bestStreak: 9, eggSteps: 0, messages: 321 });
  await missions.save("u1", "d:2026-12-20", { progress: {}, done: ["a", "b"] });
  await missions.save("u1", TOTAL_PERIOD, { progress: { sightings: 7, sightingWins: 2, outbreak: 11 }, done: [] });
  for (const [season, place] of [["2026-10", 1], ["2026-11", 3]] as const) {
    await seasons.add("u1", season, 50);
    await seasons.claimPlace("u1", season, place);
  }
  await rooms.save("tournament-win", "g1:a", { userId: "u1" }, 253_402_300_799_000);
  await rooms.save("tournament-win", "g2:b", { userId: "u2" }, 253_402_300_799_000);
  await rooms.save("tournament-final", "g1:a", { players: ["u1", "u2"] }, 253_402_300_799_000);
  await rooms.save("tournament-final", "g3:c", { players: ["u3", "u1"] }, 253_402_300_799_000);
  await rooms.save("tournament-final", "g4:d", { players: ["u3", "u4"] }, 253_402_300_799_000);
  const heavy = <T extends object>(repo: T, names: string[]) => Object.assign(Object.create(repo) as T, Object.fromEntries(names.map((name) => [name, async () => assert.fail("chamou " + name)])));
  const container = {
    trainers: heavy(trainers, ["rankingStats"]),
    campaigns: heavy(campaigns, ["get", "all"]),
    rooms: heavy(rooms, ["list"]),
    chat,
    missions,
    seasons,
  } as unknown as Container;
  assert.deepEqual(await achievementStats(container, "u1"), {
    caught: 5,
    shinies: 1,
    badges: 3,
    hallOfFame: 2,
    playMs: 5 * 3_600_000,
    hatched: 4,
    bestStreak: 9,
    chatMessages: 321,
    missions: 2,
    podiums: 2,
    wins: 1,
    tournaments: 1,
    finals: 2,
    linkWins: 3,
    sightings: 7,
    sightingWins: 2,
    outbreak: 11,
  });
});
