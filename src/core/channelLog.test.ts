import assert from "node:assert/strict";
import { test } from "node:test";
import { ChannelFeed, chunkLines } from "./channelLog.js";

const textOf = (message: { components: { toJSON(): unknown }[] }) => JSON.stringify(message.components.map((component) => component.toJSON()));

test("feed do canal: junta as linhas em mensagens que cabem no Discord (4000 letras e 40 componentes)", () => {
  const link = { label: "Ver no mapa", url: "https://slidedex.test/mapa" };
  const messages = chunkLines(Array.from({ length: 100 }, (_, index) => ({ text: "linha " + index + " " + "y".repeat(80), ...(index % 2 ? { link } : {}) })));
  assert.ok(messages.length > 1);
  for (const message of messages) {
    assert.ok(message.reduce((sum, line) => sum + line.text.length, 0) <= 4000);
    assert.ok(message.reduce((sum, line) => sum + (line.link ? 3 : 1), 0) <= 40);
  }
  assert.deepEqual(messages.flat().map((line) => /linha (\d+)/.exec(line.text)![1]), Array.from({ length: 100 }, (_, index) => String(index)));
  assert.ok(chunkLines([{ text: "x".repeat(5000) }])[0]![0]!.text.length <= 1001);
});

test("feed do canal: espera o canal, manda em lote, guarda o excesso e não pinga ninguém", async () => {
  const sent: { components: { toJSON(): unknown }[]; allowedMentions: { parse: [] } }[] = [];
  const feed = new ChannelFeed({ intervalMs: 60_000, maxQueue: 50, perFlush: 1 });
  for (let index = 0; index < 60; index++) feed.push("linha " + index + " " + "z".repeat(60), index === 59 ? { label: "Ver no mapa", url: "https://slidedex.test/mapa?local=MAP_ROUTE1&x=3&y=4" } : undefined);
  await feed.flush();
  assert.equal(sent.length, 0);
  feed.attach({ send: async (options) => void sent.push(options) });
  await feed.flush();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]!.allowedMentions, { parse: [] });
  assert.match(textOf(sent[0]!), /10 acontecimento\(s\) ficaram de fora/);
  await feed.flush(true);
  const all = sent.map(textOf).join("\n");
  assert.equal(all.match(/linha \d+ z/g)?.length, 50);
  assert.match(all, /linha 59 .*Ver no mapa.*MAP_ROUTE1&x=3&y=4/, "o botão vai do lado da linha dele");
  assert.equal(all.match(/Ver no mapa/g)?.length, 1);
});
