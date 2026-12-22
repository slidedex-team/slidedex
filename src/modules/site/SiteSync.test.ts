import assert from "node:assert/strict";
import { test } from "node:test";
import { newGame } from "../campaign/state.js";
import type { CampaignRow } from "../../db/schema.js";
import { siteActivity, SiteSync } from "./SiteSync.js";
import { until } from "../../testing/until.js";

const quiet = { debug() {}, info() {}, warn() {}, error() {} } as never;

test("SiteSync junta os salvamentos e manda só o que o site precisa, com o token", async () => {
  const row: CampaignRow = { userId: "123456789012345678", state: { ...newGame(), map: "MAP_ROUTE1" }, channelId: null, messageId: null, updatedAt: new Date(1000) };
  const sent: { url: string; auth: string; body: { players: Record<string, unknown>[] } }[] = [];
  const sync = new SiteSync({
    url: "https://exemplo.test/",
    token: "abc",
    logger: quiet,
    delayMs: 5,
    source: { campaign: async () => row, campaigns: async () => [row, row], female: async () => true, profile: async () => ({ name: "Ash", guilds: ["111111111111111111"] }) },
    fetch: (async (url: string, init: RequestInit) => {
      sent.push({ url, auth: (init.headers as Record<string, string>).authorization!, body: JSON.parse(String(init.body)) });
      return new Response("{}", { status: 200 });
    }) as typeof fetch,
  });
  sync.notify(row.userId);
  sync.notify(row.userId);
  await until(() => sent.length >= 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.url, "https://exemplo.test/api/sincronizar");
  assert.equal(sent[0]!.auth, "Bearer abc");
  const player = sent[0]!.body.players[0]!;
  assert.deepEqual(Object.keys(player.state as object).sort(), ["flags", "map", "objectPerm", "player", "vars"]);
  assert.equal(player.female, true);
  assert.equal(player.name, "Ash");
  assert.deepEqual(player.guilds, ["111111111111111111"]);
  assert.equal(player.updatedAt, 1000);
  assert.equal(await sync.pushAll(), 2);
});

test("SiteSync manda logo depois do save (sem esperar segundos) e tenta de novo quando o site está reiniciando", async () => {
  const row: CampaignRow = { userId: "123456789012345678", state: { ...newGame(), map: "MAP_ROUTE1" }, channelId: null, messageId: null, updatedAt: new Date(1000) };
  const warnings: unknown[] = [];
  const statuses = [503, 503, 200];
  const sent: { at: number; status: number; body: { players: { state: Record<string, unknown>; activity?: string }[] } }[] = [];
  const sync = new SiteSync({
    url: "https://exemplo.test",
    token: "abc",
    logger: { debug() {}, info() {}, warn: (...args: unknown[]) => warnings.push(args), error() {} } as never,
    retryMs: 10,
    source: { campaign: async () => row, campaigns: async () => [], female: async () => false },
    fetch: (async (_url: string, init: RequestInit) => {
      const status = statuses.shift() ?? 200;
      sent.push({ at: Date.now(), status, body: JSON.parse(String(init.body)) });
      return new Response("{}", { status });
    }) as typeof fetch,
  });
  const saved = Date.now();
  sync.notify(row.userId);
  // a batalha começou no meio da espera: vai o estado mais novo
  row.state = { ...row.state, battle: { kind: "wild", early: false } };
  await until(() => sent.length >= 3 && warnings.length >= 1);
  assert.ok(sent[0] && sent[0].at - saved < 300, "o primeiro envio sai em menos de 300 ms");
  assert.deepEqual(sent.map((entry) => entry.status), [503, 503, 200], "tentou de novo até o site voltar");
  assert.equal(sent[2]!.body.players[0]!.activity, "selvagem", "em batalha (e contra quem) vai para o site");
  assert.equal(warnings.length, 1, "o site fora do ar avisa uma vez só");
  // a batalha acabou (o resultado está gravado): não está mais em batalha
  row.state = { ...row.state, battleResult: { victory: true, blackout: false } };
  sync.notify(row.userId);
  await sync.flush();
  assert.equal(sent.at(-1)!.body.players[0]!.activity, undefined);
});

test("siteActivity: o balão de cada coisa que o jogador pode estar fazendo", () => {
  const base = newGame();
  assert.equal(siteActivity(base), undefined, "andando pelo mapa");
  assert.equal(siteActivity({ ...base, battle: { kind: "trainer", early: false } }), "treinador");
  assert.equal(siteActivity({ ...base, script: { stack: [], pause: { kind: "link", mode: "battle", format: "single" } } }), "jogador");
  assert.equal(siteActivity({ ...base, script: { stack: [], pause: { kind: "link", mode: "trade" } } }), "troca");
  assert.equal(siteActivity({ ...base, script: { stack: [], pause: { kind: "mart", items: [] } } }), "loja");
  assert.equal(siteActivity({ ...base, script: { stack: [], pause: { kind: "yesno", multichoice: false } } }), "lendo");
});

test("SiteSync junta os acontecimentos num envio só para o \"Acontecendo\" do site, com o token", async () => {
  const sent: { url: string; auth: string; body: { eventos: { tipo: string }[] } }[] = [];
  const sync = new SiteSync({
    url: "https://exemplo.test/",
    token: "abc",
    logger: { debug() {}, info() {}, warn() {}, error() {} } as never,
    delayMs: 5,
    source: { campaign: async () => undefined, campaigns: async () => [], female: async () => false },
    fetch: (async (url: string, init: RequestInit) => {
      sent.push({ url, auth: String((init.headers as Record<string, string>).authorization), body: JSON.parse(String(init.body)) });
      return new Response("{}", { status: 200 });
    }) as typeof fetch,
  });
  sync.event({ at: 1, tipo: "insignia", userId: "1", insignia: 1 });
  sync.event({ at: 2, tipo: "treinador", userId: "1", treinador: "Brock" });
  await until(() => sent.length >= 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.url, "https://exemplo.test/api/bot/eventos");
  assert.equal(sent[0]!.auth, "Bearer abc");
  assert.deepEqual(sent[0]!.body.eventos.map((event) => event.tipo), ["insignia", "treinador"]);
});
