import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { createSite, type SiteRequest } from "./server.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };
const BOT = "Bearer token-de-teste";
const request = (pathname: string, extra: Partial<SiteRequest> = {}): SiteRequest => ({ method: "GET", pathname, search: new URLSearchParams(), cookies: {}, ...extra });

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
  assert.equal((await get("/api/sincronizar", { method: "POST", authorization: BOT, body: { players } })).status, 200);
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: "100000000000000001", name: "ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);

  // perfil: só com login, só de quem divide um servidor
  assert.equal((await json("/api/perfil/misty")).status, 401);
  const misty = await json("/api/perfil/MISTY", { cookies });
  assert.equal(misty.status, 200);
  assert.equal(misty.body.nome, "misty");
  assert.equal(misty.body.treinador.id, "04821");
  assert.equal(misty.body.equipe[0].especie, "pikachu");
  assert.deepEqual(misty.body.insignias.slice(0, 2), [true, false]);
  assert.ok(misty.body.conquistas.find((entry: { id: string; tem: boolean }) => entry.id === "caught-1").tem);
  assert.equal((await json("/api/perfil/longe", { cookies })).status, 404);
  assert.equal((await get("/perfil/misty", { cookies })).status, 200);
  assert.equal((await get("/perfil/misty")).status, 401);

  // ranking: as abas com dado, a sua posição e ninguém de fora do servidor
  assert.equal((await json("/api/ranking")).status, 401);
  const ranking = (await json("/api/ranking", { cookies, search: new URLSearchParams({ aba: "pokedex" }) })).body;
  assert.ok(ranking.abas.some((tab: { id: string }) => tab.id === "pokedex"));
  assert.equal(ranking.aba, "pokedex");
  assert.deepEqual(ranking.lista.map((row: { nome: string }) => row.nome), ["ash", "misty"]);
  assert.equal(ranking.voce.posicao, 1);

  // Acontecendo: o bot manda com o token; o nome vira link só para quem pode ver
  const eventos = [{ at: Date.now(), tipo: "captura", userId: "100000000000000002", especie: 25, nivel: 5, lugar: "Route 1" }];
  assert.equal((await get("/api/bot/eventos", { method: "POST", body: { eventos } })).status, 401);
  assert.equal((await get("/api/bot/eventos", { method: "POST", authorization: BOT, body: { eventos } })).status, 200);
  const anonymous = (await json("/api/acontecendo")).body.eventos[0];
  assert.equal(anonymous.grupo, "captura");
  assert.doesNotMatch(anonymous.texto, /misty/);
  const seen = (await json("/api/acontecendo", { cookies })).body.eventos[0].texto;
  assert.match(seen, /href="\/perfil\/misty"/);
  // o Pokémon leva à Pokédex e o lugar ao mapa
  assert.match(seen, /<a class="mon" href="\/pokedex\/pikachu">/);
  assert.match(seen, /<a class="place" href="\/mapa\?local=MAP_ROUTE1">/);

  // Jogadores: só com login, só quem divide um servidor
  assert.equal((await json("/api/treinadores")).status, 401);
  const trainers = (await json("/api/treinadores", { cookies })).body.treinadores;
  assert.deepEqual(trainers.map((entry: { nome: string }) => entry.nome).sort(), ["ash", "misty"]);
  const ash = trainers.find((entry: { nome: string }) => entry.nome === "ash");
  assert.equal(ash.voce, true);
  assert.equal(ash.insignias, 1);
  assert.equal(ash.pokedex, 3);
  assert.match(ash.foto, /^\/img\/foto\//);
  assert.equal((await get("/jogadores")).status, 200);

  // a busca: Pokémon, golpes, itens, NPCs e lugares para todo mundo; jogadores só para quem entrou (e só os visíveis)
  const anonymousSearch = (await json("/api/busca", { search: new URLSearchParams({ q: "mis" }) })).body;
  assert.equal(anonymousSearch.logado, false);
  assert.ok(!anonymousSearch.grupos.some((group: { id: string }) => group.id === "jogadores"));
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

  // no mapa, quem não entrou vê onde estão, sem nome
  const map = (await json("/api/jogadores")).body.jogadores;
  assert.equal(map.length, 3);
  assert.ok(map.every((entry: { nome?: string }) => entry.nome === undefined));
  const mine = (await json("/api/jogadores", { cookies })).body.jogadores;
  assert.deepEqual(mine.map((entry: { nome?: string }) => entry.nome ?? null).sort(), ["ash", "misty", null].sort());
});
