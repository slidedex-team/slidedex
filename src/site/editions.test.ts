import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { authConfig, sessionCookie } from "./auth.js";
import { createSite, createSiteServer } from "./server.js";

const ENV = { SITE_SYNC_TOKEN: "token-de-teste", DISCORD_CLIENT_ID: "123", DISCORD_CLIENT_SECRET: "segredo", SITE_SESSION_SECRET: "chave", SITE_URL: "http://localhost", DISCORD_GUILD_ID: "111111111111111111" };
const ASH = "123456789012345678";
const hasAssets = existsSync(paths.assets + "/overworld");

test("site: a página Versões compara as duas, guarda a de cada um e só manda ao bot uma versão que existe", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const server: Server = createSiteServer(site);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const cookie = sessionCookie(authConfig(ENV)!, { id: ASH, name: "Ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]!;
  const bot = { authorization: "Bearer token-de-teste", "content-type": "application/json" };
  const read = async (url: string) => (await (await fetch(base + url, { headers: { cookie } })).json()) as any;
  const sync = (edition?: string) => fetch(base + "/api/sincronizar", { method: "POST", headers: bot, body: JSON.stringify({ players: [{ userId: ASH, name: "Ash", female: false, guilds: ["111111111111111111"], updatedAt: Date.now(), travel: { abilities: { moves: {}, rods: [], items: [] }, repels: [], channel: true }, state: { map: "MAP_ROUTE24", player: { x: 12, y: 14, facing: "up", elevation: 3 }, flags: [], vars: {}, objectPerm: {}, visited: ["MAP_ROUTE24"], ...(edition ? { edition } : {}) } }] }) });
  const choose = (item: string) => fetch(base + "/api/eu/viagem", { method: "POST", headers: { cookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ acao: "versao", item }) });
  try {
    await sync();
    const before = await read("/api/versoes");
    assert.deepEqual([before.regiao, before.sua, before.jogo, before.versoes.map((version: { id: string }) => version.id)], ["Kanto", null, true, ["firered", "leafgreen"]]);
    assert.deepEqual(before.versoes[0].so.map((mon: { slug: string }) => mon.slug), before.versoes[1].faltam.map((mon: { slug: string }) => mon.slug));
    assert.equal((await read("/api/eu")).jogo.edicao, undefined, "quem ainda não escolheu não aparece como FireRed");

    await fetch(base + "/api/bot/pedidos", { headers: bot });
    assert.equal((await choose("yellow")).ok, false);
    assert.equal((await choose("leafgreen")).status, 200);
    const { pedidos } = (await (await fetch(base + "/api/bot/pedidos", { headers: bot })).json()) as { pedidos: { acao: string; item: string; userId: string }[] };
    assert.deepEqual(pedidos.map((entry) => [entry.acao, entry.item, entry.userId]), [["versao", "leafgreen", ASH]]);

    await sync("leafgreen");
    assert.equal((await read("/api/versoes")).sua, "leafgreen");
    assert.equal((await read("/api/eu")).jogo.edicao, "leafgreen");
    const map = await read("/api/mapa");
    const route = Object.values<{ areas: any[] }>(map.views).flatMap((view) => view.areas).find((area: { map: string }) => area.map === "MAP_ROUTE24");
    assert.ok(!JSON.stringify(route.encounters).includes("Bellsprout") && JSON.stringify(route.versions.leafgreen).includes("Bellsprout"));
    const art = await fetch(base + "/img/versao/leafgreen.png", { headers: { cookie } });
    assert.equal(art.headers.get("content-type"), "image/png");
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
