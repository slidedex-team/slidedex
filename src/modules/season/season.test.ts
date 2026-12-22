import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { MissionRepository } from "../../db/repositories/MissionRepository.js";
import { SeasonRepository } from "../../db/repositories/SeasonRepository.js";
import { GameData } from "../gamedata/GameData.js";
import { recordProgress } from "../missions/service.js";
import { activityPoints, nextSeason, progressPoints, SEASON_MIN_POINTS, SEASON_POINTS, SEASON_PRIZES, seasonEnd, seasonKey, seasonName, seasonWinners } from "./rules.js";
import { awardSeasons, recordSeasonActivity } from "./service.js";
import { until } from "../../testing/until.js";

const NOW = Date.UTC(2026, 11, 15, 15);

test("temporada: o mês de Brasília, a virada e o nome", () => {
  // 31/12 às 23h59 em Brasília ainda é dezembro; meia-noite já é janeiro
  assert.equal(seasonKey(Date.UTC(2027, 0, 1, 2, 59)), "2026-12");
  assert.equal(seasonKey(Date.UTC(2027, 0, 1, 3, 0)), "2027-01");
  assert.equal(nextSeason("2026-12"), "2027-01");
  assert.equal(nextSeason("2027-01"), "2027-02");
  assert.equal(seasonEnd("2026-12"), Date.UTC(2027, 0, 1, 3, 0));
  assert.equal(seasonName("2026-12"), "dezembro de 2026");
  assert.equal(seasonName("2027-03"), "março de 2027");
});

test("temporada: quanto cada coisa vale e o pódio", () => {
  assert.equal(progressPoints({ kind: "caught", userId: "u", species: 1, types: ["grass"] }), SEASON_POINTS.caught);
  assert.equal(progressPoints({ kind: "caught", userId: "u", species: 1, types: ["grass"], shiny: true }), SEASON_POINTS.caught + SEASON_POINTS.shiny);
  assert.equal(progressPoints({ kind: "trainer-win", userId: "u" }), SEASON_POINTS.trainerWin);
  assert.equal(progressPoints({ kind: "chat", userId: "u", weight: 2 }), 0, "a conversa tem o ranking dela");
  assert.equal(progressPoints({ kind: "wild-defeated", userId: "u" }), 0);
  assert.deepEqual(activityPoints({ kind: "badge", userId: "u", badge: 1 }), [{ userId: "u", points: SEASON_POINTS.badge }]);
  assert.deepEqual(activityPoints({ kind: "link-battle", format: "single", winners: ["a"], losers: ["b"], draw: false }), [{ userId: "a", points: SEASON_POINTS.linkWin }]);
  assert.deepEqual(activityPoints({ kind: "link-battle", format: "single", winners: [], losers: ["a", "b"], draw: true }).map((entry) => entry.points), [SEASON_POINTS.linkDraw, SEASON_POINTS.linkDraw]);
  assert.deepEqual(activityPoints({ kind: "key-item", userId: "u", item: "bicycle" }), []);
  const winners = seasonWinners([
    { userId: "a", points: 80 },
    { userId: "b", points: 300 },
    { userId: "c", points: SEASON_MIN_POINTS - 1 },
    { userId: "d", points: 120 },
    { userId: "e", points: 60 },
  ]);
  assert.deepEqual(
    winners.map((entry) => [entry.userId, entry.place]),
    [
      ["b", 1],
      ["d", 2],
      ["a", 3],
    ],
  );
  assert.deepEqual(winners[0]!.prize, SEASON_PRIZES[0]);
});

function fakeGuild(id: string, members: string[], joinedTimestamp?: number) {
  return {
    id,
    joinedTimestamp,
    members: {
      cache: new Map(),
      fetch: async ({ user }: { user: string[] }) => new Map(user.filter((userId) => members.includes(userId)).map((userId) => [userId, { user: { username: "n" + userId } }])),
    },
  };
}

test("temporada no jogo: soma com as missões e a atividade, e o pódio de cada servidor paga uma vez por pessoa", async () => {
  const db = await openDatabase("file::memory:");
  const seasons = new SeasonRepository(db);
  const money = new Map<string, number>();
  const sent: { channel: string; body: string }[] = [];
  const container = {
    missions: new MissionRepository(db),
    seasons,
    gameData: await GameData.load(),
    config: { discord: { prefix: "." } },
    emojis: { item: () => "", type: () => "" },
    activity: () => undefined,
    logger: { info: () => undefined, warn: () => undefined },
    trainers: {
      find: async () => ({ userId: "u1" }),
      earn: async (id: string, amount: number) => void money.set(id, (money.get(id) ?? 0) + amount),
      achievementCounts: async () => ({ caught: 1, shinies: 0, badges: 0, hallOfFame: 0, playMs: 0 }),
    },
    bag: { get: async () => ({}), add: async () => undefined },
    campaigns: { get: async () => undefined },
    guildSettings: { withAnnouncements: async () => [{ guildId: "g1", announceChannelId: "c1" }] },
  } as unknown as Container;

  await recordProgress(container, { kind: "caught", userId: "u1", species: 25, types: ["electric"], shiny: true }, NOW);
  const afterCatch = await seasons.of("u1", "2026-12");
  // a captura shiny (1 + 10), mais a conquista da primeira captura (10) e a missão de captura que ela tenha cumprido
  assert.ok(afterCatch >= SEASON_POINTS.caught + SEASON_POINTS.shiny + SEASON_POINTS.achievement, String(afterCatch));
  recordSeasonActivity(container, { kind: "badge", userId: "u1", badge: 1 }, NOW);
  recordSeasonActivity(container, { kind: "link-battle", format: "single", winners: ["u2"], losers: ["u1"], draw: false }, NOW);
  await until(async () => (await seasons.of("u1", "2026-12")) === afterCatch + SEASON_POINTS.badge && (await seasons.of("u2", "2026-12")) === SEASON_POINTS.linkWin);
  assert.equal(await seasons.of("u1", "2026-12"), afterCatch + SEASON_POINTS.badge);
  assert.equal(await seasons.of("u2", "2026-12"), SEASON_POINTS.linkWin);
  assert.equal(await seasons.of("u1", "2027-01"), 0, "o mês seguinte começa do zero");

  await seasons.add("u3", "2026-12", 500);
  await seasons.add("u4", "2026-12", 400);
  const client = {
    guilds: { cache: new Map([["g1", fakeGuild("g1", ["u1", "u3", "u4"])], ["g2", fakeGuild("g2", ["u3", "u4"])]]) },
    channels: { fetch: async (channel: string) => ({ isSendable: () => true, send: async (body: unknown) => void sent.push({ channel, body: JSON.stringify(body) }) }) },
  } as unknown as Client;
  assert.equal(await awardSeasons(client, container, NOW), 0, "a temporada de agora ainda não acabou");
  const JANUARY = Date.UTC(2027, 0, 2, 12);
  assert.equal(await awardSeasons(client, container, JANUARY), 2);
  assert.equal(money.get("u3"), SEASON_PRIZES[0]!.money, "1º nos dois servidores, ganha uma vez só");
  assert.equal(money.get("u4"), SEASON_PRIZES[1]!.money);
  assert.equal(money.get("u2"), undefined, "u2 não está em nenhum dos servidores");
  assert.equal(sent.length, 1, "só o servidor com canal de avisos recebe o cartão");
  assert.match(sent[0]!.body, /dezembro de 2026/);
  assert.equal(await awardSeasons(client, container, JANUARY), 0, "não premia duas vezes");
  assert.deepEqual(await seasons.podiums("u3"), { podiums: 1, wins: 1 });
  assert.ok((await container.missions!.achievements("u3")).some((entry) => entry.id === "win-1"), "a conquista de campeão da temporada");
});

test("temporada: o servidor que chegou depois da virada não recebe o pódio velho, e a temporada já premiada não é lida de novo", async () => {
  const db = await openDatabase("file::memory:");
  const seasons = new SeasonRepository(db);
  const sent: string[] = [];
  const container = {
    missions: new MissionRepository(db),
    seasons,
    gameData: await GameData.load(),
    config: { discord: { prefix: "." } },
    emojis: { item: () => "", type: () => "" },
    activity: () => undefined,
    logger: { info: () => undefined, warn: () => undefined },
    trainers: { find: async () => ({ userId: "u1" }), earn: async () => undefined, achievementCounts: async () => ({ caught: 1, shinies: 0, badges: 0, hallOfFame: 0, playMs: 0 }) },
    bag: { get: async () => ({}), add: async () => undefined },
    campaigns: { get: async () => undefined },
    guildSettings: { withAnnouncements: async () => [{ guildId: "novo", announceChannelId: "c-novo" }, { guildId: "velho", announceChannelId: "c-velho" }] },
  } as unknown as Container;
  await seasons.add("u1", "2026-12", 500);
  const MARCH = Date.UTC(2027, 2, 10, 12);
  const guilds = new Map([["velho", fakeGuild("velho", ["u1"], Date.UTC(2026, 5, 1))]]);
  const client = { guilds: { cache: guilds }, channels: { fetch: async (channel: string) => ({ isSendable: () => true, send: async () => void sent.push(channel) }) } } as unknown as Client;
  assert.equal(await awardSeasons(client, container, Date.UTC(2027, 0, 2, 12)), 1);
  assert.deepEqual(sent, ["c-velho"]);
  // em março o bot entra num servidor novo: nada do pódio de dezembro lá
  guilds.set("novo", fakeGuild("novo", ["u1"], Date.UTC(2027, 1, 20)));
  let reads = 0;
  const season = seasons.season.bind(seasons);
  seasons.season = async (key: string) => (reads++, season(key));
  assert.equal(await awardSeasons(client, container, MARCH), 0);
  assert.deepEqual(sent, ["c-velho"], "o servidor novo não recebe o cartão de dezembro");
  assert.equal(reads, 0, "a temporada já premiada em todos os servidores não é carregada de novo");
});
