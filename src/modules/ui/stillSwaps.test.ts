import assert from "node:assert/strict";
import { test } from "node:test";
import { flushSwaps, pendingSwaps, scheduleSwap } from "./stillSwaps.js";

test("trocas pela imagem parada: o desligamento faz as pendentes na hora e cada uma roda uma vez só", async () => {
  const done: string[] = [];
  scheduleSwap(async () => void done.push("a"), 60_000);
  scheduleSwap(async () => void done.push("b"), 60_000);
  assert.equal(pendingSwaps(), 2);
  assert.equal(await flushSwaps(), 2);
  assert.deepEqual(done.sort(), ["a", "b"]);
  assert.equal(pendingSwaps(), 0);
  assert.equal(await flushSwaps(), 0);
  scheduleSwap(async () => void done.push("c"), 5);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(done.sort(), ["a", "b", "c"]);
  assert.equal(pendingSwaps(), 0);
});
