import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { cameraFor, composeOverworld, DARK_RADIUS } from "../modules/campaign/render.js";
import { DARK_SIGHT, objectVisible, snapshot } from "../modules/campaign/script.js";
import { newGame, type CampaignState } from "../modules/campaign/state.js";
import { loadWorld } from "../modules/campaign/world.js";
import { sitePlayer } from "../modules/site/SiteSync.js";
import type { CampaignRow } from "../db/schema.js";
import { decodeRgba } from "../modules/battle-render/image.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { darkBands, litPixels, seenInDark } from "./client/map/dark.js";
import { parsePlayers, PlayerStore, type PlayerRecord } from "./players.js";
import { createSite, type SiteRequest } from "./server.js";
import { darknessOf, stateVersion } from "./status.js";
import { storyState } from "./story.js";
import { hideTrail } from "./travel.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };
const request = (pathname: string, extra: Partial<SiteRequest> = {}): SiteRequest => ({ method: "GET", pathname, search: new URLSearchParams(), cookies: {}, ...extra });
const ROCK = "MAP_ROCK_TUNNEL_1F";
const FLASH = "FLAG_SYS_FLASH_ACTIVE";
const at = (map: string, x: number, y: number, flags: string[] = []): CampaignState => ({ ...newGame(), map, player: { x, y, facing: "right", elevation: 3 }, flags });
const record = (state: Partial<PlayerRecord["state"]>, updatedAt = Date.now()): PlayerRecord => ({
  userId: "123456789012345678",
  name: "Ash",
  female: false,
  guilds: [],
  updatedAt,
  state: { map: ROCK, player: { x: 36, y: 4, facing: "right", elevation: 3 }, flags: [], vars: {}, objectPerm: {}, ...state },
});

test("escuridão: o círculo do site é o do bot, pixel a pixel (render.ts darken), e com Flash não tem escuridão", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const world = loadWorld();
  const dark = snapshot({ world, state: at(ROCK, 36, 4) }, "");
  assert.equal(dark.dark, true);
  assert.equal(snapshot({ world, state: at(ROCK, 36, 4, [FLASH]) }, "").dark, undefined);
  const camera = await cameraFor(world, dark);
  const canvas = await composeOverworld(world, dark, camera, { female: false });
  const lit = litPixels(DARK_RADIUS);
  const size = 2 * DARK_RADIUS + 1;
  const left = 36 * 16 + 8 - camera.originX - DARK_RADIUS;
  const top = 4 * 16 + 8 - camera.originY - DARK_RADIUS;
  let litCount = 0;
  let litShown = 0;
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const i = (y * canvas.width + x) * 4;
      const black = canvas.data[i] === 0 && canvas.data[i + 1] === 0 && canvas.data[i + 2] === 0;
      const inside = x >= left && x < left + size && y >= top && y < top + size && lit[(y - top) * size + (x - left)] === 1;
      if (!inside) assert.ok(black, "fora do círculo o bot pinta de preto: " + x + "," + y);
      else {
        litCount++;
        if (!black) litShown++;
      }
    }
  }
  assert.ok(litShown / litCount > 0.9, "dentro do círculo aparece o mapa");
});

test("escuridão: as faixas e o círculo cobrem a vista sem sobrar nem sobrepor, também na beirada", () => {
  const area = (rects: { w: number; h: number }[]) => rects.reduce((sum, rect) => sum + rect.w * rect.h, 0);
  const size = 2 * DARK_RADIUS + 1;
  assert.equal(area(darkBands(768, 640, 584, 72, DARK_RADIUS)) + size * size, 768 * 640);
  // no canto (o jogador encostado na parede de cima à esquerda) o quadrado sai da vista: as faixas não ficam negativas
  const corner = darkBands(768, 640, 8, 8, DARK_RADIUS);
  for (const band of corner) assert.ok(band.x >= 0 && band.y >= 0 && band.w > 0 && band.h > 0);
  const visible = (8 + DARK_RADIUS + 1) ** 2;
  assert.equal(area(corner) + visible, 768 * 640);
});

test("escuridão: só aparece o que está a até DARK_SIGHT blocos andando do jogador, como o menu do bot (service.ts visibleRoutes)", () => {
  const player = { x: 36 * 16, y: 4 * 16 };
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const rect = { x: player.x + dx * 16, y: player.y + dy * 16, w: 16, h: 16 };
      assert.equal(seenInDark(rect, player, DARK_SIGHT), Math.abs(dx) + Math.abs(dy) <= DARK_SIGHT, dx + "," + dy);
    }
  }
  // uma porta larga conta pelo bloco dela mais perto
  assert.equal(seenInDark({ x: player.x - 5 * 16, y: player.y + 16, w: 6 * 16, h: 16 }, player, DARK_SIGHT), true);
  assert.equal(seenInDark({ x: player.x - 5 * 16, y: player.y + 3 * 16, w: 6 * 16, h: 16 }, player, DARK_SIGHT), false);
});

test("escuridão: o site sabe quando a caverna está escura pelo save (isDark do bot)", () => {
  const world = loadWorld();
  assert.deepEqual(darknessOf(world, record({})), { raio: DARK_RADIUS, alcance: DARK_SIGHT });
  assert.deepEqual(darknessOf(world, record({ map: "MAP_ROCK_TUNNEL_B1F" })), { raio: DARK_RADIUS, alcance: DARK_SIGHT });
  assert.equal(darknessOf(world, record({ flags: [FLASH] })), undefined);
  assert.equal(darknessOf(world, record({ map: "MAP_MT_MOON_1F" })), undefined);
});

test("cena do mapa: o bot manda o que o removeobject, o Strength e o setmetatile mudaram, e o site guarda só o que confere", () => {
  const state = { ...at(ROCK, 36, 4), session: { objects: { obj3: { x: 5, y: 6, facing: "down" as const } }, hidden: ["obj8"], shown: [], tiles: { "9,11": { metatile: "METATILE_SilphCo_Floor", collision: 0 } }, revealed: [2], monPic: { species: 1, x: 0, y: 0 } } };
  const sent = sitePlayer({ userId: "123456789012345678", state, updatedAt: new Date() } as unknown as CampaignRow, false);
  assert.deepEqual(sent.state.session, { objects: { obj3: { x: 5, y: 6, facing: "down" } }, hidden: ["obj8"], shown: [], tiles: { "9,11": { metatile: "METATILE_SilphCo_Floor", collision: 0 } }, revealed: [2] });
  // a cena como o jogo carrega o mapa não vai
  assert.equal(sitePlayer({ userId: "123456789012345678", state: at(ROCK, 1, 1), updatedAt: new Date() } as unknown as CampaignRow, false).state.session, undefined);
  const [parsed] = parsePlayers({ players: [{ ...sent, state: { ...sent.state, session: { ...sent.state.session, objects: { ok: { x: 1, y: 2, facing: "up" }, ruim: { x: "a", y: 1 } }, hidden: ["obj8", 3], tiles: { "1,1": { metatile: "<script>", collision: 1 }, "2,2": { metatile: "METATILE_Cave_RockBarrier_Top", collision: 1 } } } } }] });
  assert.deepEqual(parsed!.state.session, { objects: { ok: { x: 1, y: 2, facing: "up" } }, hidden: ["obj8"], shown: [], tiles: { "2,2": { metatile: "METATILE_Cave_RockBarrier_Top", collision: 1 } }, revealed: [2] });
  const stored = new PlayerStore(undefined).stateOf(parsed!);
  assert.deepEqual(stored.session.hidden, ["obj8"]);
  // a cena muda a versão da imagem (endereço novo: nada do desenho velho fica no cache)
  assert.notEqual(stateVersion(record({})), stateVersion(record({ session: { objects: {}, hidden: ["obj8"], shown: [] } })));
});

test("história de cada mapa: a cena só vale no mapa em que o jogador está e os outros rodam os scripts de entrada do bot", async () => {
  const world = loadWorld();
  const state = { ...at(ROCK, 36, 4), session: { objects: {}, hidden: ["obj1"], shown: [] } };
  const here = await storyState(world, state, ROCK);
  assert.equal(here, state);
  const rock = world.maps[ROCK]!.objects.find((object) => object.id === "obj1")!;
  assert.equal(objectVisible(here, rock), false);
  // o "obj1" escondido no Rock Tunnel não some do Mt. Moon (antes a cena vazava para todos os mapas)
  const moon = await storyState(world, state, "MAP_MT_MOON_1F");
  assert.equal(objectVisible(moon, world.maps.MAP_MT_MOON_1F!.objects.find((object) => object.id === "obj1")!), true);
  // Silph Co 3F (SilphCo_3F_OnLoad): sem o cartão nas portas, as duas barreiras fecham; com a primeira aberta, só a segunda
  const closed = await storyState(world, state, "MAP_SILPH_CO_3F");
  assert.equal(Object.keys(closed.session.tiles ?? {}).length, 12);
  const one = await storyState(world, { ...state, flags: ["FLAG_SILPH_3F_DOOR_1"] }, "MAP_SILPH_CO_3F");
  assert.deepEqual(Object.keys(one.session.tiles ?? {}).sort(), Object.keys(closed.session.tiles!).filter((key) => Number(key.split(",")[0]) >= 20).sort());
  // Victory Road 1F: a barreira de pedra some quando a pedra cai no interruptor (VAR_MAP_SCENE_VICTORY_ROAD_1F = 100)
  assert.ok(Object.keys((await storyState(world, state, "MAP_VICTORY_ROAD_1F")).session.tiles ?? {}).length > 0);
  assert.equal((await storyState(world, { ...state, vars: { VAR_MAP_SCENE_VICTORY_ROAD_1F: 100 } }, "MAP_VICTORY_ROAD_1F")).session.tiles, undefined);
  // o save não muda
  assert.equal(state.map, ROCK);
  assert.deepEqual(state.session.hidden, ["obj1"]);
});

test("site: Meu jogo no Rock Tunnel escuro, a cena do mapa e as portas do Silph Co como o bot", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const get = (url: string, extra: Partial<SiteRequest> = {}) => site.handle(request(url, extra));
  const login = (id: string, name: string) => parseCookies(sessionCookie(authConfig(ENV)!, { id, name, avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  const cookies = login("123456789012345678", "Ash");
  // quem é do servidor e ainda não joga: o mapa dele é o do começo do jogo
  const visitor = login("100000000000000099", "Visita");
  const sync = async (state: Partial<PlayerRecord["state"]>, when: number) => assert.equal((await get("/api/sincronizar", { method: "POST", authorization: "Bearer token-de-teste", body: { players: [{ ...record(state, when), guilds: ["111111111111111111"] }] } })).status, 200);
  const mine = async () => JSON.parse((await get("/api/eu/mapa", { cookies })).body.toString()).jogo;
  const pixels = async (body: unknown) => decodeRgba(body as Buffer);
  const allBlack = (image: { data: Uint8Array }) => {
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i] || image.data[i + 1] || image.data[i + 2]) return false;
    return true;
  };
  const world = site.catalog.world;
  const ballId = world.maps[ROCK]!.objects.find((object) => object.x === 37 && object.y === 5)!.id;
  const t = Date.now();

  await sync({}, t);
  let me = await mine();
  assert.deepEqual(me.escuro, { raio: DARK_RADIUS, alcance: DARK_SIGHT });
  assert.deepEqual(me.voce, { view: ROCK, x: 36 * 16, y: 4 * 16 });
  assert.equal(me.objetos[ROCK + ":" + ballId].visible, true);
  const before = me.versao;
  // sem login, nenhuma imagem de mapa; os endereços de antes (públicos, com a caverna clara) não existem mais
  assert.equal((await get("/img/mapa/" + ROCK + ".png")).status, 401);
  assert.equal((await get("/img/map/" + ROCK + ".png", { cookies })).status, 404);
  assert.equal((await get("/img/meu-mapa/" + ROCK + ".png", { cookies })).status, 404);
  const silphPublic = (await get("/img/mapa/MAP_SILPH_CO_3F.png", { cookies: visitor })).body;
  const silphMine = await get("/img/mapa/MAP_SILPH_CO_3F.png", { cookies });
  assert.equal(silphMine.status, 200);
  assert.equal(silphMine.cache, "private, max-age=86400");
  assert.notDeepEqual(silphMine.body, silphPublic, "sem o cartão as portas do Silph Co ficam trancadas");

  // o Rock Tunnel sem Flash: a imagem da caverna é preta para todo mundo, até para quem está nela (como no bot)
  const rockMine = await pixels((await get("/img/mapa/" + ROCK + ".png", { cookies })).body);
  assert.ok(allBlack(rockMine), "o Ash sem Flash: preto fora do círculo (o círculo vem à parte)");
  assert.ok(allBlack(await pixels((await get("/img/mapa/" + ROCK + ".png", { cookies: visitor })).body)), "quem não está na caverna: preto");
  // os marcadores: nada no /api/mapa de todos; o Ash recebe só o que está a até DARK_SIGHT blocos dele
  assert.equal((await get("/api/mapa")).status, 401);
  const data = JSON.parse((await get("/api/mapa", { cookies: visitor })).body.toString());
  assert.deepEqual([data.views[ROCK].markers, data.views[ROCK].escura], [[], true]);
  const all = site.maps.views.find((view) => view.id === ROCK)!.markers;
  const place = site.maps.place(ROCK)!;
  assert.ok(me.marcadores[ROCK].length > 0 && me.marcadores[ROCK].length < all.length, "só uma parte dos marcadores");
  for (const marker of me.marcadores[ROCK]) assert.ok(seenInDark(marker, { x: place.ox + 36 * 16, y: place.oy + 4 * 16 }, DARK_SIGHT), "longe do Ash: " + marker.label);
  assert.equal(JSON.parse((await get("/api/eu/mapa", { cookies: visitor })).body.toString()).jogo, null);
  // o círculo aceso: o mesmo de render.ts (DARK_RADIUS), transparente fora dele, para quem quer que veja
  const players = JSON.parse((await get("/api/jogadores", { cookies: visitor })).body.toString()).jogadores;
  const ash = players[0];
  assert.equal(ash.view, ROCK);
  assert.deepEqual([ash.luz.x, ash.luz.y, ash.luz.raio], [place.ox + 36 * 16 + 8 - DARK_RADIUS, place.oy + 4 * 16 + 8 - DARK_RADIUS, DARK_RADIUS]);
  assert.equal(JSON.parse((await get("/api/jogadores", { cookies })).body.toString()).jogadores[0].luz.src, ash.luz.src, "sem Flash o próprio Ash também só tem o círculo");
  assert.equal((await get(ash.luz.src.split("?")[0], { cookies: {} })).status, 401);
  const light = await get(ash.luz.src.split("?")[0], { cookies: visitor });
  assert.equal(light.cache, "private, max-age=86400");
  const circle = await pixels(light.body);
  const size = 2 * DARK_RADIUS + 1;
  assert.deepEqual([circle.width, circle.height], [size, size]);
  const lit = litPixels(DARK_RADIUS);
  let shown = 0;
  for (let i = 0; i < lit.length; i++) {
    if (!lit[i]) assert.equal(circle.data[i * 4 + 3], 0, "fora do círculo não aparece nada");
    else if (circle.data[i * 4 + 3] === 255 && (circle.data[i * 4] || circle.data[i * 4 + 1] || circle.data[i * 4 + 2])) shown++;
  }
  assert.ok(shown > lit.filter(Boolean).length * 0.9, "dentro do círculo, o chão da caverna");

  // usou Flash e pegou o item na frente (a cena: removeobject): acende e o item some, com versão nova
  await sync({ flags: [FLASH], session: { objects: {}, hidden: [ballId], shown: [] } }, t + 1);
  me = await mine();
  assert.equal(me.escuro, undefined);
  assert.equal(me.objetos[ROCK + ":" + ballId].visible, false);
  assert.notEqual(me.versao, before);
  // com Flash o Ash vê a caverna toda (e todos os marcadores); para os outros continua preta, só com o círculo dele
  assert.ok(!allBlack(await pixels((await get("/img/mapa/" + ROCK + ".png", { cookies })).body)));
  assert.equal(me.marcadores[ROCK].length, all.length);
  assert.ok(allBlack(await pixels((await get("/img/mapa/" + ROCK + ".png", { cookies: visitor })).body)));
  const withFlash = JSON.parse((await get("/api/jogadores", { cookies: visitor })).body.toString()).jogadores[0];
  assert.ok(withFlash.luz, "mesmo com Flash, os outros veem só o círculo");
  assert.equal(JSON.parse((await get("/api/jogadores", { cookies })).body.toString()).jogadores[0].luz, undefined, "o próprio Ash, com Flash, vê tudo");

  // as duas portas do 3º andar abertas com o cartão: igual ao mapa de todos
  await sync({ map: "MAP_ROUTE1", player: { x: 12, y: 30, facing: "up", elevation: 3 }, flags: ["FLAG_SILPH_3F_DOOR_1", "FLAG_SILPH_3F_DOOR_2"] }, t + 2);
  assert.deepEqual((await get("/img/mapa/MAP_SILPH_CO_3F.png", { cookies })).body, silphPublic);
  // saiu da caverna: ela fica preta para ele também, e o círculo some
  assert.ok(allBlack(await pixels((await get("/img/mapa/" + ROCK + ".png", { cookies })).body)));
  assert.equal(JSON.parse((await get("/api/jogadores", { cookies: visitor })).body.toString()).jogadores[0].luz, undefined);
  assert.equal((await mine()).marcadores?.[ROCK], undefined);
});

test("escuridão: o caminho da viagem não entra desenhado na caverna escura (só quem está nela com Flash vê)", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const points = [{ v: "kanto", x: 0, y: 0, t: 0 }, { v: ROCK, x: 1, y: 1, t: 1 }, { v: ROCK, x: 2, y: 2, t: 2 }, { v: "kanto", x: 9, y: 9, t: 3 }, { v: "kanto", x: 10, y: 9, t: 4 }];
  assert.deepEqual(hideTrail(points, (point) => point.v === ROCK), [points[0], { ...points[3], g: 1 }, points[4]], "a linha quebra onde estava a caverna");
  assert.deepEqual(hideTrail(points.slice(1), (point) => point.v === ROCK), points.slice(3), "começando dentro, não tem o que quebrar");

  const site = await createSite({ env: ENV });
  const get = (url: string, extra: Partial<SiteRequest> = {}) => site.handle(request(url, extra));
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: "123456789012345678", name: "Ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  const flags = ["FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_LAVENDER_TOWN", "FLAG_BADGE01_GET", "FLAG_BADGE02_GET"];
  const travel = { abilities: { moves: { flash: "Pikachu", cut: "Pikachu" }, rods: [], items: [] }, repels: [], channel: true };
  const ash = { ...record({ map: "MAP_ROUTE10", player: { x: 11, y: 21, facing: "down", elevation: 3 }, flags, visited: ["MAP_ROUTE10", "MAP_LAVENDER_TOWN", ROCK] } as Partial<PlayerRecord["state"]>), guilds: ["111111111111111111"], travel };
  assert.equal((await get("/api/sincronizar", { method: "POST", authorization: "Bearer token-de-teste", body: { players: [ash] } })).status, 200);
  const plan = JSON.parse((await get("/api/eu/viagem", { cookies, search: new URLSearchParams({ lugar: "h:LAVENDER_TOWN" }) })).body.toString()).plano;
  assert.ok(plan.nomes.includes("Rock Tunnel"), "o caminho de Route 10 a Lavender passa pelo Rock Tunnel");
  for (const rota of plan.rotas) {
    assert.ok(rota.caminho.every((point: { v: string }) => !point.v.startsWith("MAP_ROCK_TUNNEL")), "nenhum ponto dentro da caverna");
    assert.ok(rota.caminho.some((point: { g?: number }) => point.g === 1), "a linha quebra na saída");
    for (const trainer of rota.previa.treinadores) if (trainer.lugar.startsWith("Rock Tunnel")) assert.equal(trainer.ponto, null, "o treinador da caverna não vira ponto no mapa");
  }
});

test("história: a cópia de cada mapa divide com o save o que o mapa não mudou, e o save não muda", async () => {
  const world = loadWorld();
  const state = at("MAP_PALLET_TOWN", 6, 8, [...newGame().flags, "FLAG_BADGE01_GET", "FLAG_TEMP_2"]);
  const before = structuredClone(state);
  const plain = { ...state, flags: state.flags.filter((flag) => flag !== "FLAG_TEMP_2") };
  const [route, again] = [await storyState(world, plain, "MAP_ROUTE1"), await storyState(world, state, "MAP_ROUTE1")];
  assert.equal(route.flags, plain.flags);
  assert.equal(route.vars, plain.vars);
  assert.equal(route.map, "MAP_ROUTE1");
  assert.deepEqual(again.flags, plain.flags, "a flag temporária zera na entrada");
  assert.deepEqual(state, before);
});
