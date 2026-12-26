import assert from "node:assert/strict";
import { connect as connectSocket } from "node:net";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { WebSocket } from "ws";
import { siteBatches, type SitePlayer } from "../modules/site/SiteSync.js";
import { until } from "../testing/until.js";
import { authConfig, sessionCookie } from "./auth.js";
import { clientIp, Pace, requestUrl, sameOrigin } from "./guard.js";
import { createSite, createSiteServer } from "./server.js";

const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test", DISCORD_GUILD_ID: "111111111111111111" };
const ASH = "123456789012345678";
const cookie = sessionCookie(authConfig(ENV)!, { id: ASH, name: "Ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]!;

test("porta: endereço torto, outro site e o IP de quem pede", () => {
  assert.equal(requestUrl({ url: "/mapa?local=x" })!.pathname, "/mapa");
  assert.equal(requestUrl({ url: "//" })!.host, "localhost");
  assert.equal(requestUrl({ url: "//outro.site/x" })!.host, "localhost");
  for (const url of ["http://[", "*", "mapa", "/" + "a".repeat(5000)]) assert.equal(requestUrl({ url }), undefined, url.slice(0, 20));

  const site = "https://exemplo.test";
  assert.ok(sameOrigin({ host: "exemplo.test", origin: site }, site));
  assert.ok(sameOrigin({ host: "interno:80", origin: site }, site), "atrás da Cloudflare o host pode ser outro");
  assert.ok(sameOrigin({ host: "exemplo.test" }, site));
  for (const headers of [{ origin: "https://outro.site" }, { origin: "null" }, { origin: "https://exemplo.test.outro.site" }, { "sec-fetch-site": "cross-site" }]) assert.ok(!sameOrigin({ host: "exemplo.test", ...headers }, site), JSON.stringify(headers));

  const from = (ip: string) => clientIp({ headers: { "cf-connecting-ip": ip }, socket: {} as never });
  assert.equal(from("200.1.2.3"), "200.1.2.3");
  assert.equal(from("2804:14c:1:2:aaaa:bbbb:cccc:dddd"), from("2804:14c:1:2::9"), "a mesma casa");
  assert.notEqual(from("2804:14c:1:2::9"), from("2804:14c:1:3::9"));
});

test("ritmo: gasta as fichas, diz quanto esperar, volta com o tempo e não mistura as pessoas", () => {
  const pace = new Pace(3, 1);
  for (let i = 0; i < 3; i++) assert.equal(pace.take("a", 1000), 0);
  assert.equal(pace.take("a", 1000), 1);
  assert.equal(pace.take("b", 1000), 0);
  assert.equal(pace.take("a", 2100), 0);
  assert.equal(pace.take("a", 2100), 1);
  // parado muito tempo não junta mais do que o balde
  for (let i = 0; i < 3; i++) assert.equal(pace.take("a", 9_000_000), 0);
  assert.ok(pace.take("a", 9_000_000) > 0);
});

test("envio do bot: os saves vão em pedidos que cabem no site", () => {
  const player = (name: string, size: number) => ({ userId: name, name: "x".repeat(size) }) as SitePlayer;
  assert.deepEqual(siteBatches([]), []);
  const batches = siteBatches([player("1", 400), player("2", 400), player("3", 400), player("4", 5000), player("5", 10)], 1000);
  assert.deepEqual(batches.map((batch) => batch.map((entry) => entry.userId)), [["1", "2"], ["3"], ["4"], ["5"]]);
  assert.deepEqual(siteBatches(Array.from({ length: 450 }, (_, n) => player(String(n), 1))).map((batch) => batch.length), [200, 200, 50]);
});

test("porta: nenhum pedido derruba o site, e o que vem de fora ou em excesso é recusado", async () => {
  const site = await createSite({ env: ENV });
  const server = createSiteServer(site);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const base = "http://127.0.0.1:" + port;
  /** Um pedido escrito à mão (o fetch arrumaria o endereço); devolve a primeira linha da resposta. */
  const raw = (text: string) =>
    new Promise<string>((resolve) => {
      const socket = connectSocket(port, "127.0.0.1", () => socket.write(text));
      let data = "";
      socket.on("data", (chunk) => {
        data += chunk;
        socket.destroy();
      });
      socket.on("error", () => undefined);
      socket.on("close", () => resolve(data.split("\r\n")[0]!));
    });
  const post = (url: string, body: string, headers: Record<string, string> = {}) => fetch(base + url, { method: "POST", body, headers: { "content-type": "application/json", cookie, ...headers } });
  try {
    assert.match(await raw("GET http://[ HTTP/1.1\r\nHost: a\r\n\r\n"), / 400 /);
    assert.match(await raw("GET // HTTP/1.1\r\nHost: a\r\n\r\n"), / 302 /);
    for (const url of ["//", "http://[", "/api/ao-vivo"]) assert.doesNotMatch(await raw("GET " + url + " HTTP/1.1\r\nHost: a\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"), / 101 /, url);
    assert.equal((await fetch(base + "/saude")).status, 200, "continua no ar");

    // as páginas só rodam o código do site e não abrem dentro de outro
    const page = await fetch(base + "/entrar");
    const policy = page.headers.get("content-security-policy")!;
    assert.match(policy, /frame-ancestors 'none'/);
    assert.match(policy, /script-src 'self' 'sha256-[\w+/]+=*'(;|$)/);
    assert.equal(page.headers.get("x-frame-options"), "DENY");

    // um POST de outro site com o cookie de quem entrou não vale; o do próprio site passa da porta
    assert.equal((await post("/api/eu/viagem", "{}", { origin: "https://outro.site" })).status, 403);
    assert.equal((await post("/api/eu/viagem", "{}", { origin: "https://exemplo.test" })).status, 404);
    // corpo grande: só o bot, com o token
    const big = JSON.stringify({ players: [], x: "a".repeat(100_000) });
    assert.equal((await post("/api/eu/viagem", big)).status, 413);
    assert.equal((await post("/api/sincronizar", big, { authorization: "Bearer errado" })).status, 413);
    assert.equal((await post("/api/sincronizar", big, { authorization: "Bearer token-de-teste" })).status, 200);

    // clicar sem parar: a resposta diz quanto esperar; ler as páginas continua valendo
    let last = await post("/api/eu/viagem", "{}");
    for (let i = 0; i < 60 && last.status !== 429; i++) last = await post("/api/eu/viagem", "{}");
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get("retry-after")) >= 1);
    assert.match(((await last.json()) as { erro: string }).erro, /Muitos pedidos/);
    assert.equal((await fetch(base + "/api/eu", { headers: { cookie } })).status, 200);

    // o ao vivo: muitas páginas da mesma conta, e uma página que não para de falar
    const open: WebSocket[] = [];
    const live = () =>
      new Promise<WebSocket>((resolve, reject) => {
        const socket = new WebSocket("ws://127.0.0.1:" + port + "/api/ao-vivo", { headers: { cookie } });
        socket.on("open", () => resolve(socket));
        socket.on("error", reject);
      });
    for (let i = 0; i < 20; i++) open.push(await live());
    await assert.rejects(live(), /429/);
    const closed = new Promise<number>((resolve) => open[0]!.on("close", resolve));
    for (let i = 0; i < 500; i++) open[0]!.send("lixo");
    assert.equal(await closed, 1008);
    for (const socket of open) socket.terminate();

    // abrir e fechar o ao vivo sem parar gasta o ritmo da conta, como qualquer pedido
    await until(() => site.live.size === 0);
    const { take } = site.limits.account;
    site.limits.account.take = (key) => (key === ASH ? 1 : 0);
    const again = await live().then((socket) => (socket.terminate(), "abriu"), (error: Error) => error.message);
    site.limits.account.take = take;
    assert.match(again, /429/);

    // nomes que todo objeto do JavaScript tem não são arquivo: 404, sem erro no log
    for (const name of ["constructor", "__proto__", "toString"]) assert.equal((await fetch(base + "/img/pokemon/pikachu/" + name + ".png")).status, 404, name);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
