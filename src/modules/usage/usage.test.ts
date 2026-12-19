import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { UsageRepository } from "../../db/repositories/UsageRepository.js";
import { usageReport } from "./report.js";
import { commandKey, componentKey, usageLabel, UsageTracker } from "./tracker.js";

const NOW = Date.UTC(2026, 11, 19, 18);
const DAY = 86_400_000;

test("uso: as chaves dos comandos e dos botões (a ação, nunca o ID de quem clicou)", () => {
  assert.equal(commandKey("jogar"), "comando:jogar");
  assert.equal(componentKey("jg", ["123456789012345678", "sight"]), "botao:jg.sight");
  assert.equal(componentKey("jg", ["123456789012345678", "go", "MAP_ROUTE1"]), "botao:jg.go");
  assert.equal(componentKey("dex", ["123456789012345678", "42"]), "botao:dex");
  assert.equal(usageLabel("comando:jogar", "."), "`.jogar`");
  assert.equal(usageLabel("botao:jg.sight", "."), "Jogo: Enfrentar aparição");
  assert.equal(usageLabel("botao:jg.xyz", "."), "Jogo: xyz");
  assert.equal(usageLabel("botao:zz.a", "."), "`zz.a`");
  assert.equal(usageLabel("site:partir", "."), "Site: viajar");
});

test("uso: conta em memória, grava junto e o .adm uso mostra o período", async () => {
  const db = await openDatabase("file::memory:");
  const repository = new UsageRepository(db);
  const tracker = new UsageTracker(repository);
  tracker.record(commandKey("jogar"), "u1", NOW - 2 * DAY);
  tracker.record(commandKey("jogar"), "u1", NOW);
  tracker.record(commandKey("jogar"), "u2", NOW);
  tracker.record(commandKey("perfil"), "u2", NOW);
  tracker.record("botao:jg.sight", "u3", NOW);
  tracker.record("site:partir", "u1", NOW);
  tracker.record("chat:mensagem", undefined, NOW);
  await tracker.flush();
  tracker.record(commandKey("jogar"), "u1", NOW);
  await tracker.flush();
  assert.deepEqual(await repository.totals("2026-12-19", "2026-12-19"), [
    { key: "comando:jogar", count: 3 },
    { key: "botao:jg.sight", count: 1 },
    { key: "chat:mensagem", count: 1 },
    { key: "comando:perfil", count: 1 },
    { key: "site:partir", count: 1 },
  ]);
  assert.equal(await repository.activeUsers("2026-12-17", "2026-12-19"), 3);
  assert.deepEqual(await repository.activeByDay("2026-12-17", "2026-12-19"), [
    { day: "2026-12-17", users: 1 },
    { day: "2026-12-19", users: 3 },
  ]);
  const container = { usage: tracker, config: { discord: { prefix: "." } } } as unknown as Container;
  const body = JSON.stringify(await usageReport(container, 7, NOW));
  assert.match(body, /Uso do bot nos últimos 7 dias/);
  assert.match(body, /\*\*3\*\* hoje, \*\*1\*\* por dia em média e \*\*3\*\* diferentes/);
  assert.match(body, /Comandos \(5\)/);
  assert.match(body, /1\. `\.jogar` · \*\*4\*\*/);
  assert.match(body, /Jogo: Enfrentar aparição · \*\*1\*\*/);
  assert.match(body, /Site: viajar/);
  assert.match(body, /Ninguém usou nos últimos 7 dias/);
  assert.doesNotMatch(body.slice(body.indexOf("Ninguém usou")), /`\.jogar`/);
});

test("uso: se o banco falha, a contagem volta para a próxima gravação", async () => {
  let fail = true;
  const saved: unknown[] = [];
  const tracker = new UsageTracker({ add: async (counts: unknown[]) => {
    if (fail) throw new Error("fora do ar");
    saved.push(...counts);
  } } as unknown as UsageRepository);
  tracker.record("comando:jogar", "u1", NOW);
  await assert.rejects(tracker.flush());
  fail = false;
  tracker.record("comando:jogar", "u1", NOW);
  await tracker.flush();
  assert.deepEqual(saved, [{ day: "2026-12-19", key: "comando:jogar", count: 2 }]);
});
