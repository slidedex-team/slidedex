import assert from "node:assert/strict";
import { test } from "node:test";
import { ChannelFeed, chunkLines } from "./channelLog.js";

test("feed do canal: junta as linhas em mensagens de até 2000 caracteres", () => {
  const messages = chunkLines(Array.from({ length: 100 }, (_, index) => "linha " + index + " " + "y".repeat(80)));
  assert.ok(messages.length > 1);
  for (const message of messages) assert.ok(message.length <= 2000);
  assert.equal(messages.join("").match(/linha \d+/g)?.length, 100);
  assert.ok(chunkLines(["x".repeat(5000)])[0]!.length <= 1001);
});

test("feed do canal: espera o canal, manda em lote, guarda o excesso e não pinga ninguém", async () => {
  const sent: { content: string; allowedMentions: { parse: [] } }[] = [];
  const feed = new ChannelFeed({ intervalMs: 60_000, maxQueue: 50, perFlush: 1 });
  for (let index = 0; index < 60; index++) feed.push("linha " + index + " " + "z".repeat(60));
  await feed.flush();
  assert.equal(sent.length, 0);
  feed.attach({ send: async (options) => void sent.push(options) });
  await feed.flush();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]!.allowedMentions, { parse: [] });
  assert.match(sent[0]!.content, /10 acontecimento\(s\) ficaram de fora/);
  await feed.flush(true);
  const all = sent.map((message) => message.content).join("\n");
  assert.equal(all.match(/linha \d+ z/g)?.length, 50);
  assert.match(all, /linha 59 /);
});
