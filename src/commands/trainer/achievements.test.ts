import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { ChatRepository } from "../../db/repositories/ChatRepository.js";
import { MissionRepository } from "../../db/repositories/MissionRepository.js";
import { ACHIEVEMENTS } from "../../modules/missions/rules.js";
import { achievementsCard, TITLE_OPTIONS } from "./achievements.js";

test("conquistas: com todas desbloqueadas, os títulos que não cabem num menu vão para o segundo", async () => {
  const db = await openDatabase("file::memory:");
  const missions = new MissionRepository(db);
  await missions.unlock("u1", ACHIEVEMENTS.map((entry) => entry.id), Date.UTC(2026, 11, 19));
  const last = ACHIEVEMENTS.at(-1)!;
  const container = {
    missions,
    chat: new ChatRepository(db),
    config: { discord: { prefix: "." } },
    trainers: {
      find: async () => ({ userId: "u1", title: last.id }),
      achievementCounts: async () => ({ caught: 0, shinies: 0, badges: 0, hallOfFame: 0, playMs: 0 }),
    },
    campaigns: { get: async () => undefined },
  } as unknown as Container;
  const card = (await achievementsCard(container, "u1")).components[0] as { toJSON(): { components: { type: number; components?: { custom_id: string; options: { value: string; default?: boolean }[] }[] }[] } };
  const menus = card.toJSON().components.flatMap((entry) => entry.components ?? []).filter((entry) => entry.options);
  assert.equal(menus.length, 2);
  assert.ok(menus.every((menu) => menu.options.length <= TITLE_OPTIONS));
  assert.equal(new Set(menus.map((menu) => menu.custom_id)).size, 2, "cada menu com o seu id");
  const values = menus.flatMap((menu) => menu.options.map((option) => option.value));
  assert.deepEqual(values, ["none", ...ACHIEVEMENTS.map((entry) => entry.id)], "todos os títulos, sem cortar nenhum");
  assert.deepEqual(menus.flatMap((menu) => menu.options.filter((option) => option.default).map((option) => option.value)), [last.id]);
});
