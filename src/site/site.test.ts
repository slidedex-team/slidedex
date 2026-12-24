import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { authConfig, parseCookies, readSession, sessionCookie } from "./auth.js";
import { buildCss, candidates } from "./bundle.js";
import { esc, html } from "./html.js";
import { interaction } from "./interact.js";
import { parsePlayers } from "./players.js";
import { DEFAULT_LOOK, DEFAULT_RED_LOOK, encodeLook, encodeRedLook, withPiece, withRedPiece } from "../modules/look/catalog.js";
import { createSite, type SiteRequest } from "./server.js";
import { START_VERSION } from "./status.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };

/** Quem entrou com o Discord (o site só abre com login): sem jogo e sem servidor em comum com ninguém do teste. */
const VISITOR = parseCookies(sessionCookie(authConfig(ENV)!, { id: "100000000000000099", name: "Visita", avatar: null, guilds: ["999999999999999999"] }).split(";")[0]);
const request = (pathname: string, extra: Partial<SiteRequest> = {}): SiteRequest => ({ method: "GET", pathname, search: new URLSearchParams(), cookies: VISITOR, ...extra });
/** Os dados que a casca da página leva para o React (o JSON do <script id="boot">). */
const bootOf = (page: string) => JSON.parse(/<script type="application\/json" id="boot">(.*?)<\/script>/s.exec(page)![1]!) as { config: { look: string; img: string }; dados: Record<string, { status: number; body: any }> };

test("html escapa o que vem de fora e não escapa trechos prontos", () => {
  assert.equal(esc(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(html`<b>${"<i>"}</b>${html`<i>ok</i>`}`.value, "<b>&lt;i&gt;</b><i>ok</i>");
});

test("site: os textos ensinam os comandos com o ponto (.cadastro), nunca com barra", () => {
  const client = path.join(paths.root, "src", "site", "client");
  const wrong = readdirSync(client, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file))
    .flatMap((file) => [...readFileSync(path.join(client, file), "utf8").matchAll(/(?:use|digite|mande|comando) \/[a-z]+/gi)].map((match) => file + ": " + match[0]));
  assert.deepEqual(wrong, []);
});

test("site: o CSS do Tailwind sai com as classes que as telas usam, o tema escuro e a arte em pixels nítidos", async () => {
  const css = await buildCss({ minify: false });
  const found = new Set(candidates());
  for (const name of ["pixel-2", "bg-raised", "md:grid-cols-[240px_minmax(0,1fr)]", "aria-[current=page]:text-red", "sm:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]"]) assert.ok(found.has(name), "candidata: " + name);
  for (const rule of [".pixel-2", ".bg-raised", ".md\\:grid-cols-\\[240px_minmax\\(0\\,1fr\\)\\]", ".skel", ".spinner", ".mapx", ".look-walk"]) assert.ok(css.includes(rule), "regra: " + rule);
  assert.match(css, /\[data-theme="dark"\]/);
  assert.match(css, /image-rendering: pixelated/);
  assert.match(css, /@media \(width >= 48rem\)/);
});

test("sessão: cookie assinado volta o mesmo usuário e recusa cookie alterado", () => {
  const config = authConfig(ENV)!;
  const header = sessionCookie(config, { id: "123456789012345678", name: "Ash", avatar: null });
  const cookies = parseCookies(header.split(";")[0]);
  assert.deepEqual(readSession(config, cookies), { id: "123456789012345678", name: "Ash", avatar: null });
  const [payload, signature] = cookies.sd_sessao!.split(".");
  assert.equal(readSession(config, { sd_sessao: payload + "x." + signature }), undefined);
  assert.equal(readSession(undefined, cookies), undefined);
});

test("site: páginas, imagens, mapa, situações dos personagens e progresso de quem entrou", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const get = (url: string, extra: Partial<SiteRequest> = {}) => site.handle(request(url, extra));
  for (const url of ["/", "/mapa", "/pokedex", "/pokedex/pikachu", "/pokedex/25", "/golpes", "/golpes/thunderbolt", "/itens", "/itens/potion", "/itens/tm24", "/tutorial", "/comandos"]) {
    const reply = await get(url);
    assert.equal(reply.status, 200, url);
    assert.match(reply.type, /text\/html/);
  }
  assert.equal((await get("/nada")).status, 404);
  // as telas leem a API em JSON (a mesma que vai dentro da casca)
  const read = async (url: string) => JSON.parse((await get(url)).body.toString());
  assert.equal((await read("/api/pokemon/25")).nome, "Pikachu");
  assert.equal((await read("/api/golpes/thunderbolt")).nome, "Thunderbolt");
  const tm24 = await read("/api/itens/tm24");
  assert.equal(tm24.golpe.slug, "thunderbolt");
  assert.equal(tm24.golpeInfo.slug, "thunderbolt");
  for (const url of ["/api/pokemon/nada", "/api/golpes/nada", "/api/itens/nada"]) assert.equal((await get(url)).status, 404, url);
  assert.equal(bootOf((await get("/pokedex/pikachu")).body.toString()).dados["/api/pokemon/pikachu"]!.body.nome, "Pikachu");
  assert.equal((await get("/img/pokemon/..%2f..%2fpackage.json/front.png")).status, 404);
  for (const url of ["/img/mapa/kanto/t/3/0_0.png", "/img/mapa/kanto/t/0/0_0.png", "/img/pokemon/bulbasaur/front.png", "/img/pokemon/bulbasaur/icon.png", "/img/item/poke-ball.png", "/img/item/tm24.png", "/img/item/magma-emblem.png", "/img/item/old-sea-map.png"]) {
    const reply = await get(url);
    assert.equal(reply.status, 200, url);
    assert.equal(reply.type, "image/png");
  }
  // o Unown e o Deoxys não têm a pasta default: sem forma, o A e a Normal; com ?forma=, a letra certa
  const unownA = await get("/img/pokemon/unown/front.png");
  const unownN = await get("/img/pokemon/unown/front.png", { search: new URLSearchParams({ forma: "n" }) });
  assert.equal(unownA.status, 200);
  assert.equal(unownN.status, 200);
  assert.notDeepEqual(unownA.body, unownN.body);
  assert.equal((await get("/img/pokemon/deoxys/icon.png")).status, 200);
  assert.match((await get("/")).body.toString(), /\/static\/site\.css\?v=[0-9a-f]{10}/);
  // a versão do desenho do personagem vai no ?v= das imagens dele, para o cache não mostrar o desenho velho
  const home = (await get("/")).body.toString();
  assert.match(home, /<body data-look="[0-9a-f]{10}">\n<div id="app"><\/div>/);
  // a casca leva o que a primeira pintura precisa: o início, quem entrou (sem jogo: o mapa do começo) e os jogadores
  assert.deepEqual(Object.keys(bootOf(home).dados).sort(), ["/api/acontecendo", "/api/eu", "/api/inicio", "/api/jogadores"]);
  assert.equal(bootOf(home).dados["/api/eu"]!.body.logado, true);
  assert.equal(bootOf(home).dados["/api/eu"]!.body.mapa, START_VERSION);
  // o script do navegador é empacotado na hora (esbuild) e vai com a versão no endereço
  const script = /\/static\/site\.js\?v=([0-9a-f]{10})/.exec((await get("/")).body.toString());
  assert.ok(script, "a página carrega /static/site.js com a versão");
  const bundle = await get("/static/site.js", { search: new URLSearchParams({ v: script[1]! }) });
  assert.equal(bundle.status, 200);
  assert.match(bundle.type, /javascript/);
  assert.ok(bundle.body.length > 100_000, "o script tem o React e as telas");
  const code = bundle.body.toString();
  // o React desenha a página (createRoot em #app) e o texto das telas vem no script
  assert.match(code, /getElementById\("app"\)/);
  for (const text of ["Essa conta não está no servidor", "/entrar/ir", "Pular para o conteúdo", "Recolher o painel"]) assert.ok(code.includes(text), text);
  assert.equal((await get("/static/fonts/rounded-800.woff2")).type, "font/woff2");

  const region = site.maps.views.find((view) => view.id === "kanto")!;
  const playable = region.areas.filter((area) => !area.soon).map((area) => area.label);
  const cities = ["Celadon City", "Cerulean City", "Cinnabar Island", "Fuchsia City", "Indigo Plateau", "Lavender Town", "Pallet Town", "Pewter City", "Saffron City", "Vermilion City", "Viridian City"];
  assert.deepEqual(playable.filter((label) => !label.startsWith("Route")).sort(), cities);
  // Route 1 a 25, com a Route 21 em duas partes (norte e sul)
  assert.deepEqual([...new Set(playable.filter((label) => label.startsWith("Route")).map((label) => Number(/\d+/.exec(label)![0])))].sort((a, b) => a - b), Array.from({ length: 25 }, (_, index) => index + 1));
  assert.ok(region.areas.every((area) => !area.soon), "Kanto inteiro é jogável");
  const lab = region.markers.find((marker) => marker.title === "Entrada: Laboratório do Prof. Oak");
  assert.equal(lab?.go?.view, "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB");
  assert.ok(region.markers.some((marker) => marker.title === "Entrada: Ginásio de Viridian" && !marker.soon));
  const route1 = region.areas.find((area) => area.map === "MAP_ROUTE1")!;
  assert.deepEqual(route1.encounters[0]?.rows.map((row) => [row.name, row.chance]), [["pidgey", 50], ["rattata", 50]]);
  const mart = site.maps.views.find((view) => view.id === "MAP_VIRIDIAN_CITY_MART")!;
  assert.deepEqual(mart.markers.find((marker) => marker.shop)?.shop?.map((entry) => entry.name), ["poke-ball", "potion", "antidote", "paralyze-heal"]);
  assert.equal(mart.markers.find((marker) => marker.kind === "door")?.go?.view, "kanto");

  // o que cada personagem faz, com as condições
  const clerk = interaction(site.catalog, "Route1_EventScript_MartClerk");
  assert.deepEqual(clerk.actions.map((action) => [action.text, action.when]), [["Você ganha Potion", ["Na primeira vez"]]]);
  assert.deepEqual(clerk.cases.map((entry) => entry.when.join(" + ")), ["Na primeira vez + Se a mochila estiver cheia", "Na primeira vez", "Depois da primeira vez"]);
  const mom = interaction(site.catalog, "PalletTown_PlayersHouse_1F_EventScript_Mom");
  assert.deepEqual(mom.actions.map((action) => [action.text, action.when]), [["Seus Pokémon são curados", ["Depois da batalha com o rival no laboratório"]]]);
  assert.equal(mom.cases.filter((entry) => entry.when.some((when) => /menino|menina/.test(when))).length, 2);
  const youngster = interaction(site.catalog, "ViridianCity_EventScript_Youngster");
  assert.deepEqual(youngster.cases.map((entry) => entry.when), [["Se você responder Sim"], ["Se você responder Não"]]);
  const daisy = interaction(site.catalog, "PalletTown_RivalsHouse_EventScript_Daisy");
  assert.ok(daisy.actions.some((action) => action.text === "Você ganha Town Map" && action.when.includes("Depois de receber a Pokédex")));
  assert.ok(!daisy.cases.some((entry) => entry.steps.some((step) => /trato|amizade/i.test(step.text))), "o que só acontece depois de zerar o jogo fica de fora");

  const brock = interaction(site.catalog, "PewterCity_Gym_EventScript_Brock");
  assert.deepEqual(brock.actions.filter((action) => !action.when.includes("Se a mochila estiver cheia")).map((action) => [action.text, action.when]), [
    ["Desafia você para uma batalha", ["Antes de vencer a batalha"]],
    ["Você ganha a Boulder Badge", ["Antes de vencer a batalha"]],
    ["Você ganha TM39", ["Antes de vencer a batalha"]],
    ["Você ganha TM39", ["Depois de vencer a batalha", "Na primeira vez"]],
  ]);
  const rick = interaction(site.catalog, "ViridianForest_EventScript_Rick");
  assert.deepEqual(rick.cases.map((entry) => entry.when), [["Antes de vencer a batalha"], ["Depois de vencer a batalha"]]);

  // login e progresso enviado pelo bot
  // /entrar é a tela com o botão; /entrar/ir leva ao Discord (com o escopo dos servidores, para conferir se a pessoa está no nosso)
  const login = await get("/entrar", { cookies: {} });
  assert.equal(login.status, 200);
  assert.deepEqual(bootOf(login.body.toString()).dados, { "/entrar": { status: 200, body: { configurado: true } } }, "a tela de entrar não leva nada do jogo");
  assert.equal((await get("/entrar")).headers?.location, "/", "quem já entrou vai direto para o site");
  assert.equal((await get("/entrar/ir")).status, 302);
  const discord = String((await get("/entrar/ir")).headers?.location);
  assert.match(discord, /^https:\/\/discord\.com\/oauth2\/authorize\?client_id=123456789012345678/);
  assert.match(decodeURIComponent(discord), /scope=identify[+ ]guilds/);
  assert.equal((await get("/ranking")).status, 200);
  assert.equal((await get("/perfil", { cookies: {} })).status, 302);
  const player = { userId: "123456789012345678", name: "Ash", female: false, updatedAt: Date.now(), state: { map: "MAP_ROUTE1", player: { x: 12, y: 30, facing: "up", elevation: 3 }, flags: ["FLAG_GOT_POTION_ON_ROUTE_1", "FLAG_BEAT_RIVAL_IN_OAKS_LAB"], vars: { VAR_MAP_SCENE_PALLET_TOWN_PROFESSOR_OAKS_LAB: 5 }, objectPerm: {} } };
  assert.equal((await get("/api/sincronizar", { method: "POST", body: { players: [player] } })).status, 401);
  assert.equal((await get("/api/sincronizar", { method: "POST", authorization: "Bearer errado-de-teste", body: { players: [player] } })).status, 401);
  const synced = await get("/api/sincronizar", { method: "POST", authorization: "Bearer token-de-teste", body: { players: [player] } });
  assert.equal(synced.status, 200);
  assert.equal(site.players.size, 1);

  assert.equal((await get("/api/eu/mapa", { cookies: {} })).status, 401);
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: player.userId, name: "Ash", avatar: null }).split(";")[0]);
  const me = JSON.parse((await get("/api/eu/mapa", { cookies })).body.toString());
  assert.equal(me.jogo.lugar, "Route 1");
  assert.equal(me.jogo.voce.view, "kanto");
  const clerkIndex = region.markers.findIndex((marker) => marker.script === "Route1_EventScript_MartClerk");
  const clerkMarker = region.markers[clerkIndex]!;
  assert.deepEqual(me.jogo.agora.kanto[clerkIndex].map((index: number) => clerkMarker.info!.cases[index]!.when), [["Depois da primeira vez"]]);
  // a região vai só em blocos; o jogador não vem no bloco pessoal (o site o desenha por cima, ao vivo, a cada passo)
  assert.equal((await get("/img/mapa/kanto.png")).status, 404);
  const tile = "/t/0/" + Math.floor(me.jogo.voce.x / 256) + "_" + Math.floor(me.jogo.voce.y / 256) + ".png";
  const mine = await get("/img/mapa/kanto" + tile, { cookies });
  assert.equal(mine.status, 200);
  assert.equal(mine.cache, "private, max-age=86400");
  assert.deepEqual(mine.body, (await get("/img/mapa/kanto" + tile)).body);
  // os endereços de antes (públicos, guardados na CDN com as cavernas claras) não existem mais
  assert.equal((await get("/img/map/kanto" + tile)).status, 404);
  assert.equal((await get("/img/meu-mapa/kanto" + tile, { cookies })).status, 404);
});

test("site: o Evitar treinadores chega do bot (o caminho desenhado é o mesmo da viagem), e só ele das opções", () => {
  const base = { userId: "123456789012345678", name: "Ash", updatedAt: 1, state: { map: "MAP_ROUTE1", player: { x: 1, y: 1, facing: "up", elevation: 3 }, flags: [], vars: {}, objectPerm: {} } };
  const [on] = parsePlayers({ players: [{ ...base, state: { ...base.state, options: { dodgeTrainers: true, battleStyle: "set", autoRepel: true } } }] });
  assert.deepEqual(on!.state.options, { dodgeTrainers: true });
  const [off] = parsePlayers({ players: [{ ...base, state: { ...base.state, options: { dodgeTrainers: "sim" } } }] });
  assert.equal(off!.state.options, undefined);
});

test("site: Personagem, o visual da Leaf vai para o bot e a foto de frente sai com ele", async () => {
  const site = await createSite({ env: ENV });
  const login = (id: string, name: string) => parseCookies(sessionCookie(authConfig(ENV)!, { id, name, avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  // quem entrou e ainda não joga (o site só abre com login)
  const guest = login("100000000000000099", "Visita");
  const get = (pathname: string, extra: Partial<SiteRequest> = {}) => site.handle(request(pathname, { cookies: guest, ...extra }));
  const read = async (pathname: string, extra: Partial<SiteRequest> = {}) => JSON.parse((await get(pathname, extra)).body.toString());
  const bot = { authorization: "Bearer token-de-teste" };
  const state = { map: "MAP_PALLET_TOWN", player: { x: 6, y: 8, facing: "down", elevation: 3 }, flags: [], vars: {}, objectPerm: {} };
  const leaf = { userId: "123456789012345678", name: "Leaf", female: true, guilds: ["111111111111111111"], updatedAt: Date.now(), state: { ...state, look: "<script>" } };
  const red = { userId: "223456789012345678", name: "Red", female: false, guilds: ["111111111111111111"], updatedAt: Date.now(), state: { ...state, look: withPiece(DEFAULT_LOOK, "roupa", "misty") } };
  await get("/api/sincronizar", { method: "POST", ...bot, body: { players: [leaf, red] } });
  const cookies = login(leaf.userId, "Leaf");
  const page = (await get("/personagem")).body.toString();
  assert.equal(bootOf(page).dados["/api/eu/visual"]!.body.jogo, false);
  assert.doesNotMatch(page, /chega em breve/);
  assert.equal((await get("/api/eu/visual", { cookies: {} })).status, 401);
  // sem jogo: as opções para experimentar (sem salvar)
  const anonymous = await get("/api/eu/visual");
  assert.equal(anonymous.status, 200);
  const options = JSON.parse(anonymous.body.toString());
  assert.deepEqual(options.pecas.map((part: { parte: string }) => part.parte), ["roupa", "cabelo", "chapeu", "sapato"]);
  assert.deepEqual(options.cores.map((part: { parte: string }) => part.parte), ["pele", "olhos", "cabelo", "camisa", "calca", "sapato"]);
  assert.equal(options.padrao, encodeLook(DEFAULT_LOOK));
  // o visual inválido que veio do bot não vale: a Leaf aparece com o padrão
  assert.equal((await read("/api/eu/visual", { cookies })).visual, encodeLook(DEFAULT_LOOK));
  const look = withPiece(withPiece(withPiece(DEFAULT_LOOK, "roupa", "misty"), "cabelo", "erika"), "chapeu", "red");
  const code = encodeLook(look);
  assert.equal((await get("/api/eu/visual", { method: "POST", cookies: {}, body: { visual: code } })).status, 401);
  assert.equal((await get("/api/eu/visual", { method: "POST", body: { visual: code } })).status, 404, "sem jogo não salva");
  // o Red escolhe só as cores: o código da Leaf não vale para ele
  const redCookies = login(red.userId, "Red");
  assert.equal((await get("/api/eu/visual", { method: "POST", cookies: redCookies, body: { visual: code } })).status, 400);
  const redOptions = await read("/api/eu/visual", { cookies: redCookies });
  assert.deepEqual([redOptions.menina, redOptions.prefixo, redOptions.pecas.length, redOptions.visual], [false, "r", 4, encodeRedLook(DEFAULT_RED_LOOK)]);
  // o seletor de gênero: o outro visual abre só para experimentar (teste), o próprio continua o de sempre, e salvar o outro não vale
  const leafTest = await read("/api/eu/visual?genero=leaf", { cookies: redCookies });
  assert.deepEqual([leafTest.teste, leafTest.menina, leafTest.prefixo, leafTest.visual, leafTest.pedido], [true, true, undefined, encodeLook(DEFAULT_LOOK), undefined]);
  const redTest = await read("/api/eu/visual?genero=red", { cookies });
  assert.deepEqual([redTest.teste, redTest.menina, redTest.prefixo], [true, false, "r"]);
  assert.equal((await read("/api/eu/visual?genero=leaf", { cookies })).teste, undefined, "o próprio gênero não é teste");
  assert.equal((await read("/api/eu/visual?genero=red")).prefixo, "r", "sem jogo o provador também troca");
  assert.equal((await get("/api/eu/visual", { method: "POST", cookies, body: { visual: redTest.padrao } })).status, 400, "a Leaf não salva o visual do Red");
  assert.deepEqual(redOptions.cores.map((part: { parte: string }) => part.parte), ["pele", "olhos", "cabelo", "camisa", "calca", "sapato"]);
  assert.deepEqual(redOptions.pecas[0].itens.map((item: { id: string }) => item.id).slice(0, 3), ["nada", "red", "jovem"]);
  const redLook = withRedPiece(withRedPiece(DEFAULT_RED_LOOK, "roupa", "rocket"), "cabelo", "jacinto");
  const redCode = encodeRedLook(redLook);
  assert.equal((await get("/api/eu/visual", { method: "POST", cookies, body: { visual: "600000536" } })).status, 400, "o código de antes não vale");
  assert.match((await read("/api/eu/visual", { method: "POST", cookies, body: { visual: code } })).erro, /bot não está respondendo/);
  await read("/api/bot/pedidos", bot);
  const sent = await read("/api/eu/visual", { method: "POST", cookies, body: { visual: code } });
  assert.equal(sent.ok, true);
  const [asked] = (await read("/api/bot/pedidos", bot)).pedidos;
  assert.deepEqual([asked.acao, asked.item, asked.userId], ["visual", code, leaf.userId]);
  assert.equal((await read("/api/eu/visual", { method: "POST", cookies: redCookies, body: { visual: redCode } })).ok, true);
  const [redAsked] = (await read("/api/bot/pedidos", bot)).pedidos;
  assert.deepEqual([redAsked.acao, redAsked.item, redAsked.userId], ["visual", redCode, red.userId]);
  // o bot guardou e sincronizou: a foto da Leaf vem com o código; a do Red, que veio com um visual da Leaf, fica a do jogo
  await get("/api/sincronizar", { method: "POST", ...bot, body: { players: [{ ...leaf, updatedAt: Date.now() + 5, state: { ...state, look } }] } });
  const list = (await read("/api/jogadores", { cookies })).jogadores as { nome: string; foto: string }[];
  assert.deepEqual(list.map((entry) => [entry.nome, entry.foto]), [["Leaf", "/img/foto/leaf-frente-" + code + ".png"], ["Red", "/img/foto/red-frente.png"]]);
  assert.equal((await read("/api/eu/visual", { cookies })).visual, code);
  // o boneco do mapa também: a Leaf leva o código do visual, o Red sem cores não
  assert.deepEqual(((await read("/api/jogadores", { cookies })).jogadores as { nome: string; visual?: string }[]).map((entry) => [entry.nome, entry.visual]), [["Leaf", code], ["Red", undefined]]);
  // com o visual do Red guardado, a foto e o boneco dele vêm com o código "r…"
  await get("/api/sincronizar", { method: "POST", ...bot, body: { players: [{ ...red, updatedAt: Date.now() + 6, state: { ...state, look: redLook } }] } });
  const withRed = (await read("/api/jogadores", { cookies })).jogadores as { nome: string; foto: string; visual?: string }[];
  assert.deepEqual(withRed.map((entry) => [entry.nome, entry.foto, entry.visual]), [["Leaf", "/img/foto/leaf-frente-" + code + ".png", code], ["Red", "/img/foto/red-frente-" + redCode + ".png", redCode]]);
  assert.equal((await read("/api/eu/visual", { cookies: redCookies })).visual, redCode);
  const redPhoto = await get("/img/foto/red-frente-" + redCode + ".png");
  assert.equal(redPhoto.type, "image/png");
  assert.deepEqual([(redPhoto.body as Buffer).readUInt32BE(16), (redPhoto.body as Buffer).readUInt32BE(20)], [64, 64]);
  assert.equal((await get("/img/foto/leaf-frente-" + redCode + ".png")).status, 404, "o código do Red não veste a Leaf");
  assert.equal((await read("/api/perfil/Leaf", { cookies })).foto, "/img/foto/leaf-frente-" + code + ".png");
  // as imagens: a foto com o visual (o servidor monta e guarda), e o que não existe
  const photo = await get("/img/foto/leaf-frente-" + code + ".png");
  assert.equal(photo.type, "image/png");
  assert.deepEqual([(photo.body as Buffer).readUInt32BE(16), (photo.body as Buffer).readUInt32BE(20)], [64, 64]);
  assert.equal((await get("/img/foto/leaf-frente-zzzzzzzzzz.png")).status, 404);
  assert.equal((await get("/img/foto/red-frente-" + code + ".png")).status, 404, "o Red só aceita o código dele");
  assert.equal((await get("/img/foto/leaf-costas-" + code + ".png")).status, 404, "de costas fica o desenho do jogo");
  assert.equal((await get("/img/personagem/green-down-" + code + ".png")).status, 404, "o código vem logo depois de leaf-");
  assert.equal((await get("/img/personagem/leaf-zzzzzzzzzz-down.png")).status, 404);
  assert.equal((await get("/img/personagem/leaf-down.png")).status, 404);
  assert.equal((await get("/img/ui/texto.png", { search: new URLSearchParams({ t: "x".repeat(61) }) })).status, 404);
  assert.equal((await get("/img/ui/texto.png", { search: new URLSearchParams({ t: "OK", c: "roxo" }) })).status, 404);
  assert.equal((await get("/img/foto/blue-frente.png")).status, 404);
  assert.equal((await get("/img/viagem/123456789012345678.png")).status, 401, "o mapa da viagem é só para o bot");
  assert.equal((await get("/img/foto/red-lado.png")).status, 404);
  if (hasAssets) {
    assert.notDeepEqual(photo.body, (await get("/img/foto/leaf-frente.png")).body);
    // o boneco do mapa com o visual: parado, andando, de Bicycle e surfando, nos mesmos tamanhos do boneco do jogo
    const size = async (name: string) => {
      const body = (await get("/img/personagem/" + name + ".png")).body as Buffer;
      return [body.readUInt32BE(16), body.readUInt32BE(20)];
    };
    assert.deepEqual(await size("leaf-" + code + "-down"), [16, 32]);
    assert.deepEqual(await size("leaf-" + code + "-left-andando"), [64, 32]);
    assert.deepEqual(await size("leaf-" + code + "-up-bike-andando"), [128, 32]);
    assert.deepEqual(await size("leaf-" + code + "-right-surf-andando"), [64, 40]);
    assert.notDeepEqual((await get("/img/personagem/leaf-" + code + "-down.png")).body, (await get("/img/personagem/green-down.png")).body);
    const back = await get("/img/foto/leaf-costas.png");
    assert.equal(back.type, "image/png");
    assert.equal((back.body as Buffer).readUInt32BE(20), 64, "só o primeiro quadro de costas, 64×64");
    const font = await get("/fonte/frlg.ttf");
    assert.equal(font.type, "font/ttf");
    assert.equal((font.body as Buffer).readUInt32BE(0), 0x00010000, "é um TrueType");
    assert.equal((await get("/img/ui/texto.png", { search: new URLSearchParams({ t: "PERSONAGEM", c: "branco" }) })).type, "image/png");
    assert.equal((await get("/img/ui/janela.png")).type, "image/png");
  }
});

test("site: outros jogadores no mapa, com nome só para quem divide um servidor", async () => {
  const site = await createSite({ env: ENV });
  const get = (pathname: string, extra: Partial<SiteRequest> = {}) => site.handle(request(pathname, extra));
  const at = (userId: string, name: string, guilds: string[], x: number, female = false) => ({ userId, name, female, guilds, updatedAt: Date.now(), state: { map: "MAP_PALLET_TOWN", player: { x, y: 8, facing: "left", elevation: 3 }, flags: [], vars: {}, objectPerm: {} } });
  const players = [at("123456789012345678", "Ash", ["111111111111111111"], 5), at("223456789012345678", "Misty", ["111111111111111111", "222222222222222222"], 6, true), at("323456789012345678", "Gary", ["999999999999999999"], 7)];
  assert.equal((await get("/api/sincronizar", { method: "POST", authorization: "Bearer token-de-teste", body: { players } })).status, 200);
  const list = async (cookies = VISITOR) => JSON.parse((await get("/api/jogadores", { cookies })).body.toString()).jogadores as Record<string, unknown>[];
  assert.equal((await get("/api/jogadores", { cookies: {} })).status, 401, "sem login, ninguém");
  const stranger = await list();
  assert.equal(stranger.length, 3);
  assert.deepEqual(stranger.map((entry) => entry.nome ?? null), [null, null, "Gary"], "só o nome de quem divide um servidor");
  assert.ok(stranger.every((entry) => entry.view === "kanto"));
  assert.ok(!JSON.stringify(stranger).includes("111111111111111111") && !JSON.stringify(stranger).includes("123456789012345678"), "servidores e ids não saem do site");
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: "123456789012345678", name: "Ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  const logged = await list(cookies);
  assert.deepEqual(logged.map((entry) => [entry.nome, entry.voce, entry.menina, entry.lado]), [["Ash", true, false, "left"], ["Misty", undefined, true, "left"], [undefined, undefined, false, "left"]]);
  // um envio sem nome nem servidores (bot ainda conectando) não apaga o que o site já sabia
  await get("/api/sincronizar", { method: "POST", authorization: "Bearer token-de-teste", body: { players: [{ ...players[1], name: "", guilds: [], updatedAt: Date.now() + 1 }] } });
  assert.equal((await list(cookies))[1]!.nome, "Misty");
  if (hasAssets) {
    const sprite = await get("/img/personagem/green-left.png");
    assert.equal(sprite.type, "image/png");
    assert.equal((await get("/img/personagem/blue-left.png")).status, 404);
    // a caminhada do boneco da viagem: passo, parado, outro passo, parado (4 quadros de 16×32)
    const walk = (await get("/img/personagem/green-left-andando.png")).body as Buffer;
    assert.deepEqual([walk.readUInt32BE(16), walk.readUInt32BE(20)], [64, 32]);
    assert.equal((await get("/img/personagem/green-left-zz-andando.png")).status, 404);
  }
});

test("site: viagem pelo site, só a própria, com os pedidos indo para o bot pelo token", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const get = (pathname: string, extra: Partial<SiteRequest> = {}) => site.handle(request(pathname, extra));
  const read = async (pathname: string, extra: Partial<SiteRequest> = {}) => JSON.parse((await get(pathname, extra)).body.toString());
  const travel = { abilities: { moves: {}, rods: [], items: [] }, repels: [{ item: "repel", label: "Repel", count: 2 }], channel: true };
  const player = { userId: "123456789012345678", name: "Ash", female: false, updatedAt: Date.now(), travel, state: { map: "MAP_ROUTE1", player: { x: 12, y: 30, facing: "up", elevation: 3 }, flags: ["FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_VIRIDIAN_CITY"], vars: {}, objectPerm: {}, visited: ["MAP_PALLET_TOWN", "MAP_ROUTE1", "MAP_VIRIDIAN_CITY"] } };
  const other = { ...player, userId: "223456789012345678", name: "Misty", travel: { ...travel, channel: false } };
  assert.equal((await get("/api/sincronizar", { method: "POST", authorization: "Bearer token-de-teste", body: { players: [player, other] } })).status, 200);
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: player.userId, name: "Ash", avatar: null }).split(";")[0]);

  assert.equal((await get("/api/eu/viagem", { cookies: {} })).status, 401);
  const info = await read("/api/eu/viagem", { cookies });
  assert.equal(info.podeViajar, true);
  assert.equal(info.canal, true);
  assert.equal(info.viagem, null);
  assert.deepEqual(info.repels, travel.repels);
  const viridian = info.lugares.find((place: { mapa: string }) => place.mapa === "MAP_VIRIDIAN_CITY");
  assert.ok(viridian && viridian.ms > 0 && viridian.passos > 0, "Viridian City está na lista com o tempo");
  const plan = (await read("/api/eu/viagem", { cookies, search: new URLSearchParams({ lugar: viridian.chave }) })).plano;
  assert.equal(plan.nome, "Viridian City");
  assert.ok(plan.caminho.length > 2 && plan.caminho.every((point: { v: string; t: number }) => point.v === "kanto" && point.t >= 0));
  assert.equal(plan.caminho.at(-1).t, plan.ms);
  // o ponto clicado no mapa: o bloco exato (o fim do caminho, na frente do Centro de Viridian)
  const end = plan.caminho.at(-1);
  const point = await read("/api/eu/viagem", { cookies, search: new URLSearchParams({ ponto: "kanto," + end.x + "," + end.y }) });
  assert.match(point.plano.chave, /^p:VIRIDIAN_CITY:\d+:\d+$/);
  assert.equal(point.plano.nome, "Viridian City (ponto marcado)");
  assert.equal(point.plano.passos, plan.passos, "o mesmo bloco do Centro, o mesmo caminho");
  const outside = await read("/api/eu/viagem", { cookies, search: new URLSearchParams({ ponto: "kanto,-50,-50" }) });
  assert.equal(outside.plano, undefined);
  assert.match(outside.planoErro, /fora dos mapas/);

  // pedidos: só com login, só ações conhecidas, Repel só da lista
  assert.equal((await get("/api/eu/viagem", { method: "POST", cookies: {}, body: { acao: "partir", lugar: viridian.chave } })).status, 401);
  assert.equal((await get("/api/eu/viagem", { method: "POST", cookies, body: { acao: "voar" } })).status, 400);
  assert.equal((await get("/api/eu/viagem", { method: "POST", cookies, body: { acao: "repel", item: "master-ball" } })).status, 400);
  // o bot ainda não buscou nada: o site avisa na hora em vez de deixar o pedido esperando
  assert.equal(info.bot, false);
  const offline = await read("/api/eu/viagem", { method: "POST", cookies, body: { acao: "partir", lugar: viridian.chave } });
  assert.match(offline.erro, /não está respondendo/);
  assert.deepEqual((await read("/api/bot/pedidos", { authorization: "Bearer token-de-teste" })).pedidos, []);
  assert.equal((await read("/api/eu/viagem", { cookies })).bot, true);
  // escolheu errado e cancelou antes de o bot buscar: a viagem nem sai
  const wrong = await read("/api/eu/viagem", { method: "POST", cookies, body: { acao: "partir", lugar: viridian.chave, via: "mato" } });
  assert.equal(wrong.pedido.via, "mato", "o trajeto escolhido vai junto");
  await read("/api/eu/viagem", { method: "POST", cookies, body: { acao: "cancelar" } });
  const undone = await read("/api/eu/viagem", { cookies });
  assert.equal(undone.pedido, null);
  assert.match(undone.resultado.aviso, /cancelada antes de sair/);
  assert.deepEqual((await read("/api/bot/pedidos", { authorization: "Bearer token-de-teste" })).pedidos, [], "o bot nem recebe");
  assert.equal((await read("/api/eu/viagem", { method: "POST", cookies, body: { acao: "partir", lugar: viridian.chave, via: "voar" } })).pedido.via, undefined, "trajeto desconhecido vira o mais rápido");
  await read("/api/eu/viagem", { method: "POST", cookies, body: { acao: "cancelar" } });
  assert.equal(plan.rotas[0].rotulo, "Mais rápido");
  // Route 1 não tem treinadores: Todos os treinadores aparece desativado, com o motivo
  assert.ok(!plan.rotas.some((rota: { via: string }) => rota.via === "desafiar"));
  assert.deepEqual(plan.indisponiveis, [{ via: "desafiar", rotulo: "Todos os treinadores", motivo: "Nenhum treinador para enfrentar nos mapas do caminho." }]);
  const challenge = await read("/api/eu/viagem", { method: "POST", cookies, body: { acao: "partir", lugar: viridian.chave, via: "desafiar" } });
  assert.equal(challenge.pedido.via, "desafiar", "o trajeto que enfrenta todos vai junto");
  await read("/api/eu/viagem", { method: "POST", cookies, body: { acao: "cancelar" } });
  assert.equal(typeof (await read("/api/eu/viagem", { cookies })).agora, "number", "o relógio do servidor para a contagem");
  const sent = await read("/api/eu/viagem", { method: "POST", cookies, body: { acao: "partir", lugar: viridian.chave, item: "repel", userId: "223456789012345678" } });
  assert.equal(sent.ok, true);
  assert.equal(sent.pedido.userId, player.userId, "o pedido é sempre de quem entrou");
  assert.equal((await read("/api/eu/viagem", { cookies })).pedido.id, sent.pedido.id);

  // o bot busca com o token (cada pedido sai uma vez) e devolve a resposta
  assert.equal((await get("/api/bot/pedidos")).status, 401);
  assert.equal((await get("/api/bot/pedidos", { authorization: "Bearer errado-de-teste" })).status, 401);
  const taken = (await read("/api/bot/pedidos", { authorization: "Bearer token-de-teste" })).pedidos;
  assert.deepEqual(taken.map((entry: { userId: string; acao: string; lugar: string; item: string }) => [entry.userId, entry.acao, entry.lugar, entry.item]), [[player.userId, "partir", viridian.chave, "repel"]]);
  assert.deepEqual((await read("/api/bot/pedidos", { authorization: "Bearer token-de-teste" })).pedidos, []);
  const results = { resultados: [null, { id: "x", userId: 5 }, { id: sent.pedido.id, userId: player.userId, aviso: "Viagem começou." }] };
  assert.equal((await get("/api/bot/resultados", { method: "POST", body: results })).status, 401);
  assert.equal((await read("/api/bot/resultados", { method: "POST", authorization: "Bearer token-de-teste", body: results })).recebidos, 1);
  const after = await read("/api/eu/viagem", { cookies, search: new URLSearchParams({ leve: "1" }) });
  assert.equal(after.pedido, null);
  assert.equal(after.resultado.id, sent.pedido.id);
  assert.equal(after.resultado.aviso, "Viagem começou.");
  assert.deepEqual(after.lugares, []);

  // a viagem em andamento (como o bot manda): o caminho para o boneco andar
  const now = Date.now();
  const journey = { key: viridian.chave, label: "Viridian City", map: "MAP_VIRIDIAN_CITY", channelId: "1", guildId: null, clock: now, until: now + 60_000, eta: now + plan.ms, steps: 0, startedAt: now };
  await get("/api/sincronizar", { method: "POST", authorization: "Bearer token-de-teste", body: { players: [{ ...player, updatedAt: now + 1, state: { ...player.state, journey } }] } });
  const moving = (await read("/api/eu/viagem", { cookies })).viagem;
  assert.equal(moving.andando, true);
  assert.equal(moving.destino, "Viridian City");
  assert.equal(moving.chegada, now + plan.ms);
  assert.ok(moving.caminho.length > 2);
  assert.deepEqual(moving.fila, []);
  assert.ok(moving.cidades.some((town: { nome: string }) => town.nome === "Pallet Town"), "as cidades que dá para pôr na fila");
  const queued = (await read("/api/eu/viagem", { cookies, search: new URLSearchParams({ ponto: "kanto," + end.x + "," + end.y }) })).plano;
  assert.equal(queued.fila, true, "viajando, o ponto clicado vai para a fila");
  // a outra pessoa só vê a dela (sem canal: não dá para começar)
  const misty = parseCookies(sessionCookie(authConfig(ENV)!, { id: other.userId, name: "Misty", avatar: null }).split(";")[0]);
  const hers = await read("/api/eu/viagem", { cookies: misty });
  assert.equal(hers.canal, false);
  assert.equal(hers.viagem, null);
  assert.equal(hers.resultado, null);
});
