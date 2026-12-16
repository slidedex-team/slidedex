import assert from "node:assert/strict";
import { test } from "node:test";
import { ChannelLog, chunkEntries, formatEntry } from "./channelLog.js";

test("canal de logs: formata a linha com o ícone do nível e a pilha do erro", () => {
  const line = formatEntry("error", "Erro no botão x", [new Error("quebrou")]);
  assert.match(line, /^🔴 Erro no botão x\nError: quebrou/);
  assert.ok(line.split("\n").length <= 7);
  assert.doesNotMatch(formatEntry("info", "a ``` b", []), /```/);
  assert.ok(formatEntry("warn", "x".repeat(5000), []).length <= 1501);
});

test("canal de logs: junta as linhas em blocos de até 1900 caracteres", () => {
  const messages = chunkEntries(Array.from({ length: 100 }, (_, index) => "linha " + index + " " + "y".repeat(80)));
  assert.ok(messages.length > 1);
  for (const message of messages) {
    assert.ok(message.length <= 1900);
    assert.match(message, /^```\n[\s\S]+\n```$/);
  }
  assert.equal(messages.join("").match(/linha \d+/g)?.length, 100);
});

test("canal de logs: espera o canal, manda em lote, guarda o excesso e não pinga ninguém", async () => {
  const sent: { content: string; allowedMentions: { parse: [] } }[] = [];
  const log = new ChannelLog({ intervalMs: 60_000, maxQueue: 50, perFlush: 1 });
  for (let index = 0; index < 60; index++) log.push("info", "linha " + index + " " + "z".repeat(60), []);
  await log.flush();
  assert.equal(sent.length, 0);
  log.attach({ send: async (options) => void sent.push(options) });
  await log.flush();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]!.allowedMentions, { parse: [] });
  assert.match(sent[0]!.content, /10 linha\(s\) de log descartada/);
  await log.flush(true);
  const all = sent.map((message) => message.content).join("");
  assert.equal(all.match(/linha \d+ z/g)?.length, 50);
  assert.match(all, /linha 59 /);
});
