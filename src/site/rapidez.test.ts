import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { newGame } from "../modules/campaign/state.js";
import { loadWorld } from "../modules/campaign/world.js";
import { paths } from "../shared/paths.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { loadCatalog } from "./catalog.js";
import { createCurrentCases, interaction } from "./interact.js";
import { readsOf } from "./client/reads.js";
import type { PlayerRecord } from "./players.js";
import { createSite, type SiteRequest } from "./server.js";
import { stateVersion } from "./status.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };
const ID = "123456789012345678";
const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: ID, name: "Ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
const request = (url: string): SiteRequest => {
  const { pathname, searchParams } = new URL(url, "http://site");
  return { method: "GET", pathname, search: searchParams, cookies };
};
const record = (state: Partial<PlayerRecord["state"]> = {}): PlayerRecord => ({
  userId: ID,
  name: "Ash",
  female: false,
  guilds: ["111111111111111111"],
  updatedAt: Date.now(),
  state: { map: "MAP_CELADON_CITY", player: { x: 20, y: 20, facing: "down", elevation: 3 }, flags: newGame().flags, vars: {}, objectPerm: {}, ...state },
});

test("rapidez: contar passos não muda a versão do jogo; a história e a massagem pronta mudam", () => {
  const version = (vars: Record<string, number>, flags: string[] = []) => stateVersion(record({ vars, flags }));
  const before = version({ VAR_MAP_SCENE_PEWTER_CITY: 1 });
  for (const name of ["VAR_RENEWABLE_ITEM_STEP_COUNTER", "VAR_REPEL_STEP_COUNT", "VAR_RESORT_GOREGEOUS_STEP_COUNTER", "VAR_DEOXYS_INTERACTION_STEP_COUNTER"])
    for (const steps of [0, 1, 250]) assert.equal(version({ VAR_MAP_SCENE_PEWTER_CITY: 1, [name]: steps }), before, name);
  assert.notEqual(version({ VAR_MAP_SCENE_PEWTER_CITY: 2 }), before);
  assert.notEqual(version({ VAR_MAP_SCENE_PEWTER_CITY: 1 }, ["FLAG_BADGE01_GET"]), before);
  const massage = (steps: number) => version({ VAR_MASSAGE_COOLDOWN_STEP_COUNTER: steps });
  assert.equal(massage(1), massage(499));
  assert.notEqual(massage(499), massage(500), "com 500 passos a Daisy faz outra massagem");
});

test("rapidez: os contadores de fora da versão não decidem nada nos scripts do jogo", () => {
  for (const [label, commands] of Object.entries(loadWorld().scripts.scripts))
    for (const [op, name] of commands) if (/^VAR_(RENEWABLE_ITEM_STEP_COUNTER|REPEL_STEP_COUNT|RESORT_GOREGEOUS_STEP_COUNTER|DEOXYS_INTERACTION_STEP_COUNTER)$/.test(name ?? "")) assert.equal(op, "setvar", label);
});

test("rapidez: as situações guardadas são as mesmas de percorrer o script de novo, em qualquer ordem de jogos", async () => {
  const catalog = await loadCatalog();
  const cases = createCurrentCases(catalog, 2);
  const start = newGame();
  const games = [
    start,
    { ...start, flags: [...start.flags, "FLAG_BADGE01_GET", "FLAG_DEFEATED_BROCK", "FLAG_SYS_POKEDEX_GET", "FLAG_BEAT_RIVAL_IN_OAKS_LAB"], vars: { ...start.vars, VAR_MAP_SCENE_PEWTER_CITY: 1, VAR_MAP_SCENE_PALLET_TOWN_PROFESSOR_OAKS_LAB: 6 } },
    { ...start, flags: [], vars: { VAR_MAP_SCENE_VIRIDIAN_CITY_OLD_MAN: 2 } },
  ];
  const labels = [...new Set(Object.values(catalog.world.maps).flatMap((map) => map.objects.map((object) => object.script)))].filter((label) => label !== "0x0");
  assert.ok(labels.length > 500);
  for (const state of [...games, ...games])
    for (const label of labels) assert.deepEqual([...cases(label, state)], [...new Set(interaction(catalog, label, { state }).cases.map((entry) => JSON.stringify(entry.steps)))], label);
});

test("rapidez: o mapa baixa fora da página com a versão no endereço, e as imagens só mudam de endereço quando o desenho muda", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const get = (url: string) => site.handle(request(url));
  const read = async (url: string) => JSON.parse((await get(url)).body.toString());
  site.players.put([record()]);

  const page = (await get("/mapa")).body.toString();
  assert.ok(page.length < 50_000, "a casca do mapa não leva o mapa inteiro dentro: " + page.length);
  const url = /<link rel="preload" href="(\/api\/mapa\?v=[0-9a-f]{10})" as="fetch" crossorigin>/.exec(page)?.[1];
  assert.ok(url, "a casca já manda baixar o mapa");
  assert.ok(page.includes('"mapa":"' + url.split("=")[1] + '"'), "e o app pede o mesmo endereço");
  const map = await get(url);
  assert.equal(map.cache, "private, max-age=31536000, immutable");
  assert.ok(Object.keys(JSON.parse(map.body.toString()).views).length > 300);
  for (const old of ["/api/mapa", "/api/mapa?v=0000000000"]) assert.equal((await get(old)).cache, "private, no-store", old);
  assert.equal((await site.handle({ ...request(url), cookies: {} })).status, 401, "sem entrar continua fechado");

  // falar com alguém, vencer uma batalha ou andar: as pessoas mudam, as imagens do mapa não
  const ground = (await read("/api/eu")).mapa as string;
  const first = (await read("/api/eu/mapa")).jogo;
  assert.equal(first.chao, ground);
  site.players.put([record({ flags: [...newGame().flags, "FLAG_GOT_POTION_ON_ROUTE_1"], vars: { VAR_REPEL_STEP_COUNT: 9 } })]);
  const talked = (await read("/api/eu/mapa")).jogo;
  assert.notEqual(talked.versao, first.versao);
  assert.equal(talked.chao, ground);
  assert.equal((await read("/api/eu/atores?vista=kanto")).chao, ground, "o mapa pequeno fica sabendo junto com as pessoas");
  // com a Pokédex, o balcão do Poké Mart de Viridian abre (setmetatile do script de entrada): aí o desenho mudou
  site.players.put([record({ flags: [...newGame().flags, "FLAG_SYS_POKEDEX_GET"] })]);
  assert.notEqual((await read("/api/eu")).mapa, ground);

  // um bloco trocado no mapa em que está: endereço novo, e o antigo não fica guardado com o desenho novo
  site.players.put([record()]);
  assert.equal((await read("/api/eu")).mapa, ground, "voltou ao desenho de antes: o mesmo endereço");
  const place = site.maps.place("MAP_CELADON_CITY")!;
  const near = "/img/mapa/kanto/t/0/" + Math.floor((place.ox + 160) / 256) + "_" + Math.floor((place.oy + 160) / 256) + ".png";
  const before = await get(near + "?v=" + ground + "-x");
  assert.equal(before.cache, "private, max-age=86400");
  site.players.put([record({ session: { objects: {}, hidden: [], shown: [], tiles: { "10,10": { metatile: "METATILE_SeafoamIslands_CrackedIce", collision: 0 } } } })]);
  const changed = (await read("/api/eu")).mapa as string;
  assert.notEqual(changed, ground);
  assert.equal((await get(near + "?v=" + ground + "-x")).cache, "private, no-store");
  const after = await get(near + "?v=" + changed + "-x");
  assert.equal(after.cache, "private, max-age=86400");

  // onde nada mudou, o bloco é o mesmo de todo mundo (sem desenhar outra vez)
  const common = site.maps.views.find((view) => view.id === "kanto")!.tiles!;
  const mine = await site.maps.renderTiles(site.players.stateOf(site.players.get(ID)!));
  const pallet = site.maps.place("MAP_PALLET_TOWN")!;
  const far = [Math.floor(pallet.ox / 256), Math.floor(pallet.oy / 256)] as const;
  assert.equal(await mine.tile(0, ...far), await common.tile(0, ...far));
});

test("rapidez: a casca do mapa já pede o seu jogo e as primeiras imagens de onde você está, e a de fora do mapa não", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const get = (url: string) => site.handle(request(url));
  const page = async (url: string) => (await get(url)).body.toString();
  const images = (html: string) => [...html.matchAll(/<link rel="preload" href="([^"]+)" as="image"/g)].map((found) => found[1]!.replaceAll("&amp;", "&"));
  site.players.put([record()]);
  const ground = JSON.parse((await get("/api/eu")).body.toString()).mapa as string;
  const map = JSON.parse((await get("/api/mapa")).body.toString());

  const outside = await page("/mapa");
  assert.ok(outside.includes('<link rel="preload" href="/api/eu/mapa" as="fetch" crossorigin>'), "sem isso o mapa abria na cidade do começo e pulava para você");
  assert.ok(outside.includes('data-tela-cheia data-tela="mapa"'), "a tela cheia vale desde a primeira pintura");
  const level = map.views.kanto.tiles.levels.length - 1;
  assert.equal(images(outside)[0], "/img/mapa/kanto/t/" + level + "/0_0.png?v=" + ground + "-" + map.views.kanto.v, "o mesmo endereço que o mapa pede");
  for (const url of images(outside)) assert.equal((await get(url)).status, 200, url);
  assert.ok(outside.indexOf("site.js") < outside.indexOf('as="image"'), "o script vem antes das imagens");

  site.players.put([record({ map: "MAP_CELADON_CITY_POKEMON_CENTER_1F", player: { x: 7, y: 5, facing: "down", elevation: 3 } })]);
  const room = "MAP_CELADON_CITY_POKEMON_CENTER_1F";
  const inside = images(await page("/mapa"));
  assert.equal(inside.length, 1);
  assert.ok(inside[0]!.startsWith("/img/mapa/" + room + ".png?v=") && inside[0]!.endsWith("-" + map.views[room].v), inside[0]);
  assert.ok(images(await page("/mapa?local=MAP_PALLET_TOWN"))[0]!.startsWith("/img/mapa/kanto/t/"), "com um lugar no endereço, as imagens são as dele");

  const other = await page("/golpes");
  assert.ok(other.includes('data-tela="site"') && !images(other).length);
  assert.ok(!(await site.handle({ ...request("/entrar"), cookies: {} })).body.toString().includes("data-tela"), "a tela de entrar não tem a faixa de cima");
});

test("rapidez: o que o link adianta é uma leitura que existe, para cada tela do site", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  site.players.put([record()]);
  for (const href of ["/", "/pokedex", "/pokedex/pikachu", "/golpes", "/golpes/tackle", "/itens", "/itens/potion", "/npcs", "/ranking", "/ranking?aba=chat-week", "/jogadores", "/torneio", "/personagem", "/perfil/Ash"]) {
    const reads = readsOf(href);
    assert.ok(reads.length, href);
    for (const url of reads) assert.equal((await site.handle(request(url))).status, 200, href + " → " + url);
  }
  assert.deepEqual(readsOf("/comandos"), []);
});
