import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { Guild } from "discord.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository, type RankingStats } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { Container } from "../../core/container.js";
import { paths } from "../../shared/paths.js";
import { rankingCard } from "../../commands/trainer/ranking.js";
import { newGame } from "../campaign/state.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { playTime, rankEntries, rankingCategory, RANKING_CATEGORIES } from "./ranking.js";

const data = await GameData.load();

function stats(userId: string, extra: Partial<RankingStats>): RankingStats {
  return { userId, female: false, money: 0, playMs: 0, caught: 0, seen: 0, shinies: 0, badges: 0, hallOfFame: 0, firstHallOfFameMs: null, firstHallOfFameAt: null, pokemonJump: 0, dodrio: 0, berryCrush: 0, steps: 0, linkWins: 0, linkLosses: 0, linkDraws: 0, ...extra };
}

test("Ranking: ordem com desempate, empate de verdade divide a posição e quem não pontua fica de fora", () => {
  const pokedex = rankingCategory("pokedex");
  const ranked = rankEntries(pokedex, [stats("a", { caught: 10, seen: 20 }), stats("b", { caught: 12, seen: 12 }), stats("c", { caught: 10, seen: 25 }), stats("d", { caught: 10, seen: 20 }), stats("e", {})]);
  assert.deepEqual(ranked.map((entry) => [entry.stats.userId, entry.position]), [["b", 1], ["c", 2], ["a", 3], ["d", 3]]);
  assert.equal(pokedex.value(ranked[0]!.stats), "12 capturados");
  assert.equal(pokedex.value(stats("x", { caught: 1 })), "1 capturado");

  const champions = rankEntries(rankingCategory("hall-of-fame"), [stats("old", { hallOfFame: 2, firstHallOfFameAt: "2026-01-01T00:00:00Z" }), stats("fast", { hallOfFame: 1, firstHallOfFameMs: 3_600_000 * 5 + 60_000 * 7 }), stats("slow", { hallOfFame: 1, firstHallOfFameMs: 3_600_000 * 9 })]);
  assert.deepEqual(champions.map((entry) => entry.stats.userId), ["fast", "slow", "old"], "quem virou Campeão mais rápido; save sem tempo vai para o fim");
  assert.equal(rankingCategory("hall-of-fame").value(champions[0]!.stats), "Campeão em 5:07");

  const badges = rankEntries(rankingCategory("badges"), [stats("a", { badges: 8, playMs: 9e6 }), stats("b", { badges: 8, playMs: 5e6 }), stats("c", { badges: 3 })]);
  assert.deepEqual(badges.map((entry) => entry.stats.userId), ["b", "a", "c"]);
  assert.equal(rankingCategory("nada").id, "pokedex");
  assert.equal(playTime(125 * 60_000 + 59_000), "2:05");
  assert.equal(new Set(RANKING_CATEGORIES.map((category) => category.id)).size, RANKING_CATEGORIES.length);
});

test("Ranking: Batalhas link pelas vitórias (empate: menos derrotas) e quem nunca venceu fica de fora", () => {
  const link = rankingCategory("link-battles");
  assert.equal(link.label, "Batalhas link");
  const ranked = rankEntries(link, [stats("a", { linkWins: 5, linkLosses: 4 }), stats("b", { linkWins: 5, linkLosses: 1 }), stats("c", { linkWins: 9, linkLosses: 9 }), stats("d", { linkLosses: 3, linkDraws: 2 })]);
  assert.deepEqual(ranked.map((entry) => [entry.stats.userId, entry.position]), [["c", 1], ["b", 2], ["a", 3]]);
  assert.equal(link.value(ranked[0]!.stats), "9 vitórias");
  assert.equal(link.value(stats("x", { linkWins: 1 })), "1 vitória");
  assert.equal(link.short(stats("x", { linkWins: 1234 })), "1.234");
  assert.ok(RANKING_CATEGORIES.length <= 25, "cabe no select");
});

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const pokedex = new PokedexRepository(db);
  const campaigns = new CampaignRepository(db);
  const game = new TrainerService(data, trainers, pokemon, new BagRepository(db));
  for (const [user, gender] of [["a", "male"], ["b", "female"], ["c", "male"]] as const) await game.register(user, { trainerId: 1, secretId: 2 }, { gender, clockOffset: 0 });
  await game.addPokemon("a", createPokemon(data, { species: 4, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: true }, seededRng(1)), null);
  await game.addPokemon("a", createPokemon(data, { species: 16, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(2)), null);
  await pokedex.markSeen("a", [19, 4]);
  await pokedex.markCaught("b", [1, 2, 3]);
  const state = newGame();
  state.flags.push("FLAG_BADGE01_GET", "FLAG_BADGE02_GET", "FLAG_SYS_GAME_CLEAR");
  state.hallOfFame = [{ at: "2026-12-01T00:00:00.000Z", playMs: 7_200_000, mons: [] }];
  state.minigames = { pokemonJump: { jumpsInRow: 3, bestScore: 1234, excellentsInRow: 1 }, berryCrush: [0, 300, 700, 0] };
  state.vars.SLIDEDEX_STAT_STEPS = 4321;
  await campaigns.save("b", state);
  await trainers.addLinkBattle(["a"], "win");
  await trainers.addLinkBattle(["a"], "win");
  await trainers.addLinkBattle(["b"], "loss");
  await trainers.addLinkBattle(["a", "b"], "draw");
  return { trainers, pokemon, pokedex, campaigns };
}

test("Ranking: rankingStats lê o save pelo SQLite (insígnias, Hall of Fame, minijogos) e junta a Pokédex com os Pokémon guardados", async () => {
  const { trainers } = await setup();
  const rows = Object.fromEntries((await trainers.rankingStats()).map((row) => [row.userId, row]));
  assert.equal(rows.a!.caught, 2, "Charmander e Pidgey contam mesmo sem linha na tabela da Pokédex");
  assert.equal(rows.a!.seen, 3, "mais o Rattata visto");
  assert.equal(rows.a!.shinies, 1);
  assert.equal(rows.b!.caught, 3);
  assert.equal(rows.b!.female, true);
  assert.equal(rows.b!.badges, 2);
  assert.equal(rows.b!.hallOfFame, 1);
  assert.equal(rows.b!.firstHallOfFameMs, 7_200_000);
  assert.equal(rows.b!.pokemonJump, 1234);
  assert.equal(rows.b!.berryCrush, 700);
  assert.equal(rows.b!.steps, 4321);
  assert.equal(rows.a!.steps, 0, "sem campanha, nenhum passo");
  assert.equal(rows.c!.caught, 0);
  assert.equal(rows.c!.badges, 0, "sem campanha");
  assert.equal(rows.c!.money, 3000);
  assert.deepEqual([rows.a!.linkWins, rows.a!.linkLosses, rows.a!.linkDraws], [2, 0, 1], "o placar das batalhas link");
  assert.deepEqual([rows.b!.linkWins, rows.b!.linkLosses, rows.b!.linkDraws], [0, 1, 1]);
  assert.deepEqual([rows.c!.linkWins, rows.c!.linkLosses, rows.c!.linkDraws], [0, 0, 0]);
});

const skip = existsSync(path.join(paths.assets, "hall-of-fame", "bg.png")) ? false : "assets do Hall of Fame ausentes";

test("Ranking: o cartão mostra só quem é do servidor, abre na página de quem pediu e tem setas e select", { skip }, async () => {
  const { trainers } = await setup();
  const container = { trainers, emojis: { item: (_: string, fallback = "") => fallback, ui: (name: string) => (name === "badge_1" ? "<:badge_1:1346988489400651858>" : ""), pokemon: (_: number, fallback = "") => fallback } } as unknown as Container;
  const members = new Map([
    ["a", { displayName: "Apelido", user: { username: "ash" } }],
    ["b", { displayName: "Outro", user: { username: "misty" } }],
  ]);
  const guild = { id: "g", members: { cache: new Map(), fetch: async ({ user }: { user: string[] }) => new Map(user.filter((id) => members.has(id)).map((id) => [id, members.get(id)!])) } } as unknown as Guild;
  const card = await rankingCard(container, guild, "a", "pokedex");
  const json = JSON.stringify(card.components);
  assert.match(json, /📕 Ranking do servidor · Pokédex/);
  assert.match(json, /"emoji":\{"id":"1346988489400651858","name":"badge_1"\}/, "o emoji do bot no select (a Boulder Badge nas Insígnias)");
  assert.match(json, /2 treinadores neste ranking/, "o c não é do servidor (e nem pontua)");
  assert.match(json, /rk:a:pick/);
  assert.doesNotMatch(json, /"label":"(▲|▼|Insígnias ▶)"/, "a categoria só no select, sem setas");
  assert.equal(card.files?.length, 1);
  const ids = [...json.matchAll(/"custom_id":"([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  const empty = JSON.stringify((await rankingCard(container, guild, "a", "dodrio")).components);
  assert.match(empty, /0 treinadores neste ranking/);
});
