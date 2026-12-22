import assert from "node:assert/strict";
import { test } from "node:test";
import { bumpScreen, flushSwaps, onScreen, pendingSwaps, scheduleSwap } from "./stillSwaps.js";
import { until } from "../../testing/until.js";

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
  await until(() => done.includes("c") && pendingSwaps() === 0);
  assert.deepEqual(done.sort(), ["a", "b", "c"]);
  assert.equal(pendingSwaps(), 0);
});

test("troca agendada numa tela antiga não acontece depois que a mensagem avançou", async () => {
  const runs: string[] = [];
  bumpScreen("m1");
  onScreen("m1", () => scheduleSwap(async () => runs.push("velha"), 60_000));
  bumpScreen("m1");
  onScreen("m1", () => scheduleSwap(async () => runs.push("nova"), 60_000));
  await flushSwaps();
  assert.deepEqual(runs, ["nova"]);
});

test("clique que não mexe na mensagem (aviso só para quem clicou) não cancela a troca", async () => {
  const runs: string[] = [];
  bumpScreen("m2");
  onScreen("m2", () => scheduleSwap(async () => runs.push("gif"), 60_000));
  const undo = bumpScreen("m2");
  undo();
  onScreen("m3", () => scheduleSwap(async () => runs.push("outra mensagem"), 60_000));
  bumpScreen("m2");
  await flushSwaps();
  assert.deepEqual(runs, ["outra mensagem"]);
});
