import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test } from "node:test";
import { WebSocket } from "ws";
import "../modules/campaign/emerald/parts.js";
import { DEFAULT_LOOK, encodeLook, withPiece } from "../modules/look/catalog.js";
import { newGame, newHoennGame, type CampaignState } from "../modules/campaign/state.js";
import { loadWorld } from "../modules/campaign/world.js";
import { paths } from "../shared/paths.js";
import { until } from "../testing/until.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { createSite, createSiteServer, type SiteRequest } from "./server.js";

/** O site com os dois saves: quem joga em Hoenn vê o mundo de lá, e os outros continuam em Kanto. */

const skip = existsSync(path.join(paths.assets, "hoenn", "overworld")) ? false : "sem os assets de Hoenn (npm run assets)";
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };
const GUILD = "111111111111111111";
const ASH = "123456789012345678", GARY = "223456789012345678";
const cookieOf = (id: string) => sessionCookie(authConfig(ENV)!, { id, name: "Treinador", avatar: null, guilds: [GUILD] }).split(";")[0]!;

const save = (userId: string, state: Partial<CampaignState>, active?: "hoenn") => {
  const base = state.region ? newHoennGame() : newGame();
  return { userId, name: userId === ASH ? "ash" : "gary", female: Boolean(state.region), guilds: [GUILD], updatedAt: Date.now(), ...(active ? { active } : {}), state: { map: base.map, player: base.player, flags: base.flags, vars: base.vars, objectPerm: {}, ...state } };
};
const KANTO = { map: "MAP_CELADON_CITY", player: { x: 20, y: 20, facing: "down", elevation: 3 } } satisfies Partial<CampaignState>;
const HOENN = { region: "hoenn", map: "MAP_ROUTE102", player: { x: 25, y: 10, facing: "left", elevation: 3 }, bike: "acro" } satisfies Partial<CampaignState>;

/** Um site só para todos os testes: montar as duas regiões leva segundos. */
let opened: ReturnType<typeof create> | undefined;
const open = () => (opened ??= create());

async function create(hoennRestMs?: number) {
  const site = await createSite({ env: ENV, ...(hoennRestMs ? { hoennRestMs } : {}) });
  const ask = async (id: string, url: string) => {
    const { pathname, searchParams } = new URL(url, "http://site");
    return site.handle({ method: "GET", pathname, search: searchParams, cookies: parseCookies(cookieOf(id)) } as SiteRequest);
  };
  return {
    site,
    ask,
    json: async (id: string, url: string) => JSON.parse(String((await ask(id, url)).body)),
    sync: (...players: object[]) => site.handle({ method: "POST", pathname: "/api/sincronizar", search: new URLSearchParams(), cookies: {}, authorization: "Bearer token-de-teste", body: { players } } as SiteRequest),
  };
}

test("os dois saves ficam separados: o de Hoenn não grava por cima do de Kanto, e trocar de região troca o mapa", { skip }, async () => {
  const { json, sync, ask } = await open();
  await sync(save(ASH, KANTO, "hoenn"), save(ASH, HOENN, "hoenn"), save(GARY, KANTO));
  const map = await json(ASH, "/api/mapa");
  assert.equal(map.region, "hoenn");
  assert.equal(map.views.hoenn.label, "Hoenn");
  const mine = await json(ASH, "/api/eu/mapa");
  assert.deepEqual([mine.jogo.mapa, mine.jogo.regiao, mine.jogo.menina, mine.jogo.forma, mine.jogo.voce.view], ["MAP_ROUTE102", "hoenn", true, "acro", "hoenn"]);
  assert.match(String((await ask(ASH, "/mapa")).body), /"regiao":"hoenn"/);
  // para o Gary nada muda: o mapa é o de Kanto, com o Ash parado onde deixou o jogo de lá
  assert.equal((await json(GARY, "/api/mapa")).region, "kanto");
  assert.doesNotMatch(String((await ask(GARY, "/mapa")).body), /hoenn/i);
  const list = await json(GARY, "/api/jogadores");
  const ash = list.jogadores.find((entry: { nome: string }) => entry.nome === "ash");
  assert.deepEqual([ash.lugar, ash.regiao, ash.menina], ["Celadon City", undefined, false]);
  // voltou para Kanto: o bot manda só o save de lá, sem a marca
  await sync(save(ASH, KANTO));
  assert.equal((await json(ASH, "/api/mapa")).region, "kanto");
  assert.equal((await json(ASH, "/api/eu/mapa")).jogo.mapa, "MAP_CELADON_CITY");
});

test("o save apagado some do site quando o bot manda a lista, e quem salvou depois dela fica", { skip }, async () => {
  const { json, site, sync } = await open();
  await sync(save(ASH, KANTO, "hoenn"), save(ASH, HOENN, "hoenn"), save(GARY, KANTO));
  const list = (saves: object) => site.handle({ method: "POST", pathname: "/api/sincronizar", search: new URLSearchParams(), cookies: {}, authorization: "Bearer token-de-teste", body: { players: [], saves } } as SiteRequest);
  // a lista de antes deste save não apaga nada
  await list({ at: Date.now() - 60_000, kanto: [ASH, GARY], hoenn: [] });
  assert.equal((await json(ASH, "/api/mapa")).region, "hoenn");
  await list({ at: Date.now() + 1000, kanto: [ASH, GARY], hoenn: [] });
  assert.equal((await json(ASH, "/api/mapa")).region, "kanto", "sem save em Hoenn, o jogo dele é o de Kanto");
  assert.equal((await json(ASH, "/api/eu/mapa")).jogo.mapa, "MAP_CELADON_CITY");
  // um banco que respondeu vazio não apaga todo mundo
  await list({ at: Date.now() + 1000, kanto: [], hoenn: [] });
  assert.equal((await json(GARY, "/api/eu/mapa")).jogo.mapa, "MAP_CELADON_CITY");
});

test("a casa de quem joga em Littleroot é a Sua casa para a própria pessoa", { skip }, async () => {
  const { json, sync } = await open();
  const home = { region: "hoenn", map: "MAP_LITTLEROOT_TOWN_MAYS_HOUSE_1F", player: { x: 3, y: 7, facing: "up", elevation: 3 } } satisfies Partial<CampaignState>;
  await sync(save(ASH, KANTO, "hoenn"), save(ASH, home, "hoenn"));
  assert.equal((await json(ASH, "/api/eu/mapa")).jogo.lugar, "Sua casa");
  await sync(save(ASH, KANTO));
});

test("o próprio perfil e as insígnias são os do save em que a pessoa joga", { skip }, async () => {
  const { json, sync, site, ask } = await open();
  await sync(save(ASH, { ...KANTO, flags: ["FLAG_BADGE01_GET", "FLAG_BADGE02_GET"] }, "hoenn"), save(ASH, { ...HOENN, flags: ["FLAG_BADGE01_GET"] }, "hoenn"), save(GARY, KANTO));
  const seen = async (viewer: string, name: string) => {
    const { regiao, lugar, foto, insignias, erro } = await json(viewer, "/api/perfil/" + name);
    return erro ?? [regiao, lugar, foto, insignias.filter(Boolean).length];
  };
  assert.deepEqual(await seen(ASH, "ash"), ["hoenn", "Route 102", "/img/foto/leaf-frente.png", 1]);
  assert.deepEqual(await seen(GARY, "ash"), [undefined, "Celadon City", "/img/foto/red-frente.png", 2]);
  assert.equal(await (async () => (await seen(ASH, "gary"))[1])(), "Celadon City");
  await site.handle({ method: "POST", pathname: "/api/bot/eventos", search: new URLSearchParams(), cookies: {}, authorization: "Bearer token-de-teste", body: { eventos: [{ at: Date.now(), tipo: "insignia", userId: ASH, insignia: 1, regiao: "hoenn" }, { at: Date.now(), tipo: "insignia", userId: GARY, insignia: 1 }] } } as SiteRequest);
  const feed = JSON.stringify(await json(GARY, "/api/acontecendo"));
  assert.match(feed, /venceu Roxanne e ganhou a <b>Stone Badge/);
  assert.match(feed, /venceu <a [^>]*TRAINER_LEADER_BROCK[^>]*>Brock<\/a> e ganhou a <b>Boulder Badge/);
  assert.equal((await ask(GARY, "/img/insignias-hoenn.png")).status, 200, "a insígnia de Hoenn aparece no Acontecendo de quem está em Kanto");
  const berries = (await json(ASH, "/api/mapa")).views.hoenn.markers.filter((marker: { script?: string }) => marker.script === "BerryTreeScript");
  assert.ok(berries.length > 50 && berries.every((marker: { title: string }) => marker.title === "Árvore de Berry"));
});

test("as imagens de Hoenn: os bonecos nas formas do Emerald, as fotos, os cômodos, as árvores de Berry e os blocos", { skip }, async () => {
  const { ask, json, sync } = await open();
  await sync(save(ASH, KANTO, "hoenn"), save(ASH, { ...HOENN, berryTrees: { BERRY_TREE_ROUTE_102_ORAN: { berry: "oran-berry", stage: 5 } } as never }, "hoenn"), save(GARY, KANTO));
  const code = encodeLook(withPiece(DEFAULT_LOOK, "roupa", "misty"));
  const forms = ["red", "green", "leaf-" + code].flatMap((who) => ["", "-bike", "-surf", "-dive"].flatMap((form) => ["down", "up", "left", "right"].map((side) => "/img/personagem/" + who + "-" + side + form + "-andando.png")));
  for (const url of [...forms, "/img/foto/red-frente.png", "/img/foto/leaf-frente-" + code + ".png", "/img/mapa/hoenn/t/3/0_0.png", "/img/mapa/MAP_RUSTBORO_CITY_GYM.png", "/img/folha/hoenn/nurse.png", "/img/folha/hoenn/berry-tree-oran-5.png"]) {
    const reply = await ask(ASH, url);
    assert.equal(reply.status, 200, url);
    assert.equal(reply.type, "image/png", url);
  }
  const { atores } = await json(ASH, "/api/eu/atores?vista=hoenn");
  assert.ok(atores.some((actor: { g: string }) => actor.g === "hoenn/berry-tree-oran-5"), "a árvore com a Oran Berry aparece no mapa");
  for (const actor of atores as { g: string }[]) assert.match(actor.g, /^hoenn\//);
  assert.equal((await ask(GARY, "/img/personagem/red-down-acro.png")).status, 404, "a Acro Bike não existe em Kanto");
});

test("em Hoenn a pessoa aparece com o visual dela e pode mudar", { skip }, async () => {
  const { json, sync, site } = await open();
  const look = withPiece(DEFAULT_LOOK, "roupa", "misty");
  const code = encodeLook(look);
  const [kanto, hoenn] = [save(ASH, { ...KANTO, look }, "hoenn"), save(ASH, { ...HOENN, look }, "hoenn")];
  await sync({ ...kanto, female: true }, hoenn);
  const { jogo } = await json(ASH, "/api/eu/mapa");
  assert.deepEqual([jogo.regiao, jogo.visual], ["hoenn", code]);
  assert.equal((await json(ASH, "/api/perfil/ash")).foto, "/img/foto/leaf-frente-" + code + ".png");
  assert.equal((await json(ASH, "/api/eu/visual")).visual, code);
  // o bot está no ar (acabou de perguntar pelos pedidos)
  await site.handle({ method: "GET", pathname: "/api/bot/pedidos", search: new URLSearchParams(), cookies: {}, authorization: "Bearer token-de-teste" } as SiteRequest);
  const reply = await site.handle({ method: "POST", pathname: "/api/eu/visual", search: new URLSearchParams(), cookies: parseCookies(cookieOf(ASH)), body: { visual: encodeLook(DEFAULT_LOOK) } } as SiteRequest);
  assert.equal(reply.status ?? 200, 200, String(reply.body));
  await sync(save(ASH, KANTO, "hoenn"), save(ASH, HOENN, "hoenn"));
});

test("o ao vivo avisa quem troca de região e não mistura os jogadores de uma com os da outra", { skip }, async () => {
  const { site, sync } = await open();
  await sync(save(ASH, KANTO), save(GARY, KANTO));
  const server = createSiteServer(site);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "127.0.0.1:" + (server.address() as AddressInfo).port;
  const connect = async (id: string) => {
    const got: any[] = [];
    const socket = new WebSocket("ws://" + base + "/api/ao-vivo", { headers: { cookie: cookieOf(id), origin: "http://" + base } });
    socket.on("message", (data) => got.push(JSON.parse(data.toString())));
    await until(() => got.some((message) => message.type === "hello"));
    return { got, socket };
  };
  const ash = await connect(ASH), gary = await connect(GARY);
  try {
    await sync(save(ASH, KANTO, "hoenn"), save(ASH, HOENN, "hoenn"));
    await until(() => ash.got.some((message) => message.type === "event" && message.kind === "regiao"));
    assert.equal(ash.got.find((message) => message.kind === "regiao").data, "hoenn");
    const again = await connect(ASH);
    assert.equal(again.got[0].eu.mapa, "MAP_ROUTE102");
    assert.deepEqual(again.got[0].jogadores.map((player: { regiao?: string }) => player.regiao), ["hoenn"]);
    again.socket.close();
    assert.ok(gary.got.every((message) => !message.jogadores?.some((player: { regiao?: string }) => player.regiao)), "o Gary não recebe ninguém de Hoenn");
    assert.ok(gary.got.every((message) => message.kind !== "regiao"));
  } finally {
    ash.socket.close();
    gary.socket.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("sem ninguém de Hoenn por um tempo o mundo de lá sai da memória, menos com a página aberta, e volta igual no próximo pedido", { skip }, async () => {
  const { site, sync, json } = await create(200);
  const pause = () => new Promise((resolve) => setTimeout(resolve, 900));
  await sync(save(ASH, KANTO, "hoenn"), save(ASH, HOENN, "hoenn"), save(GARY, KANTO));
  const server = createSiteServer(site);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "127.0.0.1:" + (server.address() as AddressInfo).port;
  const got: string[] = [];
  const socket = new WebSocket("ws://" + base + "/api/ao-vivo", { headers: { cookie: cookieOf(ASH), origin: "http://" + base } });
  try {
    socket.on("message", (data) => got.push(data.toString()));
    await until(() => got.length > 0);
    const map = await json(ASH, "/api/mapa");
    const world = loadWorld("hoenn");
    await pause();
    assert.equal(loadWorld("hoenn"), world, "com a página aberta ele fica");
    socket.close();
    await until(() => site.live.size === 0);
    await pause();
    assert.notEqual(loadWorld("hoenn"), world, "saiu da memória");
    assert.equal((await json(GARY, "/api/mapa")).region, "kanto");
    assert.deepEqual(await json(ASH, "/api/mapa"), map);
  } finally {
    socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  }
});
