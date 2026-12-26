import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { walkAhead, walkPath } from "./client/map/walk.js";
import { CATCH_UP_MS, carryLag, pathSpot } from "./client/map/trip.js";
import type { Player } from "./client/types.js";
import { createSite } from "./server.js";

const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-teste", SITE_URL: "http://127.0.0.1:4417" };
const USER = "123456789012345678";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));

test("mapa do site: quem anda vai pelo caminho de verdade, sem atravessar parede", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const cookies = parseCookies(sessionCookie(authConfig(ENV)!, { id: USER, name: "ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]);
  let at = Date.now();
  const move = (x: number, y: number, map = "MAP_PALLET_TOWN") =>
    site.handle({
      method: "POST",
      pathname: "/api/sincronizar",
      search: new URLSearchParams(),
      cookies: {},
      authorization: "Bearer token-teste",
      body: { players: [{ userId: USER, name: "ash", female: false, guilds: ["111111111111111111"], updatedAt: (at += 1000), state: { map, player: { x, y, facing: "down", elevation: 3 }, flags: ["FLAG_WORLD_MAP_PALLET_TOWN"], vars: {}, visited: ["MAP_PALLET_TOWN"] } }] },
    });
  const me = async () => {
    const reply = await site.handle({ method: "GET", pathname: "/api/jogadores", search: new URLSearchParams(), cookies });
    return (JSON.parse(reply.body.toString()) as { jogadores: (Player & { voce?: boolean })[] }).jogadores.find((entry) => entry.voce)!;
  };
  await move(5, 2);
  assert.equal((await me()).passos, undefined, "sem lugar de antes, sem caminho");
  await move(5, 8);
  const now = await me();
  const passos = now.passos!;
  assert.ok(passos.length >= 10, "deu a volta");
  const ox = passos[0]!.x - 5 * 16;
  const oy = passos[0]!.y - 2 * 16;
  const tiles = passos.map((point) => [(point.x - ox) / 16, (point.y - oy) / 16]);
  assert.deepEqual(tiles[0], [5, 2]);
  assert.deepEqual(tiles.at(-1), [5, 8]);
  assert.ok(!tiles.some(([x, y]) => x === 5 && y! > 2 && y! < 8), "não desce reto pela coluna 5 (tem parede no meio)");
  for (let i = 1; i < tiles.length; i++) assert.equal(Math.abs(tiles[i]![0]! - tiles[i - 1]![0]!) + Math.abs(tiles[i]![1]! - tiles[i - 1]![1]!), 1, "um bloco por passo");

  // o boneco anda por esse caminho a partir de onde estava; fora dele, pula em vez de cortar em linha reta
  const walk = walkPath({ x: passos[0]!.x, y: passos[0]!.y }, now, 0)!;
  assert.deepEqual(walk.points.map((point) => [(point.x - ox) / 16, (point.y - oy) / 16]), tiles);
  assert.equal(walkPath({ x: ox + 20 * 16, y: oy + 2 * 16 }, now, 0), null);
  assert.equal(walkPath({ x: passos[0]!.x, y: passos[0]!.y }, { ...now, passos: undefined }, 0), null);

  // o bot salvou de novo antes de o boneco chegar: a caminhada de agora segue até o fim e emenda no caminho novo, sem pular
  await move(7, 8);
  const later = await me();
  const halfway = walk.start + walk.step * 3.5;
  const ahead = walkAhead(walk, halfway);
  assert.deepEqual(ahead, walk.points.slice(4));
  const from = { x: (walk.points[3]!.x + walk.points[4]!.x) / 2, y: (walk.points[3]!.y + walk.points[4]!.y) / 2 };
  const chained = walkPath(from, later, halfway, ahead)!;
  const chainedTiles = chained.points.map((point) => [(point.x - ox) / 16, (point.y - oy) / 16]);
  assert.deepEqual(chainedTiles[0], tiles[3], "segue do bloco de trás, no meio do passo");
  assert.equal(chained.start, halfway - chained.step / 2, "com o meio passo já andado: nem pula, nem fica mais lento");
  assert.deepEqual(chainedTiles.slice(1, ahead.length + 1), tiles.slice(4), "termina a caminhada de antes");
  assert.deepEqual(chainedTiles.at(-1), [7, 8]);
  for (let i = 2; i < chainedTiles.length; i++) assert.equal(Math.abs(chainedTiles[i]![0]! - chainedTiles[i - 1]![0]!) + Math.abs(chainedTiles[i]![1]! - chainedTiles[i - 1]![1]!), 1, "um bloco por passo");
  assert.deepEqual(walkAhead(walk, walk.start + walk.step * walk.points.length), [], "terminou: nada à frente");

  // de um mapa para o do lado (Pallet Town para a Route 1) o caminho continua, bloco a bloco
  await move(12, 2);
  await move(12, 38, "MAP_ROUTE1");
  const across = (await me()).passos!;
  assert.ok(across.length >= 4);
  assert.deepEqual([across.at(-1)!.x, across.at(-1)!.y], [ox + 12 * 16, oy - 2 * 16]);
  const crossing = walkPath(across[0]!, await me(), 0)!.points;
  for (let i = 1; i < crossing.length; i++) assert.equal(Math.abs(crossing[i]!.x - crossing[i - 1]!.x) + Math.abs(crossing[i]!.y - crossing[i - 1]!.y), 16, "um bloco por passo na divisa");
  // entrar numa casa não é caminhada
  await move(4, 6, "MAP_PALLET_TOWN_PLAYERS_HOUSE_1F");
  assert.equal((await me()).passos, undefined);
});

test("mapa do site: a conversa adiantou a viagem e o boneco corre pelo caminho até alcançar, sem pular", () => {
  const caminho = Array.from({ length: 20 }, (_, index) => ({ v: "kanto", x: index * 16, y: 0, t: index * 300 }));
  const before = { caminho, saida: 0 };
  const at = (trip: Parameters<typeof pathSpot>[0], now: number) => pathSpot(trip, now)!.x;
  assert.equal(at(before, 1500), 80);
  // 3 s adiantados: a saída fica 3 s mais cedo
  const next = { caminho, saida: -3000 };
  carryLag(before, next, 1500);
  assert.equal(at(next, 1500), 80, "na hora da notícia o boneco está onde estava");
  let last = 80;
  for (let now = 1500; now <= 1500 + CATCH_UP_MS; now += 50) {
    const x = at(next, now);
    assert.ok(x >= last && x - last < 48, "anda para a frente, depressa, sem pular");
    last = x;
  }
  assert.equal(at(next, 1500 + CATCH_UP_MS), at({ caminho, saida: -3000 }, 1500 + CATCH_UP_MS), "alcançou a viagem adiantada");
  // a mesma viagem de novo no meio da corrida não perde o que falta
  const again = { caminho, saida: -3000 };
  carryLag(next, again, 2000);
  assert.equal(at(again, 2000), at(next, 2000));
  // outra viagem (outro começo) não herda nada
  const other = { caminho: caminho.slice(3), saida: -9000 };
  carryLag(next, other, 2000);
  assert.equal("lag" in other, false);
});
