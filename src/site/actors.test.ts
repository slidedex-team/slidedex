import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { animPositions, collision, CUT_FRAME, CUT_TOTAL, frames, isCut, lPath, maskSpan, newState, pose, spriteFrame, tick, variantFrame, type Actor } from "./client/map/actors.js";
import { createSite } from "./server.js";

const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-teste", SITE_URL: "http://127.0.0.1:4417" };
const USER = "123456789012345678";
const hasAssets = existsSync(path.join(paths.assets, "overworld"));

/** Um sorteio repetível (o jogo usa Random(); aqui, sempre a mesma sequência). */
function seeded(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}

const actor = (over: Partial<Actor>): Actor => ({ id: "MAP_X:obj1", g: "boy", x: 160, y: 160, l: "down", w: 16, h: 32, n: 9, m: "FACE_DOWN", ...over });

test("blocos animados: o quadro de cada animação no tempo do tileset_anims.c", () => {
  // a água do General troca no quadro 1, 17, 33... (timer % 16 == 1) e tem 8 desenhos
  const water: [number, number, number] = [16, 1, 8];
  const at = (tick: number) => animPositions([water], (tick * 1000) / 59.7275 + 0.01)[0];
  assert.equal(at(1), 0);
  assert.equal(at(16), 0);
  assert.equal(at(17), 1);
  assert.equal(at(16 * 8 + 1), 0);
  // variante com duas animações: a primeira anda de 1 em 1, a segunda de length(primeira) em length(primeira)
  const anims: [number, number, number][] = [[8, 0, 8], [16, 1, 8], [16, 2, 5]];
  assert.equal(variantFrame([100, 2], anims, [3, 4, 2]), 102);
  assert.equal(variantFrame([100, 0, 2], anims, [3, 4, 2]), 100 + 3 + 2 * 8);
});

test("pessoas: o quadro da folha para cada lado, parado e andando", () => {
  assert.deepEqual(spriteFrame("down", 9), { index: 0, flip: false });
  assert.deepEqual(spriteFrame("up", 9), { index: 1, flip: false });
  assert.deepEqual(spriteFrame("right", 9), { index: 2, flip: true });
  assert.deepEqual(spriteFrame("left", 9, 2), { index: 8, flip: false });
  assert.deepEqual(spriteFrame("down", 1, 1), { index: 0, flip: false });
});

test("pessoas: quem só olha para um lado fica parado; quem olha em volta só vira", () => {
  const random = seeded(7);
  const still = newState(actor({ m: "FACE_LEFT", l: "left" }), 0);
  const looker = newState(actor({ m: "LOOK_AROUND" }), 0);
  const facings = new Set<string>();
  for (let now = 0; now < 60000; now += 50) {
    tick(still, now, () => false, random);
    tick(looker, now, () => false, random);
    facings.add(looker.facing);
    assert.equal(still.facing, "left");
    assert.deepEqual([looker.x, looker.y, still.x, still.y], [160, 160, 160, 160]);
  }
  assert.equal(facings.size, 4);
});

test("pessoas: quem anda sozinho fica na área do jogo e só pisa onde pode", () => {
  // área 2x1 em volta de (160,160); a coluna da direita é parede
  const span = maskSpan({ rx: 2, ry: 1 });
  let mask = "";
  for (let dy = -span.y; dy <= span.y; dy++) for (let dx = -span.x; dx <= span.x; dx++) mask += dx === 2 ? "0" : "1";
  const state = newState(actor({ m: "WANDER_AROUND", rx: 2, ry: 1, a: mask }), 0);
  const random = seeded(3);
  const seen = new Set<string>();
  for (let now = 0; now < 600000; now += 30) {
    tick(state, now, (x, y) => x === 128 && y === 144, random);
    seen.add(state.x + "," + state.y);
    assert.ok(Math.abs(state.x - 160) <= 32 && Math.abs(state.y - 160) <= 16, "saiu da área: " + state.x + "," + state.y);
    assert.notEqual(state.x, 192, "entrou na parede");
    assert.ok(!(state.x === 128 && state.y === 144), "pisou em outra pessoa");
  }
  assert.ok(seen.size >= 8, "andou pouco: " + seen.size);
  assert.equal(collision(state, 160 + 48, 160, () => false), "range");
});

// MovementType_WalkBackAndForth: vai até o fim da área para o primeiro lado, volta e, no lugar de origem, vira de novo
test("pessoas: a ida e volta (WALK_LEFT_AND_RIGHT) vira no fim da área e no lugar de origem", () => {
  const span = maskSpan({ rx: 2 });
  const mask = "1".repeat((span.x * 2 + 1) * (span.y * 2 + 1));
  const state = newState(actor({ m: "WALK_LEFT_AND_RIGHT", rx: 2, a: mask }), 0);
  const xs: number[] = [];
  for (let now = 0; now < 20000; now += 20) {
    tick(state, now, () => false);
    if (xs.at(-1) !== state.x) xs.push(state.x);
    assert.equal(state.y, 160);
  }
  assert.ok(Math.min(...xs) === 128 && Math.max(...xs) === 160, "foi de " + Math.min(...xs) + " a " + Math.max(...xs));
  assert.ok(xs.length > 6);
});

test("pessoas: quem mudou de lugar no jogo anda até o lugar novo, bloco a bloco", () => {
  const state = newState(actor({}), 0);
  state.path = lPath(state, { x: 208, y: 128 });
  assert.deepEqual(state.path.at(-1), { x: 208, y: 128 });
  assert.equal(state.path.length, 5);
  let now = 0;
  for (; now < 10000 && (state.path.length || state.step); now += 10) {
    tick(state, now, () => false, Math.random, false);
    const spot = pose(state, now);
    // nunca na diagonal: um eixo de cada vez
    assert.ok(spot.x === 208 || spot.y === 160 || spot.x % 16 === 0);
  }
  assert.deepEqual([state.x, state.y], [208, 128]);
  assert.ok(now <= frames(16) * 5 + 50);
});

test("pessoas: no fim do caminho da cena a pessoa vira para o lado em que o jogo a deixou e, FACE_<lado>, fica assim", () => {
  // o treinador que veio até você pela esquerda termina olhando para a esquerda (o lado que o jogo mandou), não para onde andou
  const state = newState(actor({ x: 160, y: 208, l: "left", m: "FACE_LEFT" }), 0);
  Object.assign(state, { x: 160, y: 160, facing: "down" });
  state.path = lPath(state, { x: 160, y: 208 });
  let now = 0;
  for (; now < 5000; now += 10) tick(state, now, () => false, seeded(3));
  assert.deepEqual([state.x, state.y, state.facing], [160, 208, "left"]);
  // quem olha em volta e muda de lugar sem andar não fica preso: o lado só é o do jogo ao chegar
  const looking = newState(actor({ m: "LOOK_AROUND" }), 0);
  looking.path = lPath(looking, { x: 192, y: 160 });
  tick(looking, 0, () => false, seeded(1));
  assert.equal(looking.facing, "right");
});

test("pessoas: a árvore que a viagem corta parte em 4 quadros (8 do GBA cada) e volta quando o boneco sai do mapa", () => {
  assert.equal(isCut(undefined, 5), false);
  // começa antes de o boneco pisar nela: quando ele chega, ela já partiu e sumiu
  assert.equal(isCut([10000], 10000 - CUT_TOTAL - 1), false);
  assert.equal(isCut([10000], 10000 - CUT_TOTAL), true);
  assert.equal(isCut([10000, 20000], 15000), true);
  assert.equal(isCut([10000, 20000], 20000), false, "saiu do mapa: no jogo ela está lá de novo (FLAG_TEMP)");
  const state = newState(actor({ g: "cut-tree", n: 4, parado: true, m: "FACE_DOWN" }), 0);
  assert.equal(pose(state, 0).frame, 0);
  state.cutAt = 1000;
  assert.equal(pose(state, 1000).frame, 0);
  assert.equal(pose(state, 1000 + CUT_FRAME * 2 + 1).frame, 2);
  assert.equal(pose(state, 1000 + CUT_FRAME * 10).frame, 3);
  state.cutAt = -1;
  assert.equal(pose(state, 0).frame, 3, "cortada antes de abrir o mapa: o último quadro (e invisível)");
});

test("mapa do site: as pessoas e os blocos animados de cada vista", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: USER, name: "ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  const get = async (pathname: string, search = "") => site.handle({ method: "GET", pathname, search: new URLSearchParams(search), cookies });
  const reply = await get("/api/eu/atores", "vista=kanto");
  assert.equal(reply.status, 200);
  const body = JSON.parse(reply.body.toString()) as { atores: Actor[]; mapas: Record<string, { acima: string }> };
  const lady = body.atores.find((entry) => entry.id === "MAP_PALLET_TOWN:LOCALID_PALLET_SIGN_LADY");
  assert.ok(lady, "a moça de Pallet Town");
  assert.equal(lady.m, "WANDER_AROUND");
  const span = maskSpan(lady);
  assert.equal(lady.a?.length, (span.x * 2 + 1) * (span.y * 2 + 1));
  assert.equal(lady.a?.[span.y * (span.x * 2 + 1) + span.x], "1", "o lugar dela é chão");
  assert.ok(body.atores.every((entry) => entry.m !== "INVISIBLE"));
  assert.ok(body.mapas.MAP_PALLET_TOWN?.acima);
  const map = JSON.parse((await get("/api/mapa")).body.toString()) as { animacao: { atlas: string; variants: number[][] }; views: Record<string, { anim?: number; v: string }> };
  assert.ok(map.animacao.variants.length > 50);
  assert.ok((map.views.kanto?.anim ?? 0) > 1000);
  const bin = await get("/img/mapa/kanto/anim.bin");
  assert.equal(bin.status, 200);
  const cells = new Int32Array(bin.body.buffer.slice(bin.body.byteOffset, bin.body.byteOffset + bin.body.byteLength));
  assert.equal(cells.length, map.views.kanto!.anim! * 3);
  assert.ok([...cells].every((value, index) => index % 3 !== 2 || value >> 1 < map.animacao.variants.length));
  assert.equal((await get("/img/folha/" + lady.g + ".png")).status, 200);
  assert.equal((await get(body.mapas.MAP_PALLET_TOWN!.acima.split("?")[0]!)).status, 200);
});

test("mapa do site: o treinador que te viu fica te encarando (FACE_<lado>) até você sair do mapa", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: USER, name: "ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  let at = Date.now();
  const sync = (session: object) =>
    site.handle({
      method: "POST",
      pathname: "/api/sincronizar",
      search: new URLSearchParams(),
      cookies: {},
      authorization: "Bearer token-teste",
      body: { players: [{ userId: USER, name: "ash", female: false, guilds: ["111111111111111111"], updatedAt: (at += 1000), state: { map: "MAP_ROUTE9", player: { x: 28, y: 7, facing: "left", elevation: 3 }, flags: [], vars: {}, visited: ["MAP_ROUTE9"], session } }] },
    });
  const camper = async () => {
    const reply = await site.handle({ method: "GET", pathname: "/api/eu/atores", search: new URLSearchParams("vista=kanto"), cookies });
    return (JSON.parse(reply.body.toString()) as { atores: Actor[] }).atores.find((entry) => entry.id === "MAP_ROUTE9:obj4")!;
  };
  await sync({ objects: {}, hidden: [], shown: [] });
  assert.equal((await camper()).m, "LOOK_AROUND");
  await sync({ objects: { obj4: { x: 27, y: 7, facing: "right" } }, hidden: [], shown: [], facing: ["obj4"] });
  const seen = await camper();
  assert.equal(seen.m, "FACE_RIGHT");
  assert.equal(seen.l, "right");
  assert.equal(seen.revanche, undefined);
  await sync({ objects: {}, hidden: [], shown: [], rematches: { obj4: 1 } });
  assert.equal((await camper()).revanche, true, "o VS Seeker achou revanche: o balão !! em cima dele");
});

test("mapa do site: os efeitos (.estado) e os lugares fechados pela moderação só para o próprio jogador", async () => {
  const site = await createSite({ env: ENV });
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: USER, name: "ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  const condition = { repel: { steps: 40, again: "repel", againLabel: "Repel" }, poisonNext: 2, party: [{ species: 25, name: "Pikachu", level: 9, hp: 5, maxHp: 30, status: "poison" }, { species: 999, name: "Hack", level: 1, hp: 1, maxHp: 1, status: "zumbi" }], daycare: [] };
  await site.handle({ method: "POST", pathname: "/api/sincronizar", search: new URLSearchParams(), cookies: {}, authorization: "Bearer token-teste", body: { players: [{ userId: USER, name: "ash", female: false, guilds: ["111111111111111111"], updatedAt: Date.now(), travel: { abilities: { moves: {}, rods: [], items: [] }, repels: [], channel: true, condition, closed: ["MAP_ROUTE2"] }, state: { map: "MAP_VIRIDIAN_CITY", player: { x: 10, y: 10, facing: "down", elevation: 3 }, flags: [], vars: {}, visited: ["MAP_VIRIDIAN_CITY"] } }] } });
  const reply = await site.handle({ method: "GET", pathname: "/api/eu/mapa", search: new URLSearchParams(), cookies });
  const jogo = JSON.parse(reply.body.toString()).jogo;
  assert.deepEqual(jogo.fechados, ["MAP_ROUTE2"]);
  assert.equal(jogo.condicao.repel.steps, 40);
  assert.equal(jogo.condicao.party[0].slug, "pikachu");
  assert.equal(jogo.condicao.party[1].status, null, "status que não existe no jogo não passa");
});

test("mapa do site: a cena (o Oak indo até você), a árvore que a viagem corta e o mapa visto pelo jogo de outro", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const guild = "111111111111111111";
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: USER, name: "ash", avatar: null, guilds: [guild] }).split(";")[0]);
  const get = async (pathname: string, search = "") => site.handle({ method: "GET", pathname, search: new URLSearchParams(search), cookies });
  const now = Date.now();
  const oak = { n: 2, map: "MAP_PALLET_TOWN", id: "LOCALID_PALLET_PROF_OAK", path: [[12, 2], [12, 3], [11, 3]], facing: "left" };
  const gary = {
    userId: "223456789012345678",
    name: "gary",
    female: false,
    guilds: [guild],
    updatedAt: now,
    travel: { abilities: { moves: { cut: "Bulbasaur" }, rods: [], items: [] }, repels: [], channel: true },
    state: {
      map: "MAP_VERMILION_CITY",
      player: { x: 15, y: 20, facing: "down", elevation: 3 },
      flags: ["FLAG_WORLD_MAP_VERMILION_CITY", "FLAG_SYS_B_DASH", "FLAG_HIDE_OAK_IN_PALLET_TOWN"],
      vars: { VAR_MAP_SCENE_PALLET_TOWN_OAK: 3 },
      visited: ["MAP_VERMILION_CITY"],
      journey: { key: "p:VERMILION_CITY:14:26", label: "Ginásio", map: "MAP_VERMILION_CITY", x: 14, y: 26, channelId: "c", guildId: guild, clock: now, until: now + 600000, steps: 0, startedAt: now },
      session: { objects: {}, hidden: [], shown: [], moves: [{ ...oak, n: 1, path: [[10, 8], [10, 7]], facing: "up" }, oak] },
    },
  };
  const stranger = { ...gary, userId: "323456789012345678", name: "estranho", guilds: ["999999999999999999"], travel: undefined, state: { ...gary.state, journey: undefined, session: undefined } };
  const sync = await site.handle({ method: "POST", pathname: "/api/sincronizar", search: new URLSearchParams(), cookies: {}, authorization: "Bearer token-teste", body: { players: [gary, stranger] } });
  assert.equal(sync.status, 200);
  const list = JSON.parse((await get("/api/jogadores")).body.toString()) as { jogadores: { id: string; nome?: string }[] };
  const garyId = list.jogadores.find((entry) => entry.nome === "gary")!.id;
  const strangerId = list.jogadores.find((entry) => entry.nome === undefined)!.id;
  assert.ok(garyId && strangerId && garyId !== strangerId);
  // quem não divide servidor: nem o mapa nem as pessoas
  assert.equal((await get("/api/eu/mapa", "de=" + strangerId)).status, 403);
  assert.equal((await get("/api/eu/atores", "vista=kanto&de=" + strangerId)).status, 403);
  assert.equal((await get("/img/mapa/kanto/t/0/0_0.png", "v=x&de=" + strangerId)).status, 404);
  const map = JSON.parse((await get("/api/eu/mapa", "de=" + garyId)).body.toString()) as { de: { nome: string }; jogo: { mapa: string } };
  assert.equal(map.de.nome, "gary");
  assert.equal(map.jogo.mapa, "MAP_VERMILION_CITY");
  const actors = JSON.parse((await get("/api/eu/atores", "vista=kanto&de=" + garyId)).body.toString()) as { atores: Actor[] };
  const walker = actors.atores.find((entry) => entry.id === "MAP_PALLET_TOWN:LOCALID_PALLET_PROF_OAK");
  assert.ok(walker, "o Oak que andou na cena aparece, mesmo sumido no fim dela");
  assert.equal(walker.sai, true);
  assert.equal(walker.cena?.n, 2);
  assert.equal(walker.cena?.p.length, 5, "as duas cenas emendadas: (10,8) (10,7) e (12,2) (12,3) (11,3)");
  assert.deepEqual([walker.x, walker.y], walker.cena!.p.at(-1));
  const tree = actors.atores.find((entry) => entry.g === "cut-tree" && entry.id.startsWith("MAP_VERMILION_CITY:"));
  assert.ok(tree?.corte, "a árvore do Ginásio some quando o boneco chega nela");
  assert.ok(tree.corte[0] > now && tree.corte[0] < now + 600000 && tree.corte[1] === undefined);
  // o seu mapa (sem jogo) não tem a cena nem o corte do outro
  const own = JSON.parse((await get("/api/eu/atores", "vista=kanto")).body.toString()) as { atores: Actor[] };
  assert.ok(own.atores.every((entry) => !entry.cena && !entry.corte && !entry.sai));
});

test("mapa do site: a árvore da divisa (Cerulean e Route 9 no mesmo bloco) é cortada dos dois lados", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: USER, name: "ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  const now = Date.now();
  let at = now;
  const sync = (state: object) =>
    site.handle({
      method: "POST",
      pathname: "/api/sincronizar",
      search: new URLSearchParams(),
      cookies: {},
      authorization: "Bearer token-teste",
      body: { players: [{ userId: USER, name: "ash", female: false, guilds: ["111111111111111111"], updatedAt: (at += 1000), travel: { abilities: { moves: { cut: "Bulbasaur" }, rods: [], items: [] }, repels: [], channel: true }, state: { map: "MAP_ROUTE9", player: { x: 0, y: 8, facing: "right", elevation: 3 }, flags: [], vars: {}, visited: ["MAP_ROUTE9"], ...state } }] },
    });
  const trees = async () => {
    const reply = await site.handle({ method: "GET", pathname: "/api/eu/atores", search: new URLSearchParams("vista=kanto"), cookies });
    const all = (JSON.parse(reply.body.toString()) as { atores: Actor[] }).atores;
    const route = all.find((entry) => entry.id === "MAP_ROUTE9:LOCALID_ROUTE9_CUT_TREE");
    return { route, copies: all.filter((entry) => entry.g === "cut-tree" && route && entry.id !== route.id && entry.x === route.x && entry.y === route.y) };
  };
  await sync({ session: { objects: {}, hidden: [], shown: [] } });
  const before = await trees();
  assert.ok(before.route && before.copies.length, "a Route 9 e o mapa vizinho têm a mesma árvore no mesmo bloco");
  // a viagem passa por ela: as duas partem juntas
  await sync({ journey: { key: "p:MAP_ROUTE9:8:8", label: "x", map: "MAP_ROUTE9", x: 8, y: 8, channelId: "c", guildId: null, clock: now, until: now + 60000, steps: 0, startedAt: now }, session: { objects: {}, hidden: [], shown: [] } });
  const walking = await trees();
  assert.ok(walking.route?.corte);
  for (const copy of walking.copies) assert.deepEqual(copy.corte, walking.route!.corte);
  // já cortada (na Route 9): a cópia também não aparece, e o marcador dela some
  await sync({ session: { objects: {}, hidden: ["LOCALID_ROUTE9_CUT_TREE"], shown: [] } });
  const after = await trees();
  assert.equal(after.route, undefined);
  const all = (JSON.parse((await site.handle({ method: "GET", pathname: "/api/eu/atores", search: new URLSearchParams("vista=kanto"), cookies })).body.toString()) as { atores: Actor[] }).atores;
  assert.ok(!all.some((entry) => entry.g === "cut-tree" && entry.x === before.route!.x && entry.y === before.route!.y));
  const map = JSON.parse((await site.handle({ method: "GET", pathname: "/api/eu/mapa", search: new URLSearchParams(), cookies })).body.toString()) as { jogo: { objetos: Record<string, { visible: boolean }> } };
  for (const copy of before.copies) assert.equal(map.jogo.objetos[copy.id]?.visible, false, copy.id);
});
