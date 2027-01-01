import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { activeRoomOf } from "../../modules/minigames/MinigameService.js";
import { openMinigameRoom } from "./minigame.js";

test("minijogo: se o Discord recusa a tela na hora de abrir a sala, ninguém fica preso nela", async () => {
  const container = { config: { discord: { prefix: "." } }, trainers: { find: async (userId: string) => ({ userId }) }, campaigns: { get: async () => undefined } } as unknown as Container;
  const players = [{ userId: "m1", name: "M1" }, { userId: "m2", name: "M2" }];
  const refuse = async () => {
    throw new Error("Missing Access");
  };
  await assert.rejects(openMinigameRoom(container, { kind: "berry-crush", guildId: "g", channelId: "c", players }, refuse, {} as Client), /Missing Access/);
  assert.equal(activeRoomOf("m1"), undefined);
  assert.equal(activeRoomOf("m2"), undefined);
});
