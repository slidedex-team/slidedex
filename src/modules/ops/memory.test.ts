import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryCheck, memoryReport } from "./memory.js";

test("aviso de memória: só passa de 80% do limite e no máximo uma vez por hora", async () => {
  let rss = 500;
  let clock = 0;
  const warnings: string[] = [];
  const check = createMemoryCheck({ limitMb: 1024, read: () => ({ rssMb: rss, heapMb: 100, externalMb: 50 }), now: () => clock, warn: (text) => void warnings.push(text) });
  assert.equal(await check(), false);
  rss = 900;
  assert.equal(await check(), true);
  assert.match(warnings[0]!, /900 MB de 1024 MB \(88%\)/);
  clock += 30 * 60_000;
  assert.equal(await check(), false, "dentro do cooldown");
  clock += 31 * 60_000;
  assert.equal(await check(), true);
  assert.equal(warnings.length, 2);
});

test("relatório de memória mostra RSS, heap e buffers", () => {
  assert.equal(memoryReport({ rssMb: 287, heapMb: 120, externalMb: 60 }, 1024), "**Memória:** 287 MB de 1024 MB (28%) · heap 120 MB · buffers e imagens 60 MB");
});
