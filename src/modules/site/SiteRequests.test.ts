import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRequests, SiteRequests, type SiteRequest } from "./SiteRequests.js";

const warnings: unknown[] = [];
const logger = { debug() {}, info() {}, warn: (...args: unknown[]) => warnings.push(args), error() {} } as never;

test("parseRequests confere o formato do que vem do site", () => {
  const ok = { id: "a1", userId: "123456789012345678", acao: "partir", lugar: "h:VIRIDIAN_CITY", item: "repel", at: 5 };
  const list = parseRequests({ pedidos: [ok, { ...ok, acao: "voar" }, { ...ok, userId: "abc" }, { ...ok, id: 3 }, "lixo", null] });
  assert.deepEqual(list, [ok]);
  const look = { id: "c3", userId: "123456789012345678", acao: "visual", item: "600000", at: 6 };
  assert.deepEqual(parseRequests({ pedidos: [look] }), [look], "o visual do personagem também é um pedido");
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

test("SiteRequests com o site fora do ar avisa no log uma vez só", async () => {
  warnings.length = 0;
  const requests = new SiteRequests({ url: "https://exemplo.test", token: "abc", logger, handle: async () => ({}), fetch: (async () => new Response("", { status: 502 })) as typeof fetch });
  assert.equal(await requests.poll(), 0);
  assert.equal(await requests.poll(), 0);
  assert.equal(warnings.length, 1);
});
