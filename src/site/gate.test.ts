import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { authConfig, sessionCookie } from "./auth.js";
import { isOpen, safeReturn } from "./gate.js";
import { createSite, createSiteServer } from "./server.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test", DISCORD_GUILD_ID: "111111111111111111" };
const ASH = "123456789012345678";
const session = (id: string, guilds?: string[]) => sessionCookie(authConfig(ENV)!, { id, name: "Ash", avatar: null, ...(guilds ? { guilds } : {}) }).split(";")[0]!;

test("login: a volta depois de entrar é só para páginas deste site", () => {
  assert.equal(safeReturn("/mapa?local=MAP_ROUTE1"), "/mapa?local=MAP_ROUTE1");
  assert.equal(safeReturn("/perfil/misty"), "/perfil/misty");
  for (const bad of ["https://outro.site/", "//outro.site/x", "/\\outro.site", "/\\/outro.site", "javascript:alert(1)", "mapa", "/entrar", "/entrar?volta=/mapa", "/sair", "/api/eu", "/img/mapa/kanto.png", "/mapa\nSet-Cookie: x", "/" + "a".repeat(600), "", null, undefined]) {
    assert.equal(safeReturn(bad), undefined, "aceitou " + JSON.stringify(bad));
  }
  // abertos: só a tela de entrar e o que ela usa
  for (const open of ["/entrar", "/entrar/ir", "/entrar/discord", "/sair", "/saude", "/static/app.js", "/fonte/frlg.ttf", "/img/item/potion.png", "/img/emoji/e_2728.png", "/img/pokemon/pikachu/icon.png"]) assert.ok(isOpen(open.split("/").filter(Boolean)), open);
  for (const closed of ["/", "/mapa", "/api/eu", "/api/mapa", "/api/ao-vivo", "/img/mapa/kanto/t/0/0_0.png", "/img/mapa/luz/abc.png", "/img/personagem/red-down.png", "/img/foto/red-frente.png", "/img/viagem/1.png", "/img/npc/youngster.png", "/entrar/x/y", "/img/item/a/b.png", "/img/emoji/a/b.png"]) assert.ok(!isOpen(closed.split("/").filter(Boolean)), closed);
});

test("login: o site só abre para quem entrou e está no servidor; o resto vai para a tela de entrar, sem cache público", async () => {
  const site = await createSite({ env: ENV });
  const server = createSiteServer(site);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const get = (url: string, cookie?: string, init: RequestInit = {}) => fetch(base + url, { redirect: "manual", ...init, headers: { ...(cookie ? { cookie } : {}), ...(init.headers as Record<string, string> | undefined) } });
  const bot = { authorization: "Bearer token-de-teste", "content-type": "application/json" };
  const state = { map: "MAP_ROUTE1", player: { x: 12, y: 30, facing: "up", elevation: 3 }, flags: [], vars: {}, objectPerm: {} };
  try {
    // o bot continua mandando o progresso e buscando pedidos com o token, sem login
    assert.equal((await get("/api/sincronizar", undefined, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ players: [] }) })).status, 401);
    // um POST com corpo que não é JSON (robôs da internet) é pedido inválido, não erro do site
    assert.equal((await get("/", undefined, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "a=b" })).status, 400);
    const synced = await get("/api/sincronizar", undefined, { method: "POST", headers: bot, body: JSON.stringify({ players: [{ userId: ASH, name: "Ash", female: false, guilds: ["111111111111111111"], updatedAt: Date.now(), travel: { abilities: { moves: {}, rods: [], items: [] }, repels: [], channel: true }, state }] }) });
    assert.equal(synced.status, 200);
    assert.match(synced.headers.get("cache-control")!, /private/);
    const polled = await get("/api/bot/pedidos", undefined, { headers: bot });
    assert.equal(polled.status, 200);
    assert.deepEqual(((await polled.json()) as { pedidos: unknown[] }).pedidos, []);
    // a imagem da viagem: o bot passa pelo login (sem viagem, não tem imagem); sem o token, não
    assert.equal((await get("/img/viagem/" + ASH + ".png", undefined, { headers: bot })).status, 404);
    assert.equal((await get("/img/viagem/" + ASH + ".png")).status, 401);

    // sem login: as páginas vão para a tela de entrar com a volta; a API, as imagens do jogo de cada um e o resto dizem 401
    const page = await get("/mapa?local=MAP_ROUTE1");
    assert.equal(page.status, 302);
    assert.equal(page.headers.get("location"), "/entrar?volta=%2Fmapa%3Flocal%3DMAP_ROUTE1");
    assert.match(page.headers.get("cache-control")!, /no-store/);
    assert.equal((await get("/")).headers.get("location"), "/entrar");
    assert.equal((await get("/nao-existe")).status, 302, "nem o 404 aparece sem login");
    for (const url of ["/api/eu", "/api/mapa", "/api/mapa/meta", "/api/jogadores", "/api/acontecendo", "/api/busca?q=pika", "/img/mapa/kanto/t/0/0_0.png", "/img/mapa/MAP_ROCK_TUNNEL_1F.png", "/img/personagem/red-down.png", "/img/foto/red-frente.png", "/img/insignias.png"]) {
      const reply = await get(url);
      assert.equal(reply.status, 401, url);
      assert.equal(reply.headers.get("cache-control"), "private, no-store", url);
      assert.match(reply.headers.get("vary") ?? "", /cookie/, url);
      if (url.startsWith("/api/")) assert.equal(((await reply.json()) as { entrar: string }).entrar, "/entrar");
    }
    assert.equal((await get("/api/eu/viagem", undefined, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 401);
    // os endereços de antes (públicos e com as cavernas claras) não respondem mais, nem para quem entrou
    for (const url of ["/img/map/kanto/t/0/0_0.png", "/img/map/MAP_ROCK_TUNNEL_1F.png", "/img/meu-mapa/MAP_ROCK_TUNNEL_1F.png"]) {
      assert.equal((await get(url)).status, 401, url);
      assert.equal((await get(url, session(ASH, ["111111111111111111"]))).status, 404, url);
    }

    // abertos: a tela de entrar (sem nada do jogo, fora dos buscadores), a saúde, os arquivos dela e as imagens fixas
    const login = await get("/entrar");
    assert.equal(login.status, 200);
    assert.equal(login.headers.get("cache-control"), "private, no-store");
    const html = await login.text();
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    assert.match(html, /"\/entrar":\{"status":200,"body":\{"configurado":true\}\}/);
    assert.doesNotMatch(html, /api\/mapa|api\/eu|Ash/);
    assert.equal((await get("/saude")).status, 200, "saude");
    const script = html.match(/\/static\/[^"']+\.js/)?.[0];
    if (script) assert.equal((await get(script)).status, 200, script);
    if (hasAssets) {
      assert.equal((await get("/img/pokemon/bulbasaur/icon.png")).status, 200, "icone");
      assert.equal((await get("/fonte/frlg.ttf")).status, 200, "fonte");
    }

    // a ida ao Discord guarda a volta (só se for deste site) e a volta do Discord diz o que houve
    const going = await get("/entrar/ir?volta=%2Fmapa%3Flocal%3DMAP_ROUTE1");
    assert.match(going.headers.get("location")!, /^https:\/\/discord\.com\/(api\/)?oauth2\/authorize\?.*scope=identify(\+|%20)guilds/);
    assert.match(going.headers.getSetCookie().join("\n"), /sd_volta=%2Fmapa%3Flocal%3DMAP_ROUTE1/);
    assert.doesNotMatch((await get("/entrar/ir?volta=%2F%2Foutro.site")).headers.getSetCookie().join("\n"), /sd_volta/);
    assert.equal((await get("/entrar/discord?error=access_denied")).headers.get("location"), "/entrar?erro=cancelado");
    assert.equal((await get("/entrar/discord?code=x&state=y", "sd_estado=z")).headers.get("location"), "/entrar?erro=incompleto");

    // quem entrou e está no servidor: tudo abre, sempre privado e dependendo do cookie
    const ash = session(ASH, ["111111111111111111"]);
    const map = await get("/mapa", ash);
    assert.equal(map.status, 200, "mapa");
    assert.equal(map.headers.get("cache-control"), "private, no-store");
    assert.match(map.headers.get("vary")!, /cookie/);
    // digitado com maiúscula ou acento: vai para a página certa, com o que vinha depois
    assert.equal((await get("/Mapa?local=MAP_ROUTE1", ash)).headers.get("location"), "/mapa?local=MAP_ROUTE1");
    assert.equal((await get("/Pok%C3%A9dex/Pikachu", ash)).headers.get("location"), "/pokedex/pikachu");
    const me = await get("/api/eu", ash);
    assert.equal(((await me.json()) as { logado: boolean }).logado, true);
    if (hasAssets) {
      const tile = await get("/img/mapa/kanto/t/" + (site.maps.views[0]!.tiles!.levels.length - 1) + "/0_0.png", ash);
      assert.equal(tile.status, 200, "bloco");
      assert.equal(tile.headers.get("cache-control"), "private, max-age=86400");
      assert.match(tile.headers.get("vary")!, /cookie/);
      const icon = await get("/img/pokemon/bulbasaur/icon.png", ash);
      assert.doesNotMatch(icon.headers.get("vary") ?? "", /cookie/, "as imagens fixas seguem iguais para todo mundo");
    }
    // já entrou: a tela de entrar leva direto à página pedida (só deste site)
    assert.equal((await get("/entrar?volta=%2Fperfil", ash)).headers.get("location"), "/perfil");
    assert.equal((await get("/entrar?volta=https%3A%2F%2Foutro.site", ash)).headers.get("location"), "/");

    // de outro servidor: não entra, e a sessão sai com o motivo
    const stranger = await get("/mapa", session("100000000000000099", ["999999999999999999"]));
    assert.equal(stranger.headers.get("location"), "/entrar?erro=servidor&volta=%2Fmapa");
    assert.match(stranger.headers.getSetCookie().join("\n"), /sd_sessao=;/);
    assert.equal((await get("/api/eu", session("100000000000000099", ["999999999999999999"]))).status, 401);
    // a sessão de antes (sem os servidores) ou alterada: entra de novo
    assert.equal((await get("/mapa", session(ASH))).headers.get("location"), "/entrar?erro=expirou&volta=%2Fmapa");
    assert.equal((await get("/mapa", ash.replace(/.$/, (c) => (c === "a" ? "b" : "a")))).headers.get("location"), "/entrar?erro=expirou&volta=%2Fmapa");
    assert.equal((await get("/entrar", session(ASH))).headers.get("location"), "/entrar?erro=expirou");
    // sair: volta para a tela de entrar sem a sessão
    const out = await get("/sair", ash);
    assert.equal(out.headers.get("location"), "/entrar");
    assert.match(out.headers.getSetCookie().join("\n"), /sd_sessao=;/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
