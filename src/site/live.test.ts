import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test } from "node:test";
import { WebSocket } from "ws";
import { SiteRequests } from "../modules/site/SiteRequests.js";
import { paths } from "../shared/paths.js";
import { authConfig, sessionCookie } from "./auth.js";
import { EventBus, LIVE_PROTOCOL, parseClientMessage } from "./live.js";
import { createSite, createSiteServer, type Site } from "./server.js";
import { TravelRequests } from "./travel.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const ENV = { DISCORD_CLIENT_ID: "123456789012345678", DISCORD_CLIENT_SECRET: "segredo-de-teste", SITE_SYNC_TOKEN: "token-de-teste", SITE_URL: "https://exemplo.test" };
const ASH = "123456789012345678";
const quiet = { debug() {}, info() {}, warn() {}, error() {} } as never;

test("TravelRequests: a busca do bot fica pendurada e sai assim que entra um pedido", async () => {
  const requests = new TravelRequests();
  await requests.next(0);
  const started = Date.now();
  const waiting = requests.next(5000);
  assert.equal(requests.online(started + 60_000), true, "com a busca pendurada o bot conta como no ar");
  setTimeout(() => requests.add(ASH, { acao: "cancelar" }), 30);
  const list = await waiting;
  assert.deepEqual(list.map((entry) => [entry.userId, entry.acao]), [[ASH, "cancelar"]]);
  assert.ok(Date.now() - started < 1000, "não espera o tempo todo");
  // o bot desconectou no meio: o pedido fica para a próxima busca
  const controller = new AbortController();
  const dropped = requests.next(5000, controller.signal);
  controller.abort();
  assert.deepEqual(await dropped, []);
  requests.add(ASH, { acao: "cancelar" });
  assert.equal((await requests.next(0)).length, 1);
  // a resposta do bot avisa na hora
  const seen: string[] = [];
  requests.onResult = (result) => seen.push(result.id + ":" + (result.aviso ?? ""));
  requests.answer({ resultados: [{ id: "z9", userId: ASH, aviso: "Feito." }] });
  assert.deepEqual(seen, ["z9:Feito."]);
});

test("EventBus e o protocolo: qualquer fonte publica, um ouvinte com erro não atrapalha os outros", () => {
  const bus = new EventBus<string>();
  const got: string[] = [];
  const error = console.error;
  console.error = () => {};
  try {
    bus.subscribe(() => {
      throw new Error("caiu");
    });
    const leave = bus.subscribe((event) => got.push(event.type));
    bus.publish({ type: "players", records: ["a"] });
    bus.publish({ type: "event", kind: "pokemon", data: { especie: 25 } });
    leave();
    bus.publish({ type: "players", records: [] });
  } finally {
    console.error = error;
  }
  assert.deepEqual(got, ["players", "event"]);
  assert.deepEqual(parseClientMessage('{"type":"action","id":"1","action":"viagem","body":{"acao":"cancelar"}}'), { type: "action", id: "1", action: "viagem", body: { acao: "cancelar" } });
  assert.deepEqual(parseClientMessage('{"type":"ping"}'), { type: "ping" });
  assert.equal(parseClientMessage("lixo"), undefined);
  assert.equal(parseClientMessage('{"type":"action","id":1,"action":"viagem"}'), undefined);
});

/** Um navegador de mentira: o WebSocket de /api/ao-vivo, com cada mensagem guardada assim que chega. */
async function connect(base: string, cookie?: string, origin = base) {
  const socket = new WebSocket(base.replace("http", "ws") + "/api/ao-vivo", { headers: { ...(cookie ? { cookie } : {}), origin } });
  const queue: { type: string; at: number; [key: string]: any }[] = [];
  socket.on("message", (data) => queue.push({ ...JSON.parse(data.toString()), at: Date.now() }));
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const next = async (type: string, timeout = 3000) => {
    const limit = Date.now() + timeout;
    for (;;) {
      const index = queue.findIndex((entry) => entry.type === type);
      if (index >= 0) return queue.splice(index, 1)[0]!;
      if (Date.now() > limit) throw new Error("sem a mensagem " + type);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };
  let counter = 0;
  const request = async (action: string, body: unknown) => {
    const id = String(++counter);
    socket.send(JSON.stringify({ v: LIVE_PROTOCOL, type: "action", id, action, body }));
    for (;;) {
      const reply = await next("reply");
      if (reply.id === id) return reply;
    }
  };
  return { socket, next, request, close: () => socket.terminate() };
}

test("site ao vivo: WebSocket com bike, surf e viagem de todos, ações com resposta, long-poll do bot", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site: Site = await createSite({ env: ENV });
  const server: Server = createSiteServer(site);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const cookie = sessionCookie(authConfig(ENV)!, { id: ASH, name: "Ash", avatar: null }).split(";")[0]!;
  const sync = (players: unknown[]) => fetch(base + "/api/sincronizar", { method: "POST", headers: { authorization: "Bearer token-de-teste", "content-type": "application/json" }, body: JSON.stringify({ players }) });
  const travel = { abilities: { moves: {}, rods: [], items: [] }, repels: [], channel: true };
  const state = { map: "MAP_ROUTE1", player: { x: 12, y: 30, facing: "up", elevation: 3 }, flags: ["FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_VIRIDIAN_CITY"], vars: {}, objectPerm: {}, visited: ["MAP_PALLET_TOWN", "MAP_ROUTE1", "MAP_VIRIDIAN_CITY"] };
  const ash = { userId: ASH, name: "Ash", female: false, guilds: ["111111111111111111"], updatedAt: Date.now(), travel, state };
  const misty = { ...ash, userId: "223456789012345678", name: "Misty", female: true, guilds: ["999999999999999999"], state: { ...state, map: "MAP_PALLET_TOWN", player: { x: 10, y: 10, facing: "down", elevation: 3 } } };
  assert.equal((await sync([ash, misty])).status, 200);
  const bot = new SiteRequests({ url: base, token: "token-de-teste", logger: quiet, waitMs: 5000, handle: async (request) => ({ aviso: "Feito: " + request.acao }) });
  // outro site abrindo o WebSocket com o cookie de quem entrou: recusado
  await assert.rejects(connect(base, cookie, "https://outro.exemplo"));
  const mine = await connect(base, cookie);
  const anonymous = await connect(base);
  try {
    // ao conectar: a foto inteira, na hora (todos os jogadores e o próprio estado)
    const hello = await mine.next("hello");
    assert.equal(hello.v, LIVE_PROTOCOL);
    assert.equal(hello.jogadores.length, 2);
    assert.equal(hello.eu.lugar, "Route 1");
    assert.ok(hello.jogadores.every((entry: { id: string }) => /^[0-9a-f]{12}$/.test(entry.id)), "uma chave por jogador, sem o id do Discord");
    assert.ok(!JSON.stringify(hello).includes(ASH));
    assert.equal((await anonymous.next("hello")).eu, null);

    // o bot salvou: o jogador de Bicycle chega a quem está com o mapa aberto, com o estado, sem esperar
    const sent = Date.now();
    const biking = { ...ash, updatedAt: Date.now() + 1, state: { ...state, flags: [...state.flags, "FLAG_GOT_BICYCLE"], player: { ...state.player, y: 29 } } };
    await sync([biking]);
    const moved = await mine.next("players");
    assert.ok(moved.at - sent < 500, "chega em menos de meio segundo (foi " + (moved.at - sent) + " ms)");
    assert.deepEqual(moved.jogadores.map((entry: { voce?: boolean; forma?: string; estado?: string; nome?: string }) => [entry.voce, entry.forma, entry.estado, entry.nome]), [[true, "bike", "de Bicycle", "Ash"]]);
    const self = await mine.next("self");
    assert.equal(self.eu.estado, "de Bicycle");
    assert.equal(self.eu.voce.y - hello.eu.voce.y, -16, "a posição nova vem na mensagem");
    assert.notEqual(self.eu.versao, hello.eu.versao, "a flag nova muda a história (a imagem do mapa)");
    const stranger = (await anonymous.next("players")).jogadores[0];
    assert.equal(stranger.nome, undefined, "sem login, sem nome");
    assert.equal(stranger.forma, "bike");
    await sync([{ ...biking, updatedAt: Date.now() + 1, state: { ...biking.state, player: { ...state.player, y: 27, facing: "left" } } }]);
    const step = await mine.next("self");
    assert.equal(step.eu.voce.y - self.eu.voce.y, -32);
    assert.equal(step.eu.versao, self.eu.versao, "andar não muda a imagem do mapa (o boneco é desenhado por cima)");
    assert.equal((await mine.next("players")).jogadores[0].lado, "left");
    await anonymous.next("players");

    // surfando
    await sync([{ ...misty, updatedAt: Date.now() + 2, state: { ...misty.state, surfing: true } }]);
    const surf = (await mine.next("players")).jogadores[0];
    assert.deepEqual([surf.forma, surf.estado, surf.nome, surf.voce], ["surf", "surfando", undefined, undefined]);
    await anonymous.next("players");
    // em batalha: o balão em cima do boneco (e o estado) para todo mundo
    await sync([{ ...misty, updatedAt: Date.now() + 3, activity: "selvagem", state: { ...misty.state, surfing: true } }]);
    const fighting = (await anonymous.next("players")).jogadores[0];
    assert.deepEqual([fighting.balao, fighting.estado, fighting.forma], ["selvagem", "em batalha contra um Pokémon selvagem", "surf"]);
    await sync([{ ...misty, updatedAt: Date.now() + 4, activity: "voar", state: { ...misty.state, map: "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F", player: { x: 7, y: 6, facing: "up", elevation: 3 } } }]);
    const healing = (await anonymous.next("players")).jogadores[0];
    assert.deepEqual([healing.balao, healing.estado], ["centro", "no Centro Pokémon"], "atividade desconhecida não passa; no Centro, o balão do Centro");
    await mine.next("players");
    await mine.next("players");

    // viajando (outra pessoa também vê): o caminho com os horários e de Bicycle onde a viagem vai de Bicycle
    const now = Date.now();
    const journey = { key: "h:VIRIDIAN_CITY", label: "Viridian City", map: "MAP_VIRIDIAN_CITY", channelId: "1", guildId: null, clock: now, until: now + 60_000, eta: now + 60_000, steps: 0, startedAt: now };
    await sync([{ ...biking, updatedAt: Date.now() + 3, state: { ...biking.state, journey } }]);
    const trip = (await anonymous.next("players")).jogadores[0];
    assert.equal(trip.estado, "viajando para Viridian City");
    assert.equal(trip.balao, "viagem");
    assert.equal(trip.viagem.destino, "Viridian City");
    assert.equal(trip.viagem.saida, now);
    assert.ok(trip.viagem.caminho.length > 10);
    assert.ok(trip.viagem.caminho.every((point: { a?: string }) => point.a === "b"), "a Route 1 e Viridian de Bicycle");
    const listed = (await (await fetch(base + "/api/jogadores")).json()) as { jogadores: { viagem?: unknown }[]; agora: number };
    assert.ok(listed.jogadores.some((entry) => entry.viagem) && listed.agora > 0, "a lista também traz a viagem e o relógio do servidor");
    assert.equal((await mine.next("self")).eu.estado, "viajando para Viridian City");

    // um evento ao vivo de qualquer fonte (o barramento): vai para todo mundo ou só para quem é
    site.bus.publish({ type: "event", kind: "pokemon", data: { especie: 25 } });
    assert.deepEqual([(await anonymous.next("event")).kind, (await mine.next("event")).data], ["pokemon", { especie: 25 }]);

    // ação pelo WebSocket -> a busca pendurada do bot recebe na hora -> a resposta volta para quem pediu
    assert.equal((await anonymous.request("viagem", { acao: "cancelar" })).status, 401, "sem login não pede");
    assert.equal((await mine.request("voar", {})).status, 400);
    const polling = bot.poll(5000);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const clicked = Date.now();
    const posted = await mine.request("viagem", { acao: "cancelar" });
    assert.equal(posted.status, 200);
    assert.equal(posted.body.ok, true);
    assert.equal(await polling, 1);
    const result = await mine.next("result");
    assert.equal(result.resultado.id, posted.body.pedido.id);
    assert.equal(result.resultado.aviso, "Feito: cancelar");
    assert.ok(result.at - clicked < 500, "clique no site -> bot -> resposta no navegador em menos de meio segundo (foi " + (result.at - clicked) + " ms)");
    await assert.rejects(anonymous.next("result", 200), "a resposta só vai para quem pediu");

    // caiu e voltou: a foto inteira de novo, já com o estado de agora
    mine.close();
    const again = await connect(base, cookie);
    const back = await again.next("hello");
    assert.equal(back.eu.estado, "viajando para Viridian City");
    assert.equal(back.jogadores.length, 2);
    again.close();
  } finally {
    mine.close();
    anonymous.close();
    bot.stop();
    server.closeAllConnections();
    server.close();
  }
});

test("site: o boneco de Bicycle e surfando (com a prancha), parado e andando", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site = await createSite({ env: ENV });
  const size = async (name: string) => {
    const reply = await site.handle({ method: "GET", pathname: "/img/personagem/" + name + ".png", search: new URLSearchParams(), cookies: {} });
    return reply.status === 200 ? [reply.body.readUInt32BE(16), reply.body.readUInt32BE(20)] : reply.status;
  };
  assert.deepEqual(await size("red-left-bike"), [32, 32]);
  assert.deepEqual(await size("green-up-bike-andando"), [128, 32]);
  assert.deepEqual(await size("red-down-surf"), [32, 40]);
  assert.deepEqual(await size("green-right-surf-andando"), [64, 40]);
  assert.deepEqual(await size("red-left-andando"), [64, 32]);
  assert.equal(await size("red-left-voar"), 404);
  assert.equal(await size("red-left-bike-zz"), 404);
  site.live.close();
});
