import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test } from "node:test";
import { WebSocket } from "ws";
import { SiteRequests } from "../modules/site/SiteRequests.js";
import { paths } from "../shared/paths.js";
import { authConfig, parseCookies, sessionCookie } from "./auth.js";
import { mapChange } from "./client/map/follow.js";
import { EventBus, LIVE_PROTOCOL, parseClientMessage } from "./live.js";
import { createSite, createSiteServer, type Site } from "./server.js";
import { DEFAULT_LOOK, encodeLook } from "../modules/look/catalog.js";
import { otherAsk } from "./client/map/trip.js";
import { TravelRequests } from "./travel.js";
import { until } from "../testing/until.js";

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

test("TravelRequests: a resposta diz de que pedido é, e a do convite ou do visual não passa por viagem", async () => {
  const requests = new TravelRequests();
  await requests.next(0);
  for (const [body, elsewhere] of [[{ acao: "batalhar", com: "200000000000000002" }, true], [{ acao: "visual", item: encodeLook(DEFAULT_LOOK) }, true], [{ acao: "partir", lugar: "h:VIRIDIAN_CITY" }, false]] as const) {
    const added = requests.add(ASH, body);
    assert.ok("pedido" in added);
    await requests.next(0);
    requests.answer({ resultados: [{ id: added.pedido.id, userId: ASH, erro: "Não deu." }] });
    assert.equal(requests.resultOf(ASH)?.acao, body.acao);
    assert.equal(otherAsk(requests.resultOf(ASH)), elsewhere);
  }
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
  const cookie = sessionCookie(authConfig(ENV)!, { id: ASH, name: "Ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]!;
  // quem entrou pelo Discord e ainda não joga (de outro servidor, o da Misty)
  const visitorCookie = sessionCookie(authConfig(ENV)!, { id: "100000000000000099", name: "Visita", avatar: null, guilds: ["999999999999999999"] }).split(";")[0]!;
  const sync = (players: unknown[]) => fetch(base + "/api/sincronizar", { method: "POST", headers: { authorization: "Bearer token-de-teste", "content-type": "application/json" }, body: JSON.stringify({ players }) });
  const travel = { abilities: { moves: {}, rods: [], items: [] }, repels: [], channel: true };
  const state = { map: "MAP_ROUTE1", player: { x: 12, y: 30, facing: "up", elevation: 3 }, flags: ["FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_VIRIDIAN_CITY"], vars: {}, objectPerm: {}, visited: ["MAP_PALLET_TOWN", "MAP_ROUTE1", "MAP_VIRIDIAN_CITY"] };
  const ash = { userId: ASH, name: "Ash", female: false, guilds: ["111111111111111111"], updatedAt: Date.now(), travel, state };
  const misty = { ...ash, userId: "223456789012345678", name: "Misty", female: true, guilds: ["999999999999999999"], state: { ...state, map: "MAP_PALLET_TOWN", player: { x: 10, y: 10, facing: "down", elevation: 3 } } };
  assert.equal((await sync([ash, misty])).status, 200);
  const bot = new SiteRequests({ url: base, token: "token-de-teste", logger: quiet, waitMs: 5000, handle: async (request) => ({ aviso: "Feito: " + request.acao }) });
  // outro site abrindo o WebSocket com o cookie de quem entrou: recusado
  await assert.rejects(connect(base, cookie, "https://outro.exemplo"));
  // sem login o WebSocket nem abre
  await assert.rejects(connect(base), /401/);
  await assert.rejects(connect(base, "sd_sessao=forjado"), /401/);
  const mine = await connect(base, cookie);
  const anonymous = await connect(base, visitorCookie);
  try {
    // ao conectar: a foto inteira, na hora (todos os jogadores e o próprio estado)
    const hello = await mine.next("hello");
    assert.equal(hello.v, LIVE_PROTOCOL);
    assert.equal(hello.jogadores.length, 2);
    assert.equal(hello.eu.lugar, "Route 1");
    assert.ok(hello.jogadores.every((entry: { id: string }) => /^[0-9a-f]{12}$/.test(entry.id)), "uma chave por jogador, sem o id do Discord");
    assert.ok(!JSON.stringify(hello).includes(ASH));
    assert.equal((await anonymous.next("hello")).eu, null);
    // o telhado e a copa cobrem o boneco como na tela do jogo: o pedaço de cima do mapa dele vai junto, no lugar da vista
    const [here] = hello.jogadores.find((entry: { voce?: boolean }) => entry.voce).tetos;
    assert.match(here.src, /^\/img\/mapa\/acima\/map_route1\.png\?v=/);
    assert.ok(hello.eu.voce.x >= here.x && hello.eu.voce.x < here.x + here.w && hello.eu.voce.y >= here.y && hello.eu.voce.y < here.y + here.h);
    assert.equal(hello.jogadores.find((entry: { voce?: boolean }) => !entry.voce).alto, undefined, "na altura do chão o telhado cobre");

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
    assert.equal(stranger.nome, undefined, "sem dividir um servidor, sem nome");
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
    assert.ok(["map_route1", "map_viridian_city"].every((map) => trip.tetos.some((roof: { src: string }) => roof.src.includes(map + ".png"))), "viajando, os mapas do caminho");
    assert.equal(trip.viagem.saida, now);
    assert.ok(trip.viagem.caminho.length > 10);
    assert.ok(trip.viagem.caminho.every((point: { a?: string }) => point.a === "b"), "a Route 1 e Viridian de Bicycle");
    assert.equal((await fetch(base + "/api/jogadores")).status, 401);
    const listed = (await (await fetch(base + "/api/jogadores", { headers: { cookie: visitorCookie } })).json()) as { jogadores: { viagem?: unknown }[]; agora: number };
    assert.ok(listed.jogadores.some((entry) => entry.viagem) && listed.agora > 0, "a lista também traz a viagem e o relógio do servidor");
    assert.equal((await mine.next("self")).eu.estado, "viajando para Viridian City");

    // um evento ao vivo de qualquer fonte (o barramento): vai para todo mundo ou só para quem é
    site.bus.publish({ type: "event", kind: "pokemon", data: { especie: 25 } });
    assert.deepEqual([(await anonymous.next("event")).kind, (await mine.next("event")).data], ["pokemon", { especie: 25 }]);

    // ação pelo WebSocket -> a busca pendurada do bot recebe na hora -> a resposta volta para quem pediu
    assert.equal((await anonymous.request("viagem", { acao: "cancelar" })).status, 404, "sem jogo não pede");
    assert.equal((await mine.request("voar", {})).status, 400);
    const polling = bot.poll(5000);
    await until(async () => ((await (await fetch(base + "/api/eu/visual", { headers: { cookie } })).json()) as { bot?: boolean }).bot === true);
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

    // o convite para outro treinador: só com quem divide um servidor, e o ID do Discord dele vai para o bot, nunca para o navegador
    const people = ((await (await fetch(base + "/api/jogadores", { headers: { cookie } })).json()) as { jogadores: { id: string; voce?: boolean }[] }).jogadores;
    const other = people.find((entry) => !entry.voce)!.id;
    assert.equal((await mine.request("viagem", { acao: "batalhar", com: other })).status, 404, "a Misty é de outro servidor");
    assert.equal((await mine.request("viagem", { acao: "batalhar", com: misty.userId })).status, 404, "o ID do Discord não serve");
    assert.equal((await mine.request("viagem", { acao: "trocar" })).status, 404);
    await sync([{ ...misty, guilds: ash.guilds, updatedAt: Date.now() + 9 }]);
    const invited: unknown[] = [];
    const inviter = new SiteRequests({ url: base, token: "token-de-teste", logger: quiet, waitMs: 5000, handle: async (request) => (invited.push([request.acao, request.com, request.formato]), { aviso: "Sala aberta.", link: "https://discord.com/channels/1/2/3" }) });
    const waiting = inviter.poll(5000);
    const invite = await mine.request("viagem", { acao: "batalhar", com: other, formato: "double" });
    assert.equal(invite.status, 200);
    assert.ok(!JSON.stringify(invite).includes(misty.userId));
    assert.equal(await waiting, 1);
    assert.deepEqual(invited, [["batalhar", misty.userId, "double"]]);
    const answer = await mine.next("result");
    assert.equal(answer.resultado.link, "https://discord.com/channels/1/2/3");
    assert.ok(!JSON.stringify(answer).includes(misty.userId));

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
    const reply = await site.handle({ method: "GET", pathname: "/img/personagem/" + name + ".png", search: new URLSearchParams(), cookies: parseCookies(sessionCookie(authConfig(ENV)!, { id: ASH, name: "Ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]) });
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

test("mapa: trocou de mapa, o mapa vai junto se você estava olhando o seu boneco; se olhava outro lugar, só avisa", () => {
  const route = { view: "kanto", x: 100, y: 100 };
  const tunnel = { view: "MAP_ROCK_TUNNEL_1F", x: 576, y: 64 };
  const below = { view: "MAP_ROCK_TUNNEL_B1F", x: 528, y: 48 };
  const nothing = { seguir: false, seguindoVoce: false, naTela: false };
  assert.equal(mapChange(route, tunnel, { ...nothing, naTela: true }), "acompanhar", "entrou na caverna com o boneco na tela");
  assert.equal(mapChange(tunnel, below, { ...nothing, seguindoVoce: true }), "acompanhar", "desceu a escada seguindo você");
  assert.equal(mapChange(route, below, { ...nothing, seguir: true }), "acompanhar", "a viagem com o Seguir ligado");
  assert.equal(mapChange(tunnel, below, nothing), "avisar", "estava olhando outro lugar de propósito: fica, com o aviso");
  assert.equal(mapChange(tunnel, { ...tunnel, x: 592 }, { ...nothing, naTela: true }), "nada", "andar no mesmo mapa não é trocar de mapa");
  assert.equal(mapChange(null, tunnel, { ...nothing, naTela: true }), "nada");
});

test("site ao vivo: subiu a escada ou entrou na caverna, o WebSocket leva o mapa novo, a versão nova e o escuro", { skip: !hasAssets && "sem assets (npm run assets)" }, async () => {
  const site: Site = await createSite({ env: ENV });
  const server: Server = createSiteServer(site);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const cookie = sessionCookie(authConfig(ENV)!, { id: ASH, name: "Ash", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]!;
  const visitorCookie = sessionCookie(authConfig(ENV)!, { id: "100000000000000099", name: "Visita", avatar: null, guilds: ["111111111111111111"] }).split(";")[0]!;
  const ash = { userId: ASH, name: "Ash", female: false, guilds: ["111111111111111111"], travel: { abilities: { moves: {}, rods: [], items: [] }, repels: [], channel: true } };
  let clock = Date.now();
  const sync = (map: string, x: number, y: number, flags: string[] = []) =>
    fetch(base + "/api/sincronizar", { method: "POST", headers: { authorization: "Bearer token-de-teste", "content-type": "application/json" }, body: JSON.stringify({ players: [{ ...ash, updatedAt: ++clock, state: { map, player: { x, y, facing: "up", elevation: 3 }, flags, vars: {}, objectPerm: {} } }] }) });
  assert.equal((await sync("MAP_ROUTE10", 8, 18)).status, 200);
  const mine = await connect(base, cookie);
  const other = await connect(base, visitorCookie);
  try {
    const hello = await mine.next("hello");
    assert.equal(hello.eu.voce.view, "kanto");
    await other.next("hello");
    // entrou no Rock Tunnel (a porta): o próprio boneco já vem no mapa novo, com a versão nova (as imagens) e o escuro
    await sync("MAP_ROCK_TUNNEL_1F", 15, 4);
    const inside = (await mine.next("self")).eu;
    assert.equal(inside.voce.view, "MAP_ROCK_TUNNEL_1F");
    assert.equal(inside.mapa, "MAP_ROCK_TUNNEL_1F");
    assert.notEqual(inside.versao, hello.eu.versao, "mapa novo, imagens novas");
    assert.deepEqual(inside.escuro, { raio: 28, alcance: 2 });
    assert.equal(mapChange(hello.eu.voce, inside.voce, { seguir: false, seguindoVoce: false, naTela: true }), "acompanhar");
    // para os outros: só o círculo em volta dele
    const seen = (await other.next("players")).jogadores[0];
    assert.equal(seen.view, "MAP_ROCK_TUNNEL_1F");
    assert.match(seen.luz.src, /^\/img\/mapa\/luz\/[0-9a-f]{12}\.png\?v=15_4_/);
    // andou dentro da caverna: o círculo anda junto (outro endereço)
    await sync("MAP_ROCK_TUNNEL_1F", 15, 6);
    const walked = (await mine.next("self")).eu;
    assert.equal(walked.voce.y - inside.voce.y, 32);
    assert.equal(walked.versao, inside.versao, "andar não muda a versão");
    assert.notEqual((await other.next("players")).jogadores[0].luz.src, seen.luz.src);
    // desceu a escada: outra vista, outra versão, ainda escura
    await sync("MAP_ROCK_TUNNEL_B1F", 33, 2);
    const below = (await mine.next("self")).eu;
    assert.equal(below.voce.view, "MAP_ROCK_TUNNEL_B1F");
    assert.notEqual(below.versao, walked.versao);
    assert.deepEqual(below.escuro, { raio: 28, alcance: 2 });
    // usou Flash: acende para ele (versão nova); os outros continuam vendo só o círculo
    await sync("MAP_ROCK_TUNNEL_B1F", 33, 2, ["FLAG_SYS_FLASH_ACTIVE"]);
    const flash = (await mine.next("self")).eu;
    assert.equal(flash.escuro, null);
    assert.notEqual(flash.versao, below.versao);
    await other.next("players");
    assert.ok((await other.next("players")).jogadores[0].luz);
    // saiu da caverna: o mapa volta para Kanto, sem escuro e sem círculo
    await sync("MAP_ROUTE10", 8, 20);
    const out = (await mine.next("self")).eu;
    assert.deepEqual([out.voce.view, out.escuro], ["kanto", null]);
    const outside = await other.next("players");
    assert.equal(outside.jogadores[0].luz, undefined);
  } finally {
    mine.close();
    other.close();
    server.closeAllConnections();
    server.close();
  }
});
