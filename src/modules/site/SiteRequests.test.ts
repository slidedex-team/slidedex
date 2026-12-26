import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { MAX_REQUESTS, parseRequests, SiteRequests, type SiteRequest } from "./SiteRequests.js";
import { until } from "../../testing/until.js";
import { TravelRequests } from "../../site/travel.js";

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

test("SiteRequests: cada falha do site vira uma linha clara no log, sem a pilha do erro", async () => {
  const failures: [string, () => Promise<Response>, RegExp][] = [
    ["reiniciando", async () => new Response("", { status: 503 }), /ele respondeu 503/],
    ["uma página no lugar do JSON", async () => new Response("<html>\n</html>", { status: 200 }), /a resposta não veio em JSON/],
    ["fora do ar", () => fetch("http://127.0.0.1:" + closedPort), /a conexão caiu: ECONNREFUSED/],
    ["sem resposta", () => Promise.reject(new DOMException("The operation was aborted due to timeout", "TimeoutError")), /ele não respondeu a tempo/],
  ];
  const server = createServer().listen(0, "127.0.0.1");
  await until(() => server.listening);
  const closedPort = (server.address() as AddressInfo).port;
  await new Promise((resolve) => server.close(resolve));
  for (const [name, fail, expected] of failures) {
    warnings.length = 0;
    let down = true;
    const requests = new SiteRequests({ url: "https://exemplo.test", token: "abc", logger, handle: async () => ({}), fetch: (() => (down ? fail() : Promise.resolve(new Response('{"pedidos":[]}')))) as typeof fetch });
    assert.equal(await requests.poll(), 0, name);
    const [line, ...rest] = warnings[0] as string[];
    assert.match(line!, expected, name);
    assert.ok(!line!.includes("\n") && !rest.length, name + ": só uma linha");
    down = false;
    assert.equal(await requests.poll(), 0, name + ": volta a buscar");
    assert.equal(warnings.length, 1);
  }
});

const ASH = "123456789012345678";

/** Um site de verdade (o http e a fila de pedidos) e um bot que busca nele; cada teste escolhe o que dá errado, uma vez. */
async function siteAndBot(handle?: (request: SiteRequest) => Promise<{ aviso?: string }>) {
  type Trouble = (response: ServerResponse, reply: string, body: string) => void;
  const site = { queue: new TravelRequests(), paths: [] as string[], onSearch: undefined as Trouble | undefined, onAnswer: undefined as Trouble | undefined };
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url!, "http://site");
      const search = url.pathname === "/api/bot/pedidos";
      site.paths.push(search ? "busca" + (url.searchParams.has("repetir") ? " de novo" : "") : "resposta");
      let body = "";
      for await (const chunk of request) body += String(chunk);
      const reply = search ? JSON.stringify({ pedidos: await site.queue.next(Number(url.searchParams.get("espera")), undefined, url.searchParams.get("repetir") === "1") }) : "{}";
      const trouble = search ? site.onSearch : site.onAnswer;
      if (trouble) {
        site.onSearch = search ? undefined : site.onSearch;
        site.onAnswer = search ? site.onAnswer : undefined;
        return trouble(response, reply, body);
      }
      if (!search) site.queue.answer(JSON.parse(body));
      response.end(reply);
    })();
  });
  const listen = (port: number) => new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  await listen(0);
  const { port } = server.address() as AddressInfo;
  const handled: string[] = [];
  const bot = new SiteRequests({
    url: "http://127.0.0.1:" + port,
    token: "abc",
    logger,
    async handle(request) {
      handled.push(request.acao);
      return (await handle?.(request)) ?? { aviso: "Feito." };
    },
  });
  await bot.poll();
  site.paths.length = 0;
  const close = () => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  };
  /** O deploy: o site cai e sobe outro no mesmo endereço, sem nada do que estava na memória. */
  const restart = async () => {
    site.queue = new TravelRequests();
    await listen(port);
  };
  return { site, bot, handled, close, restart };
}

test("SiteRequests: a entrega que se perdeu no caminho vem de novo, e o pedido é feito uma vez", async () => {
  const { site, bot, handled, close } = await siteAndBot();
  try {
    // o site tirou o pedido da fila e a conexão caiu no meio da resposta
    site.queue.add(ASH, { acao: "cancelar" });
    site.onSearch = (response, reply) => {
      response.writeHead(200, { "content-length": reply.length });
      response.write(reply.slice(0, 20), () => response.destroy());
    };
    assert.equal(await bot.poll(), 0);
    assert.deepEqual(handled, []);
    assert.equal(await bot.poll(), 1);
    assert.deepEqual(handled, ["cancelar"]);
    assert.equal(site.queue.resultOf(ASH)?.aviso, "Feito.");
    // o proxy trocou a resposta por um 502: o pedido do PC também volta
    const pc = site.queue.pcOf(ASH, { waitMs: 5000 });
    site.onSearch = (response) => response.writeHead(502).end();
    assert.equal(await bot.poll(), 0);
    assert.equal(await bot.poll(), 1);
    assert.ok(await pc);
    assert.deepEqual(handled, ["cancelar", "pc"]);
    // sem falha, nada se repete
    assert.equal(await bot.poll(), 0);
    assert.deepEqual(site.paths, ["busca", "busca de novo", "resposta", "busca", "busca de novo", "resposta", "busca"]);
  } finally {
    await close();
  }
});

test("SiteRequests: a resposta que o site não recebeu vai de novo, sem refazer o pedido", async () => {
  const { site, bot, handled, close } = await siteAndBot();
  try {
    site.queue.add(ASH, { acao: "cancelar" });
    site.onAnswer = (response) => response.writeHead(502).end();
    await bot.poll();
    assert.equal(site.queue.resultOf(ASH), undefined);
    await bot.poll();
    assert.equal(site.queue.resultOf(ASH)?.aviso, "Feito.");
    // o site recebeu, mas o bot não soube: ela vai outra vez e nada é refeito
    site.queue.add(ASH, { acao: "continuar" });
    site.onAnswer = (response, _reply, body) => {
      site.queue.answer(JSON.parse(body));
      response.destroy();
    };
    await bot.poll();
    await bot.poll();
    assert.equal(site.queue.resultOf(ASH)?.aviso, "Feito.");
    assert.deepEqual(handled, ["cancelar", "continuar"]);
    // o que o site leu e recusou não segura os próximos pedidos
    site.queue.add(ASH, { acao: "limparfila" });
    site.onAnswer = (response) => response.writeHead(413).end();
    await bot.poll();
    site.paths.length = 0;
    await bot.poll();
    assert.deepEqual(site.paths, ["busca"]);
  } finally {
    await close();
  }
});

test("SiteRequests: o site reinicia no meio de um pedido (deploy) e a resposta chega no site novo", async () => {
  let restarting: Promise<void> | undefined;
  const { site, bot, handled, close, restart } = await siteAndBot(async () => {
    restarting = close();
    await restarting;
    return { aviso: "Viagem cancelada." };
  });
  try {
    site.queue.add(ASH, { acao: "cancelar" });
    await bot.poll();
    assert.equal(await bot.poll(), 0, "ainda fora do ar");
    await restart();
    await bot.poll();
    assert.equal(site.queue.resultOf(ASH)?.aviso, "Viagem cancelada.");
    assert.deepEqual(handled, ["cancelar"]);
  } finally {
    await close();
  }
});

test("SiteRequests: ao desligar, o pedido que já começou termina e responde, e o bot não busca outro", async () => {
  let finish: () => void = () => {};
  const { site, bot, handled, close } = await siteAndBot(() => new Promise((resolve) => (finish = () => resolve({ aviso: "Feito." }))));
  try {
    bot.start();
    await until(() => site.queue.online(Date.now() + 60_000));
    site.queue.add(ASH, { acao: "cancelar" });
    await until(() => handled.length === 1);
    const stopped = bot.stop();
    site.queue.add(ASH, { acao: "continuar" });
    setTimeout(finish, 20);
    await stopped;
    assert.equal(site.paths.at(-1), "resposta");
    assert.equal(site.queue.pendingOf(ASH)?.acao, "continuar", "o pedido novo fica para o bot que está subindo");
    assert.deepEqual(handled, ["cancelar"]);
  } finally {
    await close();
  }
});

test("TravelRequests: a busca que caiu não leva o próximo pedido, e a fila cheia vai em partes", async () => {
  const queue = new TravelRequests();
  // o bot desistiu da busca, mas o site ainda não sabe
  const stale = queue.next(5000);
  const fresh = queue.next(5000, undefined, true);
  assert.deepEqual(await stale, []);
  queue.add(ASH, { acao: "cancelar" });
  assert.equal((await fresh).length, 1);
  const many = MAX_REQUESTS + 50;
  for (let n = 0; n < many; n++) queue.add(String(BigInt(ASH) + BigInt(n)), { acao: "cancelar" });
  const read = [parseRequests({ pedidos: await queue.next() }), parseRequests({ pedidos: await queue.next() })];
  assert.deepEqual(read.map((list) => list.length), [MAX_REQUESTS, 50]);
});
