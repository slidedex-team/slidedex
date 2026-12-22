import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { createChat } from "./chat.js";
import { chatOpened, guildChats, resetUnionChats, resumeUnionChats, startUnionChat } from "./service.js";
import { until } from "../../testing/until.js";

const client = { channels: { cache: new Map(), fetch: async () => null } } as unknown as Client;
const container = { logger: { warn() {} } } as unknown as Container;
const user = (userId: string) => ({ userId, name: userId });

test("bate-papo no menu da Union Room: abre, quem foi chamado entra no mesmo e ninguém fica em dois", async () => {
  resetUnionChats();
  const opened = await startUnionChat(client, container, { guildId: "g", channelId: "c", user: user("ash"), other: user("misty") });
  assert.ok("created" in opened);
  assert.equal(opened.mention, "misty");
  assert.equal(opened.created.leaderId, "ash");
  chatOpened(client, container, opened.created, "m1");
  assert.equal((await guildChats(container, "g")).length, 1);
  assert.equal((await guildChats(container, "outro")).length, 0);
  // a Misty escolhe o Ash no menu: entra no bate-papo dele
  const joined = await startUnionChat(client, container, { guildId: "g", channelId: "c", user: user("misty"), other: user("ash") });
  assert.ok("joined" in joined && joined.joined.members.map((member) => member.userId).join() === "ash,misty");
  const again = await startUnionChat(client, container, { guildId: "g", channelId: "c", user: user("ash") });
  assert.ok("error" in again && again.error.includes("/g/c/m1"));
  // sem ninguém escolhido: entra no que tem vaga
  const brock = await startUnionChat(client, container, { guildId: "g", channelId: "c", user: user("brock") });
  assert.ok("joined" in brock);
  resetUnionChats();
});

test("bate-papo depois de reiniciar: a sala que venceu com o bot desligado fecha e a mensagem perde os botões", async () => {
  resetUnionChats();
  const rooms = new RoomRepository(await openDatabase("memory:"));
  const now = Date.now();
  const idle = { ...createChat({ id: "velho", guildId: "g", channelId: "c", leader: user("ash"), now: now - 20 * 60_000 }), messageId: "m1" };
  const open = { ...createChat({ id: "novo", guildId: "g", channelId: "c", leader: user("misty"), now: now - 60_000 }), messageId: "m2" };
  await rooms.save("union-chat", idle.id, idle, idle.updatedAt + 10 * 60_000);
  await rooms.save("union-chat", open.id, open, open.updatedAt + 10 * 60_000);
  const edits: string[] = [];
  const channel = { isTextBased: () => true, messages: { edit: async (id: string) => void edits.push(id) } };
  const restarted = { channels: { cache: new Map([["c", channel]]), fetch: async () => channel } } as unknown as Client;
  assert.equal(await resumeUnionChats(restarted, { ...container, rooms } as unknown as Container, now), 2);
  await until(async () => edits.includes("m1") && (await rooms.get("union-chat", "velho", 0)) === undefined);
  assert.deepEqual(edits, ["m1"], "só a que venceu fecha");
  assert.equal(await rooms.get("union-chat", "velho", 0), undefined, "e sai do banco");
  assert.deepEqual((await guildChats({ ...container, rooms } as unknown as Container, "g")).map((chat) => chat.id), ["novo"]);
  resetUnionChats();
});
