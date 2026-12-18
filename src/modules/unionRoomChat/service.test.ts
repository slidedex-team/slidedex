import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { chatOpened, guildChats, resetUnionChats, startUnionChat } from "./service.js";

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
