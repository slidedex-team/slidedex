import assert from "node:assert/strict";
import { test } from "node:test";

/** As leituras do navegador (src/site/client/hooks/useQuery.ts), com o fetch e a janela de mentira. */
const visits: string[] = [];
const location = { pathname: "/personagem", search: "", origin: "https://exemplo.test" };
Object.assign(globalThis, { window: { location: { ...location, assign: (to: string) => visits.push(to) } } });
let replies: Array<{ status: number; body: unknown }> = [];
const asked: string[] = [];
globalThis.fetch = (async (url: string) => {
  asked.push(url);
  const reply = replies.shift() ?? { status: 200, body: {} };
  return new Response(JSON.stringify(reply.body), { status: reply.status });
}) as typeof fetch;
const where = (pathname: string, search = "") => Object.assign((globalThis as unknown as { window: { location: typeof location } }).window.location, { pathname, search });
// fora do tsconfig do servidor (o app do navegador tem o próprio): o caminho montado não entra na checagem de tipos
const query = await import("./client/hooks/" + "useQuery.js");

test("site: depois de salvar, a leitura esquecida é buscada de novo na hora (a tela não fica no esqueleto)", async () => {
  const count = () => asked.filter((url) => url === "/api/eu/visual").length;
  replies = [{ status: 200, body: { visual: "antigo" } }];
  await query.load("/api/eu/visual");
  await query.load("/api/eu/visual");
  assert.equal(count(), 1, "a leitura recente vem do cache");
  query.forget("/api/eu/visual");
  assert.equal(count(), 2, "esquecer já pede a leitura nova, sem esperar a tela trocar de endereço");
  await new Promise((resolve) => setTimeout(resolve, 10));
  await query.load("/api/eu/visual");
  assert.equal(count(), 2, "e ela fica no cache como recente");
});

test("site: a API responde 401 (sessão acabou) e o navegador vai para a tela de entrar, voltando depois", async () => {
  visits.length = 0;
  where("/mapa", "?local=MAP_ROUTE1");
  replies = [{ status: 401, body: { erro: "Entre com o Discord.", entrar: "/entrar?motivo=sessao" } }];
  const reply = await query.fetchJson("/api/mapa");
  assert.equal(reply.status, 401);
  assert.deepEqual(visits, ["/entrar?motivo=sessao&volta=%2Fmapa%3Flocal%3DMAP_ROUTE1"]);
  // já na tela de entrar, sem endereço de entrar ou com um endereço de fora: fica onde está (sem laço)
  where("/entrar");
  replies = [{ status: 401, body: { entrar: "/entrar" } }];
  await query.fetchJson("/api/eu");
  where("/ranking");
  replies = [{ status: 401, body: { erro: "sem permissão" } }, { status: 401, body: { entrar: "https://outro.site/entrar" } }, { status: 401, body: { entrar: "//outro.site" } }];
  await query.fetchJson("/api/a");
  await query.fetchJson("/api/b");
  await query.fetchJson("/api/c");
  assert.equal(visits.length, 1);
});
