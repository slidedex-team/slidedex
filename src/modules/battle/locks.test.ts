import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Container } from "../../core/container.js";
import { withBattleLock } from "./BattleService.js";
import { withCampaignLock } from "../campaign/service.js";
import { recordProgress } from "../missions/service.js";

/**
 * Um erro dentro da fila de um jogador já chega a quem chamou (o "Algo deu errado" do botão). A limpeza da fila não pode
 * virar uma segunda "promessa rejeitada sem tratamento" (o bot manda essa por DM aos donos).
 */
test("filas por jogador: o erro do trabalho chega a quem chamou e não sobra promessa rejeitada sem tratamento", async () => {
  const loose: unknown[] = [];
  const listener = (error: unknown) => loose.push(error);
  process.on("unhandledRejection", listener);
  try {
    await assert.rejects(withBattleLock("u1", async () => Promise.reject(new Error("batalha"))), /batalha/);
    await assert.rejects(withCampaignLock("u1", async () => Promise.reject(new Error("campanha"))), /campanha/);
    const container = { missions: {}, trainers: { find: async () => Promise.reject(new Error("missões")) } } as unknown as Container;
    await assert.rejects(recordProgress(container, { kind: "caught", userId: "u1" } as never), /missões/);
    // a fila continua andando depois do erro
    assert.equal(await withBattleLock("u1", async () => 1), 1);
    assert.equal(await withCampaignLock("u1", async () => 2), 2);
    await sleep(20);
  } finally {
    process.off("unhandledRejection", listener);
  }
  assert.deepEqual(loose.map(String), []);
});
