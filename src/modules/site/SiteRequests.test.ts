import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRequests, SiteRequests, type SiteRequest } from "./SiteRequests.js";
import { until } from "../../testing/until.js";

const warnings: unknown[] = [];
const logger = { debug() {}, info() {}, warn: (...args: unknown[]) => warnings.push(args), error() {} } as never;

test("parseRequests confere o formato do que vem do site", () => {
  const ok = { id: "a1", userId: "123456789012345678", acao: "partir", lugar: "h:VIRIDIAN_CITY", item: "repel", at: 5 };
  const list = parseRequests({ pedidos: [ok, { ...ok, acao: "voar" }, { ...ok, userId: "abc" }, { ...ok, id: 3 }, "lixo", null] });
  assert.deepEqual(list, [ok]);
  const look = { id: "c3", userId: "123456789012345678", acao: "visual", item: "600000", at: 6 };
  assert.deepEqual(parseRequests({ pedidos: [look] }), [look], "o visual do personagem também é um pedido");
  const challenge = { ...ok, id: "d4", via: "desafiar" };
  assert.deepEqual(parseRequests({ pedidos: [challenge, { ...ok, id: "e5", via: "voar" }] }), [challenge, { ...ok, id: "e5" }], "o trajeto que enfrenta todos os treinadores vale; um desconhecido vira o mais rápido");
  assert.deepEqual(parseRequests({}), []);
  assert.deepEqual(parseRequests(null), []);
});

test("SiteRequests busca com o token, faz cada pedido e devolve as respostas", async () => {
  const calls: { url: string; method: string; auth: string; body?: unknown }[] = [];
  const queue: SiteRequest[][] = [[{ id: "a1", userId: "123456789012345678", acao: "cancelar", at: 1 }, { id: "b2", userId: "223456789012345678", acao: "partir", lugar: "x", at: 2 }]];
  const handled: string[] = [];
  const requests = new SiteRequests({
    url: "https://exemplo.test/",
    token: "abc",
    logger,
    async handle(request) {
      handled.push(request.id);
      if (request.acao === "partir") throw new Error("falhou");
      return { aviso: "Cancelada." };
    },
    fetch: (async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? "GET", auth: (init.headers as Record<string, string>).authorization!, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) });
      if (url.endsWith("/pedidos")) return new Response(JSON.stringify({ pedidos: queue.shift() ?? [] }), { status: 200 });
      return new Response("{}", { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(await requests.poll(), 2);
  assert.deepEqual(handled, ["a1", "b2"]);
  assert.deepEqual(
    calls.map((call) => [call.method, call.url, call.auth]),
    [
      ["GET", "https://exemplo.test/api/bot/pedidos", "Bearer abc"],
      ["POST", "https://exemplo.test/api/bot/resultados", "Bearer abc"],
    ],
  );
  assert.deepEqual(calls[1]!.body, {
    resultados: [
      { id: "a1", userId: "123456789012345678", aviso: "Cancelada." },
      { id: "b2", userId: "223456789012345678", erro: "O bot não conseguiu fazer isso agora. Tente de novo." },
    ],
  });
  // sem pedidos, nada é enviado de volta
  assert.equal(await requests.poll(), 0);
  assert.equal(calls.length, 3);
});

test("SiteRequests deixa a busca pendurada no site (long-poll) e faz o pedido assim que ele chega", async () => {
  const urls: string[] = [];
  let release: (body: unknown) => void = () => {};
  const handled: number[] = [];
  const requests = new SiteRequests({
    url: "https://exemplo.test",
    token: "abc",
    logger,
    waitMs: 25_000,
    async handle() {
      handled.push(Date.now());
      return { aviso: "ok" };
    },
    fetch: (async (url: string, init: RequestInit = {}) => {
      urls.push(url);
      if (url.includes("/resultados")) return new Response("{}", { status: 200 });
      // o site segura a resposta até entrar um pedido (ou o bot parar)
      return new Promise<Response>((resolve, reject) => {
        release = (body) => resolve(new Response(JSON.stringify(body), { status: 200 }));
        init.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      });
    }) as typeof fetch,
  });
  requests.start();
  await until(() => urls.length >= 1);
  assert.equal(urls[0], "https://exemplo.test/api/bot/pedidos?espera=25000");
  const clicked = Date.now();
  release({ pedidos: [{ id: "a1", userId: "123456789012345678", acao: "cancelar", at: 1 }] });
  await until(() => handled.length >= 1 && urls.length >= 3);
  assert.equal(handled.length, 1);
  assert.ok(handled[0]! - clicked < 50, "o pedido é feito na hora, sem esperar a próxima rodada");
  assert.deepEqual(urls.slice(1), ["https://exemplo.test/api/bot/resultados", "https://exemplo.test/api/bot/pedidos?espera=25000"], "e já pendura a próxima busca");
  requests.stop();
});

test("SiteRequests com o site fora do ar avisa no log uma vez só", async () => {
  warnings.length = 0;
  const requests = new SiteRequests({ url: "https://exemplo.test", token: "abc", logger, handle: async () => ({}), fetch: (async () => new Response("", { status: 502 })) as typeof fetch });
  assert.equal(await requests.poll(), 0);
  assert.equal(await requests.poll(), 0);
  assert.equal(warnings.length, 1);
});
