import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { SiteRequests, type SiteRequest } from "../modules/site/SiteRequests.js";
import { newGame } from "../modules/campaign/state.js";
import { authConfig, sessionCookie } from "./auth.js";
import { createSite, createSiteServer } from "./server.js";
import { TravelRequests } from "./travel.js";

const GUILD = "111111111111111111";
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test", DISCORD_GUILD_ID: GUILD };
const OWNER = "100000000000000001";
const ASH = "200000000000000002";
const BOT = { authorization: "Bearer token-de-teste", "content-type": "application/json" };
const session = (id: string) => sessionCookie(authConfig(ENV)!, { id, name: "Conta", avatar: null, guilds: [GUILD] }).split(";")[0]!;

test("painel no site: só os donos chegam nele; para o resto o endereço não existe", async () => {
  const site = await createSite({ env: ENV, accessFile: "memoria" });
  const server = createSiteServer(site);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const get = (url: string, id?: string) => fetch(base + url, { redirect: "manual", headers: id ? { cookie: session(id) } : {} });
  const act = (body: unknown, id: string, headers: Record<string, string> = {}) => fetch(base + "/api/adm", { method: "POST", headers: { cookie: session(id), "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const seen: SiteRequest[] = [];
  let slow: (() => void) | undefined;
  const bot = new SiteRequests({
    url: base,
    token: "token-de-teste",
    logger: { info() {}, warn() {} } as never,
    async handle(request) {
      seen.push(request);
      if (request.acao !== "adm") return { aviso: "viajou" };
      if (request.dados?.fazer === "backup") await new Promise<void>((resolve) => (slow = resolve));
      return request.dados?.fazer === "erro" ? { erro: "não dá" } : { aviso: "feito", adm: { feito: true, pediu: request.dados } };
    },
  });
  try {
    const state = { map: "MAP_PALLET_TOWN", player: { x: 6, y: 8, facing: "down", elevation: 3 }, flags: newGame().flags, vars: {}, objectPerm: {} };
    await fetch(base + "/api/sincronizar", { method: "POST", headers: BOT, body: JSON.stringify({ players: [{ userId: ASH, name: "Açaí", female: false, guilds: [GUILD], updatedAt: Date.now(), state }] }) });
    await fetch(base + "/api/bot/acesso", { method: "POST", headers: BOT, body: JSON.stringify({ donos: [OWNER, "lixo"], liberados: [OWNER, ASH], fila: [], encerrados: [], banidos: [] }) });

    // quem joga e não é dono: o mesmo 404 de um endereço errado, na página e na API, e nada chega ao bot
    for (const url of ["/admin", "/api/adm/inicio", "/api/adm/jogadores?q=a", "/api/adm/jogador?id=" + OWNER]) {
      const [here, nowhere] = await Promise.all([get(url, ASH), get(url.replace("adm", "xyz"), ASH)]);
      assert.equal(here.status, 404, url);
      assert.equal(here.headers.get("content-type"), nowhere.headers.get("content-type"), url);
      assert.doesNotMatch(await here.text(), /Painel/, url);
    }
    assert.equal((await act({ fazer: "portas", abrir: true }, ASH)).status, 404);
    assert.equal(((await (await get("/api/eu", ASH)).json()) as { dono?: true }).dono, undefined);
    // sem entrar: a tela de entrar, como qualquer página
    assert.match((await get("/admin")).headers.get("location")!, /^\/entrar/);
    assert.equal((await fetch(base + "/api/adm", { method: "POST", body: "{}" })).status, 401);
    // o token do bot também não abre o painel
    assert.equal((await fetch(base + "/api/adm/inicio", { headers: BOT })).status, 404);

    // o dono, com o bot fora do ar: a página abre e a leitura diz por quê
    const page = await get("/admin", OWNER);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>Painel/);
    assert.equal(((await (await get("/api/eu", OWNER)).json()) as { dono?: true }).dono, true);
    const off = await get("/api/adm/inicio", OWNER);
    assert.equal(off.status, 503);
    assert.match(((await off.json()) as { erro: string }).erro, /não está respondendo/);
    // a busca é do site e funciona sem o bot, sem ligar para acento
    const found = (await (await get("/api/adm/jogadores?q=acai", OWNER)).json()) as { total: number; jogadores: { id: string; nome: string }[] };
    assert.deepEqual([found.total, found.jogadores[0]?.id, found.jogadores[0]?.nome], [1, ASH, "Açaí"]);

    bot.start();
    while (!site.players.get(ASH) || (await get("/api/adm/inicio", OWNER)).status !== 200);
    assert.deepEqual(((await (await get("/api/adm/jogador?id=" + ASH + "&pagina=2&fazer=portas", OWNER)).json()) as { pediu: unknown }).pediu, { ver: "jogador", id: ASH, pagina: "2" });
    const done = await act({ fazer: "curar", id: ASH, ver: "inicio" }, OWNER);
    assert.deepEqual([done.status, await done.json()], [200, { aviso: "feito", adm: { feito: true, pediu: { fazer: "curar", id: ASH } } }]);
    assert.equal((await act({ fazer: "erro" }, OWNER)).status, 400);
    assert.equal((await act({ ver: "inicio" }, OWNER)).status, 400);
    assert.equal((await act({ fazer: "curar" }, OWNER, { origin: "https://outro.site" })).status, 403, "outro site com o cookie do dono não manda no bot");
    assert.equal((await get("/api/adm/portas", OWNER)).status, 404);

    // um backup demorado não segura os pedidos de quem joga, e a resposta dele só chega em quem pediu
    const backup = act({ fazer: "backup" }, OWNER);
    while (!slow) await new Promise((resolve) => setTimeout(resolve, 5));
    await fetch(base + "/api/eu/viagem", { method: "POST", headers: { cookie: session(ASH), "content-type": "application/json" }, body: JSON.stringify({ acao: "cancelar" }) });
    while (!((await (await get("/api/eu/viagem", ASH)).json()) as { resultado?: unknown }).resultado) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(seen.at(-1)?.acao, "cancelar");
    slow();
    assert.equal((await backup).status, 200);
    assert.ok(seen.filter((request) => request.acao === "adm").every((request) => request.userId === OWNER));
  } finally {
    await bot.stop(1000);
    await new Promise((resolve) => server.close(resolve));
  }
});

test("painel no site: a resposta de um pedido não vale para outro, nem aparece nos resultados do jogo", async () => {
  const requests = new TravelRequests();
  await requests.next();
  const live: unknown[] = [];
  requests.onResult = (result) => live.push(result);
  const [mine, other] = [requests.panel(OWNER, { ver: "inicio" }), requests.panel(ASH, { ver: "acesso" })];
  const [first, second] = await requests.next();
  assert.deepEqual([first?.dados, second?.dados], [{ ver: "inicio" }, { ver: "acesso" }]);
  // com o id de um e a conta de outro não entra; a entrega que se perdeu vem de novo
  assert.equal(requests.answer({ resultados: [{ id: first!.id, userId: ASH, adm: { segredo: 1 } }] }), 0);
  assert.deepEqual((await requests.next(0, undefined, true)).map((request) => request.id), [second!.id]);
  requests.answer({ resultados: [{ id: first!.id, userId: OWNER, adm: { a: 1 } }, { id: second!.id, userId: ASH, erro: "só os donos" }, { id: "adm-velho", userId: OWNER, aviso: "atrasado" }] });
  assert.deepEqual(await mine, { adm: { a: 1 } });
  assert.deepEqual(await other, { erro: "só os donos" });
  assert.equal(requests.resultOf(OWNER), undefined);
  assert.deepEqual(live, []);
  // a página fechou antes de o bot buscar: o pedido não sai mais
  const gone = new AbortController();
  const left = requests.panel(OWNER, { fazer: "backup" }, gone.signal);
  gone.abort();
  assert.ok((await left).erro);
  assert.deepEqual(await requests.next(), []);
});
