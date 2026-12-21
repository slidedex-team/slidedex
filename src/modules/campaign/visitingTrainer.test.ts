import assert from "node:assert/strict";
import { test } from "node:test";
import type { Guild } from "discord.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { MEMBER_NAMES_MAX, memberName, memberNamesSize, visitingTrainer } from "./service.js";
import { newGame } from "./state.js";

test("Seven Island: o visitante do dia sai de quem tem save sem carregar todos os saves, e é o mesmo de antes", async () => {
  const db = await openDatabase("memory:");
  const trainers = new TrainerRepository(db);
  const repo = new CampaignRepository(db);
  const ids = ["105", "210", "333", "471", "520", "699"];
  for (const [index, userId] of ["me", ...ids].entries()) {
    await trainers.create(userId, { trainerId: index + 1, secretId: 1 }, { gender: userId === "333" ? "female" : "male", clockOffset: 0 });
    await repo.save(userId, { ...newGame(), profile: ["OLÁ", "AMIGO", "", ""] } as never);
  }
  const strong = new Set(["333", "520"]);
  const members = new Set(["me", "333", "520", "699"]);
  const party = async (userId: string) => Array.from({ length: strong.has(userId) ? 3 : 1 }, () => ({ data: { isEgg: false } }));
  const guild = { id: "g", members: { cache: new Map(), fetch: async ({ user }: { user: string }) => (members.has(user) ? { user: { username: "n" + user } } : undefined) } } as unknown as Guild;
  const noAll = Object.assign(Object.create(repo) as CampaignRepository, { all: async () => assert.fail("carregou todos os saves") });
  const container = { campaigns: noAll, pokemon: { party }, trainers } as unknown as Container;
  const now = Date.UTC(2026, 11, 21, 15);
  // o mesmo sorteio de antes: a lista em ordem de id, começando pelo do dia e indo até o primeiro com 3 Pokémon e no servidor
  const seed = [..."me"].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, Math.floor(now / 86_400_000));
  const start = seed % ids.length;
  const expected = Array.from({ length: ids.length }, (_, step) => ids[(start + step) % ids.length]!).find((id) => strong.has(id) && members.has(id));
  const visitor = await visitingTrainer(container, "me", guild, now);
  assert.equal(visitor?.userId, expected);
  assert.equal(visitor?.name, "n" + expected);
  assert.equal(visitor?.female, expected === "333");
});

test("nome no servidor: o cache de quem é membro tem limite (o bot ligado por semanas não junta todo mundo de todos os servidores)", async () => {
  const guild = { id: "g-cache", members: { cache: new Map(), fetch: async ({ user }: { user: string }) => ({ user: { username: "n" + user } }) } } as unknown as Guild;
  for (let index = 0; index < MEMBER_NAMES_MAX + 50; index++) await memberName(guild, "u" + index);
  assert.ok(memberNamesSize() <= MEMBER_NAMES_MAX);
  assert.equal(await memberName(guild, "u" + (MEMBER_NAMES_MAX + 49)), "nu" + (MEMBER_NAMES_MAX + 49), "o recente continua certo");
});
