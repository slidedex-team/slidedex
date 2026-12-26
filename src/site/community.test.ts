import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { seasonKey } from "../modules/season/rules.js";
import { createSite, type SiteRequest } from "./server.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };
const BOT = "Bearer token-de-teste";
/** Quem entrou com o Discord (o site só abre com login): sem jogo e sem servidor em comum com ninguém do teste. */
const VISITOR = parseCookies(sessionCookie(authConfig(ENV)!, { id: "100000000000000099", name: "Visita", avatar: null, guilds: ["999999999999999999"] }).split(";")[0]);
const request = (pathname: string, extra: Partial<SiteRequest> = {}): SiteRequest => ({ method: "GET", pathname, search: new URLSearchParams(), cookies: VISITOR, ...extra });

const profile = (caught: number[], extra: Record<string, unknown> = {}) => ({
  trainerId: 4821,
  startedAt: Date.now() - 86_400_000,
  ranking: { money: 1000, playMs: 3_600_000, caught: caught.length, seen: caught.length + 3, shinies: 0, badges: 0, hallOfFame: 0, firstHallOfFameMs: null, firstHallOfFameAt: null, pokemonJump: 0, dodrio: 0, berryCrush: 0, steps: 500 * caught.length, linkWins: 0, linkLosses: 0, linkDraws: 0 },
  title: "caught-1",
  achievements: ["caught-1"],
  progress: { caught: caught.length, shinies: 0, badges: 0, hallOfFame: 0, playMs: 3_600_000, hatched: 0, bestStreak: 2, chatMessages: 10, missions: 1 },
  chat: { week: "2000-01-03", points: {}, streak: 2 },
  team: [{ species: 25, level: 12, hp: 30, maxHp: 33, nickname: "<b>Pika</b>" }],
  caught,
  ...extra,
});

const player = (userId: string, name: string, guilds: string[], caught: number[], x: number) => ({
  userId,
  name,
  female: false,
  guilds,
  updatedAt: Date.now(),
  state: { map: "MAP_PALLET_TOWN", player: { x, y: 8, facing: "down", elevation: 3 }, flags: ["FLAG_BADGE01_GET"], vars: {}, objectPerm: {} },
  profile: profile(caught),
});

test("site: perfil, ranking, Acontecendo e Pokédex do servidor, com os nomes só para quem divide um servidor", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const get = (url: string, extra: Partial<SiteRequest> = {}) => site.handle(request(url, extra));
  const json = async (url: string, extra: Partial<SiteRequest> = {}) => {
    const reply = await get(url, extra);
    return { status: reply.status, body: JSON.parse(reply.body.toString()) };
  };
  const players = [player("100000000000000001", "ash", ["111111111111111111"], [1, 4, 25], 6), player("100000000000000002", "misty", ["111111111111111111"], [7, 25], 8), player("100000000000000003", "longe", ["999999999999999999"], [1, 2, 3, 4, 5, 6], 10)];
  // a temporada: os pontos deste mês valem, os de um mês que acabou não
  players[0]!.profile = profile([1, 4, 25], { season: { key: seasonKey(Date.now()), points: 40 } });
  players[1]!.profile = profile([7, 25], { season: { key: "2000-01", points: 999 } });
  assert.equal((await get("/api/sincronizar", { method: "POST", authorization: BOT, body: { players } })).status, 200);
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: "100000000000000001", name: "ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);

  // perfil: só com login, só de quem divide um servidor
  const anonymous = { cookies: {} };
  assert.equal((await json("/api/perfil/misty", anonymous)).status, 401);
  assert.equal((await json("/api/perfil/misty")).status, 404, "quem entrou e não divide um servidor com ela não acha");
  const misty = await json("/api/perfil/MISTY", { cookies });
  assert.equal(misty.status, 200);
  assert.equal(misty.body.nome, "misty");
  assert.equal(misty.body.treinador.id, "04821");
  assert.equal(misty.body.equipe[0].especie, "pikachu");
  assert.deepEqual(misty.body.insignias.slice(0, 2), [true, false]);
  assert.ok(misty.body.conquistas.find((entry: { id: string; tem: boolean }) => entry.id === "caught-1").tem);
  const goal = (id: string) => misty.body.conquistas.find((entry: { id: string }) => entry.id === id) as { valor: number; meta: number };
  for (const id of ["tournament-1", "tournament-final", "sighting-1", "sighting-10", "outbreak-10", "link-10"]) assert.equal(goal(id).valor, 0, id + ": o progresso sai do número certo, não das capturas");
  assert.equal(goal("sighting-10").meta, 10);
  assert.equal((await json("/api/perfil/longe", { cookies })).status, 404);
  assert.equal((await get("/perfil/misty", { cookies })).status, 200);
  const outside = await get("/perfil/misty", anonymous);
  assert.equal(outside.status, 302);
  assert.equal(outside.headers?.location, "/entrar?volta=%2Fperfil%2Fmisty");

  // ranking: as abas com dado, a sua posição e ninguém de fora do servidor
  assert.equal((await json("/api/ranking", anonymous)).status, 401);
  const ranking = (await json("/api/ranking", { cookies, search: new URLSearchParams({ aba: "pokedex" }) })).body;
  assert.ok(ranking.abas.some((tab: { id: string }) => tab.id === "pokedex"));
  assert.equal(ranking.aba, "pokedex");
  assert.deepEqual(ranking.lista.map((row: { nome: string }) => row.nome), ["ash", "misty"]);
  assert.equal(ranking.voce.posicao, 1);
  const season = (await json("/api/ranking", { cookies, search: new URLSearchParams({ aba: "season" }) })).body;
  assert.equal(season.aba, "season");
  assert.deepEqual(season.lista.map((row: { nome: string }) => row.nome), ["ash"], "os pontos de outro mês não contam");
  assert.ok(season.temporadaFecha > Date.now());

  // Acontecendo: o bot manda com o token; o nome vira link só para quem pode ver
  const eventos = [{ at: Date.now(), tipo: "captura", userId: "100000000000000002", especie: 25, nivel: 5, lugar: "Route 1" }];
  assert.equal((await get("/api/bot/eventos", { method: "POST", body: { eventos } })).status, 401);
  assert.equal((await get("/api/bot/eventos", { method: "POST", authorization: BOT, body: { eventos } })).status, 200);
  assert.equal((await json("/api/acontecendo", anonymous)).status, 401);
  const stranger = (await json("/api/acontecendo")).body.eventos[0];
  assert.equal(stranger.grupo, "captura");
  assert.doesNotMatch(stranger.texto, /misty/);
  const seen = (await json("/api/acontecendo", { cookies })).body.eventos[0].texto;
  assert.match(seen, /href="\/perfil\/misty"/);
  // o Pokémon leva à Pokédex e o lugar ao mapa
  assert.match(seen, /<a class="mon" href="\/pokedex\/pikachu">/);
  assert.match(seen, /<a class="place" href="\/mapa\?local=MAP_ROUTE1">/);

  // um evento que o bot avisou: entra no Acontecendo e é o "Evento agora" do início até acabar
  const surto = { at: Date.now() - 1000, tipo: "evento", evento: "surto", fim: Date.now() + 3_600_000, especie: 37, lugar: "Route 7" };
  const velho = { at: Date.now() - 7_200_000, tipo: "evento", evento: "brilho", fim: Date.now() - 3_600_000 };
  assert.equal((await json("/api/bot/eventos", { method: "POST", authorization: BOT, body: { eventos: [surto, velho, { ...surto, evento: "festa" }] } })).body.recebidos, 2, "tipo desconhecido fica de fora");
  const told = (await json("/api/acontecendo", { cookies })).body.eventos.find((entry: { texto: string }) => entry.texto.includes("Surto"));
  assert.match(told.texto, /Começou o evento <b>Surto<\/b> de <a class="mon" href="\/pokedex\/vulpix"><b>Vulpix<\/b><\/a> em <a class="place" href="\/mapa\?local=MAP_ROUTE7">Route 7<\/a>/);
  assert.deepEqual(told.evento, { nome: "Surto de Vulpix em Route 7", emoji: "🌿", fim: surto.fim, mapa: "MAP_ROUTE7" }, "o aviso do site e o lugar no mapa");
  const home = (await json("/api/inicio", { cookies })).body.eventos;
  assert.deepEqual((await json("/api/evento", { cookies })).body, home, "o mapa lê o mesmo evento do início");
  assert.equal(home.agora.nome, "Surto de Vulpix");
  assert.equal(home.agora.lugar.mapa, "MAP_ROUTE7");
  assert.doesNotMatch(home.agora.efeito, /\*/);
  assert.equal(home.proximos.length, 3);
  assert.ok(home.proximos.every((event: { inicio: number }) => event.inicio > Date.now()));

  // aparição do servidor: o aviso e o HP no mapa só para quem é do servidor dela
  const far = parseCookies(sessionCookie(authConfig(ENV)!, { id: "100000000000000003", name: "longe", avatar: null, guilds: ["999999999999999999"] }).split(";")[0]);
  const fim = Date.now() + 3_600_000;
  const apareceu = { at: Date.now(), tipo: "aparicao", guildId: "111111111111111111", estado: "apareceu", especie: 143, nivel: 30, lugar: "Route 12", mapa: "MAP_ROUTE12", fim };
  assert.equal((await json("/api/bot/eventos", { method: "POST", authorization: BOT, body: { eventos: [apareceu, { ...apareceu, guildId: "x" }] } })).body.recebidos, 1, "sem servidor válido fica de fora");
  const aviso = (await json("/api/acontecendo", { cookies })).body.eventos.find((entry: { texto: string }) => entry.texto.includes("Snorlax"));
  assert.match(aviso.texto, /Um <a class="mon" href="\/pokedex\/snorlax"><b>Snorlax<\/b><\/a> Nv\. 30 apareceu em/);
  assert.equal(aviso.evento.mapa, "MAP_ROUTE12");
  assert.match(aviso.evento.aviso, /Snorlax Nv\. 30 apareceu em Route 12/);
  assert.ok(!(await json("/api/acontecendo", { cookies: far })).body.eventos.some((entry: { texto: string }) => entry.texto.includes("Snorlax")), "quem é de outro servidor não vê");
  const lista = { aparicoes: [{ id: "a1", guildId: "111111111111111111", especie: 143, nivel: 30, lugar: "Route 12", mapa: "MAP_ROUTE12", hp: 63, fim, batalhando: true }, { id: "velha", guildId: "111111111111111111", especie: 147, nivel: 20, lugar: "Route 1", mapa: "MAP_ROUTE1", hp: 100, fim: Date.now() - 1 }] };
  assert.equal((await json("/api/bot/aparicoes", { method: "POST", body: lista })).status, 401);
  assert.equal((await json("/api/bot/aparicoes", { method: "POST", authorization: BOT, body: lista })).body.recebidos, 2);
  const agora = (await json("/api/aparicoes", { cookies })).body.aparicoes;
  assert.doesNotMatch(JSON.stringify(agora), /111111111111111111/, "o ID do servidor não chega ao navegador");
  assert.deepEqual(agora.map((sighting: { id: string; hp: number; nome: string; slug: string; batalhando?: boolean }) => [sighting.id, sighting.hp, sighting.nome, sighting.slug, sighting.batalhando]), [["a1", 63, "Snorlax", "snorlax", true]], "a que acabou some");
  assert.deepEqual((await json("/api/aparicoes", { cookies: far })).body.aparicoes, []);
  const capturou = { ...apareceu, at: Date.now() + 1, estado: "capturou", userId: "100000000000000002" };
  await json("/api/bot/eventos", { method: "POST", authorization: BOT, body: { eventos: [capturou] } });
  const fimAviso = (await json("/api/acontecendo", { cookies })).body.eventos[0];
  assert.match(fimAviso.texto, /misty<\/a> capturou o <a class="mon" href="\/pokedex\/snorlax"><b>Snorlax<\/b><\/a> da aparição/);
  assert.equal(fimAviso.evento.aviso, "🎉 misty capturou o Snorlax da aparição!");

  // Jogadores: só com login, só quem divide um servidor
  assert.equal((await json("/api/treinadores", anonymous)).status, 401);
  const trainers = (await json("/api/treinadores", { cookies })).body.treinadores;
  assert.deepEqual(trainers.map((entry: { nome: string }) => entry.nome).sort(), ["ash", "misty"]);
  const ash = trainers.find((entry: { nome: string }) => entry.nome === "ash");
  assert.equal(ash.voce, true);
  assert.equal(ash.insignias, 1);
  assert.equal(ash.pokedex, 3);
  assert.match(ash.foto, /^\/img\/foto\//);
  assert.equal((await get("/jogadores")).status, 200);

  // a busca: só com login; os jogadores, só os visíveis para quem procura
  assert.equal((await json("/api/busca", { ...anonymous, search: new URLSearchParams({ q: "mis" }) })).status, 401);
  const strangerSearch = (await json("/api/busca", { search: new URLSearchParams({ q: "mis" }) })).body;
  assert.equal(strangerSearch.logado, true);
  assert.deepEqual(strangerSearch.grupos.find((group: { id: string }) => group.id === "jogadores")?.itens ?? [], [], "a jogadora misty não aparece para quem não divide um servidor (a líder Misty, NPC, sim)");
  const found = (await json("/api/busca", { cookies, search: new URLSearchParams({ q: "mis" }) })).body.grupos;
  assert.deepEqual(found.find((group: { id: string }) => group.id === "jogadores").itens.map((hit: { titulo: string; href: string }) => [hit.titulo, hit.href]), [["misty", "/perfil/misty"]]);
  assert.ok(!JSON.stringify(found).includes("longe"));
  const pika = (await json("/api/busca", { search: new URLSearchParams({ q: "pika" }) })).body.grupos;
  assert.equal(pika.find((group: { id: string }) => group.id === "pokemon").itens[0].href, "/pokedex/pikachu");
  assert.match(pika.find((group: { id: string }) => group.id === "pokemon").itens[0].imagem, /\/img\/pokemon\/pikachu\/icon\.png\?v=\d+/);
  assert.equal((await json("/api/busca", { search: new URLSearchParams({ q: "#025" }) })).body.grupos.find((group: { id: string }) => group.id === "pokemon").itens[0].titulo, "Pikachu");
  const viridian = (await json("/api/busca", { search: new URLSearchParams({ q: "viridian" }) })).body.grupos;
  assert.ok(viridian.find((group: { id: string }) => group.id === "lugares").itens.some((hit: { href: string }) => hit.href === "/mapa?local=MAP_VIRIDIAN_CITY"));
  assert.deepEqual((await json("/api/busca")).body.grupos, []);

  // Pokédex: quantos do servidor têm cada um (só o número)
  const dex = (await json("/api/pokedex")).body;
  assert.equal(dex.porEspecie[25], 2);
  assert.equal(dex.porEspecie[1], 2);
  assert.equal((await json("/api/pokedex/pikachu")).body.nome, "Pikachu");
  assert.equal((await json("/api/pokedex/nada")).status, 404);

  // no mapa, quem não divide um servidor vê onde estão, sem nome (e quem não entrou não vê nada)
  assert.equal((await json("/api/jogadores", anonymous)).status, 401);
  const map = (await json("/api/jogadores")).body.jogadores;
  assert.equal(map.length, 3);
  assert.deepEqual(map.map((entry: { nome?: string }) => entry.nome ?? null).sort(), ["longe", null, null].sort());
  const mine = (await json("/api/jogadores", { cookies })).body.jogadores;
  assert.deepEqual(mine.map((entry: { nome?: string }) => entry.nome ?? null).sort(), ["ash", "misty", null].sort());
});
