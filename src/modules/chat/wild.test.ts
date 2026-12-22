import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { chatWildIn, resumeChatWilds } from "./wild.js";
import { until } from "../../testing/until.js";

test("selvagem do chat depois de reiniciar: o que foi embora com o bot desligado tira o Batalhar da mensagem", async () => {
  const rooms = new RoomRepository(await openDatabase("memory:"));
  const now = Date.now();
  const gone = { id: "a", guildId: "g", channelId: "c1", dex: 16, min: 2, expiresAt: now - 5 * 60_000, messageId: "m1" };
  const waiting = { id: "b", guildId: "g", channelId: "c2", dex: 19, min: 2, expiresAt: now + 10 * 60_000, messageId: "m2" };
  for (const wild of [gone, waiting]) await rooms.save("chat-wild", wild.channelId, wild, wild.expiresAt);
  const edits: string[] = [];
  const channel = { isTextBased: () => true, messages: { edit: async (id: string) => void edits.push(id) } };
  const client = { channels: { fetch: async () => channel } } as unknown as Client;
  const container = { rooms, gameData: { species: () => ({ displayName: "Pidgey" }) }, emojis: { pokemon: () => "" } } as unknown as Container;
  await resumeChatWilds(client, container);
  await until(async () => edits.includes("m1") && (await rooms.get("chat-wild", "c1", 0)) === undefined);
  assert.deepEqual(edits, ["m1"], "a mensagem do que foi embora diz isso");
  assert.equal(await rooms.get("chat-wild", "c1", 0), undefined, "e ele sai do banco");
  assert.equal(chatWildIn("c1"), false);
  assert.equal(chatWildIn("c2"), true, "o que ainda está esperando continua");
});
