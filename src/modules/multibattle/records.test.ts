import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { recordLinkBattle } from "./records.js";

async function setup(...users: string[]) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  for (const user of users) await trainers.create(user, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const warnings: string[] = [];
  const container = { trainers, logger: { warn: (message: string) => warnings.push(message) } } as unknown as Container;
  const score = async (user: string) => {
    const row = await trainers.find(user);
    return [row!.linkWins, row!.linkLosses, row!.linkDraws];
  };
  return { db, trainers, container, warnings, score };
}

test("Placar link: vitória, derrota e empate somam 1 para cada jogador (multi: os dois do time)", async () => {
  const { container, score } = await setup("a", "b", "c", "d");
  assert.deepEqual(await score("a"), [0, 0, 0], "treinador novo começa zerado");
  await recordLinkBattle(container, { winners: ["a"], losers: ["b"], draw: false, format: "single" });
  await recordLinkBattle(container, { winners: ["a", "c"], losers: ["b", "d"], draw: false, format: "multi" });
  await recordLinkBattle(container, { winners: ["b"], losers: ["a"], draw: true, format: "double" });
  assert.deepEqual(await score("a"), [2, 0, 1]);
  assert.deepEqual(await score("b"), [0, 2, 1]);
  assert.deepEqual(await score("c"), [1, 0, 0]);
  assert.deepEqual(await score("d"), [0, 1, 0]);
});

test("Placar link: id repetido ou nos dois lados conta uma vez, e batalhas ao mesmo tempo não se perdem", async () => {
  const { container, score } = await setup("a", "b");
  await recordLinkBattle(container, { winners: ["a", "a"], losers: ["b", "a", ""], draw: false, format: "single" });
  assert.deepEqual(await score("a"), [1, 0, 0]);
  assert.deepEqual(await score("b"), [0, 1, 0]);
  await Promise.all(Array.from({ length: 20 }, () => recordLinkBattle(container, { winners: ["a"], losers: ["b"], draw: false, format: "single" })));
  assert.deepEqual(await score("a"), [21, 0, 0]);
  assert.deepEqual(await score("b"), [0, 21, 0]);
});

test("Placar link: para em 9999 como no jogo (UpdateLinkBattleGameStats)", async () => {
  const { container, trainers, db, score } = await setup("a", "b");
  const { trainers: table } = await import("../../db/schema.js");
  await db.update(table).set({ linkWins: 9999 });
  await recordLinkBattle(container, { winners: ["a"], losers: ["b"], draw: false, format: "single" });
  assert.deepEqual(await score("a"), [9999, 0, 0]);
  assert.equal((await trainers.rankingStats("a"))[0]!.linkWins, 9999);
});

test("Placar link: erro no banco vai para o log e não derruba o fim da batalha", async () => {
  const { container, warnings, score } = await setup("a", "b");
  const real = container.trainers.addLinkBattle.bind(container.trainers);
  container.trainers.addLinkBattle = async (ids, outcome) => {
    if (ids.includes("a")) throw new Error("banco fora do ar");
    return real(ids, outcome);
  };
  await recordLinkBattle(container, { winners: ["a"], losers: ["b"], draw: false, format: "single" });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /placar da batalha link/);
  assert.deepEqual(await score("b"), [0, 1, 0], "o outro jogador ainda ganha a derrota");
});
