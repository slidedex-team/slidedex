import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { ChatRepository } from "../../db/repositories/ChatRepository.js";
import { MissionRepository } from "../../db/repositories/MissionRepository.js";
import { SeasonRepository } from "../../db/repositories/SeasonRepository.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { seasonKey } from "../../modules/season/rules.js";
import { guideCard } from "./guide.js";

test("agora: o cartão junta o passo da história, o dia e as dicas", async () => {
  const db = await openDatabase("file::memory:");
  const seasons = new SeasonRepository(db);
  const now = Date.UTC(2026, 11, 15, 23);
  await seasons.add("u1", seasonKey(now), 42);
  const container = {
    missions: new MissionRepository(db),
    chat: new ChatRepository(db),
    seasons,
    gameData: await GameData.load(),
    config: { discord: { prefix: "." } },
    emojis: { item: () => "", type: () => "", pokemon: () => "", ui: () => "" },
    trainers: {
      find: async () => ({ userId: "u1", clockOffset: 0, title: null }),
      rankingStats: async () => [{ userId: "u1", badges: 1, linkWins: 0, linkLosses: 0, linkDraws: 0 }],
    },
    campaigns: { get: async () => ({ state: { flags: ["FLAG_SYS_POKEMON_GET", "FLAG_SYS_POKEDEX_GET", "FLAG_BADGE01_GET"] } }) },
  } as unknown as Container;
  const body = JSON.stringify(await guideCard(container, null, "u1", now, "Você já tem cadastro."));
  assert.match(body, /Você já tem cadastro/);
  assert.match(body, /Vença a Misty/);
  assert.match(body, /42 pontos/);
  assert.match(body, /Missões: 0 de 3 do dia e 0 de 3 da semana/);
  assert.match(body, /Converse no chat/, "nunca conversou: a primeira dica");
  assert.match(body, /Desafiar/);
});
