import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stop as stopEsbuild } from "esbuild";
import sharp from "sharp";
import { limitImages } from "../modules/campaign/render.js";
import { forgetWorld } from "../modules/campaign/world.js";
import type { SiteResult } from "../modules/site/SiteRequests.js";
import { paths } from "../shared/paths.js";
import { authConfig, memberGuilds, parseCookies } from "./auth.js";
import { loadStatic } from "./bundle.js";
import { canonicalRedirect, tidyPath } from "./canonical.js";
import { loadCatalog, type Catalog } from "./catalog.js";
import { createCommunity } from "./community.js";
import { createContext, inWorld } from "./context.js";
import { createSiteData, type SiteData } from "./data.js";
import { FeedStore } from "./feed.js";
import { clientIp, requestUrl, sameOrigin, type Limits } from "./guard.js";
import { BadRequest, BOT_BODY, BROWSER_BODY, htmlReply, json, PRIVATE, readBody, redirect, send, type Reply, type Route, type SiteRequest } from "./http.js";
import { attachLive, type EventBus, type LiveServer } from "./live.js";
import { buildMapViews, type MapSet } from "./map.js";
import { PlayerStore, type PlayerRecord } from "./players.js";
import { adminRoutes } from "./routes/admin.js";
import { apiRoutes } from "./routes/api.js";
import { authRoutes } from "./routes/auth.js";
import { imageRoutes } from "./routes/images.js";
import { createLive } from "./routes/live.js";
import { pageRoutes } from "./routes/pages.js";
import { LOOK_RENDER, MAP_FILE } from "./shell.js";
import { TravelRequests } from "./travel.js";
import { createViews, type SiteViews } from "./views.js";
import { AccessStore } from "./access.js";
import { closed, denied, isOpen, privatize } from "./gate.js";
import { accessRoutes } from "./routes/access.js";

export type { Reply, SiteRequest } from "./http.js";
export { playerStatus } from "./status.js";

/**
 * O site do SlideDex: monta o contexto (jogo, mapas, jogadores, login, ao vivo) e passa cada pedido pelas rotas de cada
 * assunto: a API em JSON (routes/api.ts), entrar e sair (routes/auth.ts), as imagens (routes/images.ts) e as páginas (a
 * casca que o React desenha, routes/pages.ts) com os arquivos de /static. O ao vivo (WebSocket em /api/ao-vivo) fica em
 * routes/live.ts.
 */
export interface Site {
  catalog: Catalog;
  maps: MapSet;
  players: PlayerStore;
  feed: FeedStore;
  handle(request: SiteRequest): Promise<Reply>;
  /** De quem é o pedido, antes de ler o corpo: o bot (pelo token) ou a conta da sessão. */
  visitor(request: Pick<SiteRequest, "cookies" | "authorization">): { bot: boolean; userId?: string };
  limits: Limits;
  /** O endereço oficial (SITE_URL). */
  url: string | undefined;
  /** O barramento ao vivo: qualquer fonte publica aqui (o envio do bot, depois o LISTEN/NOTIFY do banco). */
  bus: EventBus<PlayerRecord, SiteResult & { at: number }>;
  /** Os WebSockets dos navegadores (/api/ao-vivo). */
  live: LiveServer<PlayerRecord, SiteResult & { at: number }>;
}

export interface SiteOptions {
  env?: NodeJS.ProcessEnv;
  /** arquivo onde o progresso dos jogadores fica salvo (undefined: só em memória) */
  playersFile?: string;
  /** arquivo onde ficam os últimos acontecimentos do "Acontecendo" (undefined: só em memória) */
  feedFile?: string;
  /** O teste fechado: o arquivo da lista de quem pode entrar ("memoria": sem arquivo). Sem isso, o site abre para quem está no servidor. */
  accessFile?: string;
  /** SLIDEDEX_ABERTO=1: aberto para todo mundo sem esperar o bot (o .adm portas faz o mesmo sem reiniciar). */
  open?: boolean;
  /** Depois de quanto tempo sem ninguém de Hoenn no site o mundo de lá sai da memória. */
  hoennRestMs?: number;
  /** No ar: o mundo de Hoenn sobe junto com o site e fica (quem joga lá não espera a página). */
  keepHoenn?: boolean;
}

/** Os jogadores de Hoenn ficam num arquivo ao lado do de Kanto. */
const hoennFile = (file: string | undefined) => file?.replace(/\.json$/, "-hoenn.json");

/** Muda quando muda a foto ou o boneco do mapa da Leaf com visual: as folhas de data/look e o código que recorta e monta os dois. */
function lookRenderVersion(): string {
  const hash = createHash("sha1");
  const lookDir = paths.resolve("data/look");
  const here = path.dirname(fileURLToPath(import.meta.url));
  const files = [
    ...readdirSync(lookDir).sort().map((name) => path.join(lookDir, name)),
    ...["catalog", "color", "render", "overworld", "red"].map((name) => path.join(here, "../modules/look", name + path.extname(fileURLToPath(import.meta.url)))),
  ];
  for (const file of files) {
    try {
      hash.update(readFileSync(file));
    } catch {
      hash.update(file);
    }
  }
  return hash.digest("hex").slice(0, 10);
}

export async function createSite(options: SiteOptions = {}): Promise<Site> {
  const env = options.env ?? process.env;
  LOOK_RENDER.version = lookRenderVersion();
  const [catalog, statics] = await Promise.all([loadCatalog(), loadStatic()]);
  const maps = await buildMapViews(catalog);
  const players = new PlayerStore(options.playersFile);
  const hoennPlayers = new PlayerStore(hoennFile(options.playersFile), "hoenn");
  const saves = { kanto: players, hoenn: hoennPlayers };
  const feed = new FeedStore(options.feedFile);
  const ctx = createContext({ env, catalog, maps, players, hoenn: hoennPlayers, requests: new TravelRequests(), feed, list: options.accessFile ? new AccessStore(options.accessFile === "memoria" ? undefined : options.accessFile, memberGuilds(env), options.open) : undefined });
  if (ctx.list) ctx.list.onJoin = (userId) => ctx.requests.wakeAccess(userId);
  const views = createViews(ctx);
  const community = createCommunity(ctx, views);
  const data = createSiteData(ctx);
  MAP_FILE.version = data.mapFile().version;
  /**
   * O mundo de Hoenn: montar leva uns segundos. No ar ele fica sempre pronto (keepHoenn, uns 40 MB), para ninguém
   * esperar a página; sem isso, só é montado quando alguém que joga lá abre o site e sai depois de um descanso.
   */
  let hoenn: { views: SiteViews; place: SiteData["placeOf"]; routes: Route[] } | undefined;
  let opening: Promise<NonNullable<typeof hoenn>> | undefined;
  let hoennUsed = 0;
  const openHoenn = () => {
    hoennUsed = Date.now();
    opening ??= (async () => {
      const there = await loadCatalog("hoenn", catalog);
      const world = inWorld(ctx, { catalog: there, maps: await buildMapViews(there), players: hoennPlayers });
      const hoennViews = createViews(world);
      const hoennData = createSiteData(world, { npcIndex: data.npcIndex });
      const own = createCommunity(world, hoennViews);
      // o ranking e os outros treinadores são os de Kanto; o próprio perfil é o do save em que a pessoa joga
      const hoennCommunity: typeof community = {
        ...community,
        profile(record, viewer, now) {
          const mine = record.userId === viewer ? hoennPlayers.get(viewer) : undefined;
          const shown = community.profile(record, viewer, now);
          // quem joga em Kanto não está no mapa de Hoenn
          if (!mine) return { ...shown, jogador: null };
          const profile = own.profile(mine, viewer, now);
          return { ...profile, nome: record.name, ...("placar" in profile && profile.placar ? { placar: { ...profile.placar, posicoes: { passos: null, pokedex: null, semana: "placar" in shown ? (shown.placar?.posicoes.semana ?? null) : null } } } : {}) };
        },
      };
      const hoennApi = apiRoutes(world, hoennViews, hoennCommunity, hoennData);
      const hoennPages = pageRoutes(world, hoennData, hoennApi, statics, hoennViews);
      hoenn = { views: hoennViews, place: hoennData.placeOf, routes: [accessRoutes(world, hoennPages.render), adminRoutes(world, saves, hoennPages.render), hoennApi.route, authRoutes(world, hoennPages.render), imageRoutes(world, hoennViews), hoennPages.route] };
      return hoenn;
    })();
    opening.catch(() => (opening = undefined));
    return opening;
  };
  const live = createLive(ctx, { kanto: { views, place: data.placeOf }, hoenn: () => hoenn, openHoenn, hoennPlayers });
  // sem ninguém de Hoenn há um tempo (nem com a página aberta), o mundo de lá sai da memória e volta no próximo pedido
  const restMs = options.hoennRestMs ?? 15 * 60_000;
  if (options.keepHoenn) setTimeout(() => void openHoenn().catch((error: unknown) => console.error("[site] erro ao adiantar Hoenn", error)), 3000).unref();
  else setInterval(() => {
    if (!hoenn || Date.now() - hoennUsed < restMs || live.some((userId) => ctx.regionOf(userId) === "hoenn")) return;
    hoenn = opening = undefined;
    forgetWorld("hoenn");
    // com o site parado o V8 não limparia tão cedo (--expose-gc, no START do site)
    globalThis.gc?.();
  }, Math.min(restMs, 60_000)).unref();
  const api = apiRoutes(ctx, views, community, data);
  const pages = pageRoutes(ctx, data, api, statics, views);
  const kantoRoutes: Route[] = [accessRoutes(ctx, pages.render), adminRoutes(ctx, saves, pages.render), api.route, authRoutes(ctx, pages.render), imageRoutes(ctx, views), pages.route];
  /** De quem é o pedido: o de quem entrou ou, no mapa da viagem que o bot busca, o do jogador do endereço. */
  const regionOf = (request: SiteRequest, parts: string[]) => {
    if (request.method === "POST" && !request.pathname.startsWith("/api/eu/")) return "kanto";
    if (request.pathname === "/api/eu/visual") return "kanto";
    if (parts[0] === "img" && parts[1] === "viagem") return ctx.regionOf(parts[2]?.replace(/\.png$/, ""));
    // o mapa é o de quem vê; as outras imagens têm o mesmo endereço para todo mundo, e só as de Hoenn saem do mundo de lá
    if (parts[0] === "img" && parts[1] !== "mapa" && parts[2] !== "hoenn") return "kanto";
    return ctx.regionOf(ctx.user(request)?.id);
  };

  async function handle(request: SiteRequest): Promise<Reply> {
    let parts: string[];
    try {
      parts = request.pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
    } catch {
      return pages.notFound(request);
    }
    const tidy = request.method === "GET" ? tidyPath(parts) : undefined;
    if (tidy) return redirect(tidy + (request.search.size ? "?" + request.search.toString() : ""));
    // o site é só de quem entrou e está no servidor (gate.ts); a tela de entrar, o bot e as imagens fixas passam
    if (isOpen(parts)) {
      const reply = await answer(request, parts);
      // entrar, sair e o tutorial (com o cabeçalho de quem entrou) dependem do cookie: nunca guardados para outra pessoa
      return ["entrar", "sair", "waitlist", "banido", "tutorial"].includes(parts[0] ?? "") ? privatize(reply) : reply;
    }
    if (ctx.fromBot(request)) return privatize(await answer(request, parts));
    const access = ctx.access(request);
    if ("erro" in access && access.erro === "lista") return privatize(closed(request, parts, access.acesso));
    if ("erro" in access) return privatize(denied(request, parts, access.erro));
    return privatize(await answer(request, parts));
  }

  async function answer(request: SiteRequest, parts: string[]): Promise<Reply> {
    for (const route of regionOf(request, parts) === "hoenn" ? (await openHoenn()).routes : kantoRoutes) {
      const reply = await route(request, parts);
      if (reply) return reply;
    }
    return pages.notFound(request);
  }

  const visitor: Site["visitor"] = (request) => {
    if (ctx.fromBot(request)) return { bot: true };
    const userId = ctx.user(request)?.id;
    return { bot: false, ...(userId ? { userId } : {}) };
  };
  return { catalog, maps, players, feed, handle, visitor, limits: ctx.limits, url: env.SITE_URL, bus: ctx.bus, live };
}

/** Quem passou do ritmo (guard.ts): a API responde com o motivo, a página com um recado curto. */
function tooMany(pathname: string, seconds: number): Reply {
  const erro = "Muitos pedidos de uma vez. Tente de novo em " + seconds + (seconds === 1 ? " segundo." : " segundos.");
  const reply = pathname.startsWith("/api/") || pathname.startsWith("/img/") ? json({ erro }, 429) : htmlReply('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>SlideDex</title><p>' + erro + "</p></html>", 429, PRIVATE);
  return { ...reply, headers: { "retry-after": String(seconds) } };
}

/** Quanto esperar para atender este pedido (0: agora). */
function waitFor(site: Site, request: IncomingMessage, pathname: string, visitor: { bot: boolean; userId?: string }): number {
  if (visitor.bot) return 0;
  const { account, ip, login, change } = site.limits;
  const from = clientIp(request);
  const wait = visitor.userId ? account.take(visitor.userId) : ip.take(from);
  if (wait) return wait;
  if (pathname.startsWith("/entrar/")) return login.take(from);
  return request.method === "POST" ? change.take(visitor.userId ?? from) : 0;
}

/** O site no http nativo: as páginas e a API pelo handle. Nenhum pedido, por pior que venha, derruba o site. */
export function siteListener(site: Site): (request: IncomingMessage, response: ServerResponse) => void {
  const answer = listen(site);
  return (request, response) => {
    try {
      answer(request, response);
    } catch (error) {
      console.error("[site] erro ao receber um pedido", error);
      if (!response.headersSent) response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      response.end();
    }
  };
}

function listen(site: Site): (request: IncomingMessage, response: ServerResponse) => void {
  return (request, response) => {
    const method = request.method ?? "GET";
    if (method !== "GET" && method !== "HEAD" && method !== "POST") {
      response.writeHead(405, { allow: "GET, HEAD, POST" }).end();
      return;
    }
    const url = requestUrl(request);
    if (!url) {
      response.writeHead(400, { "content-type": "text/plain; charset=utf-8", connection: "close" }).end("Pedido inválido.");
      return;
    }
    const official = canonicalRedirect(process.env.SITE_URL, request.headers["x-forwarded-host"]?.toString() ?? request.headers.host, method, request.url ?? "/");
    if (official) {
      response.writeHead(301, { location: official, "cache-control": "public, max-age=3600" }).end();
      return;
    }
    const cookies = parseCookies(request.headers.cookie);
    const authorization = request.headers.authorization;
    const visitor = site.visitor({ cookies, ...(authorization ? { authorization } : {}) });
    const seconds = waitFor(site, request, url.pathname, visitor);
    if (seconds) return send(request, response, tooMany(url.pathname, seconds));
    if (method === "POST" && !visitor.bot && !sameOrigin(request.headers, site.url)) return send(request, response, json({ erro: "Esse pedido não veio do SlideDex." }, 403));
    const closed = new AbortController();
    response.on("close", () => {
      if (!response.writableFinished) closed.abort();
    });
    const body = method === "POST" ? readBody(request, visitor.bot ? BOT_BODY : BROWSER_BODY) : Promise.resolve(undefined);
    body
      .then((parsed) =>
        site.handle({
          method,
          pathname: url.pathname,
          search: url.searchParams,
          cookies,
          ...(authorization ? { authorization } : {}),
          body: parsed,
          signal: closed.signal,
        }),
      )
      .then((reply) => send(request, response, reply))
      .catch((error: unknown) => {
        const bad = error instanceof BadRequest;
        if (!bad) console.error("[site] erro em " + url.pathname, error);
        if (!response.headersSent) response.writeHead(bad ? error.status : 500, { "content-type": "text/plain; charset=utf-8", ...(bad ? { connection: "close" } : {}) });
        response.end(bad ? "Pedido inválido." : "Erro interno.");
      });
  };
}

/** O servidor http do site: as páginas, a API e o WebSocket ao vivo (/api/ao-vivo). */
export function createSiteServer(site: Site): Server {
  // um pedido que demora mais que isso para chegar inteiro está só segurando a conexão
  const server = createServer({ headersTimeout: 15_000, requestTimeout: 30_000 }, siteListener(site));
  attachLive(server, site.live);
  server.on("close", () => site.live.close());
  return server;
}

/** Quanto dos mapas abertos (para desenhar os blocos) o site guarda; o bot guarda 64 MB. */
const IMAGE_BUDGET = 48 * 1024 * 1024;

async function main(): Promise<void> {
  const started = Date.now();
  // um erro que escapou de todo try fica no log e o site segue no ar para os outros
  process.on("unhandledRejection", (error) => console.error("[site] promessa rejeitada sem tratamento", error));
  process.on("uncaughtException", (error) => console.error("[site] exceção sem tratamento", error));
  // as imagens abertas já ficam na memória do site (render.ts): a cópia que o sharp guardaria é só peso
  sharp.cache(false);
  limitImages(IMAGE_BUDGET);
  const storage = path.join(paths.root, "storage", "site");
  const site = await createSite({ playersFile: path.join(storage, "jogadores.json"), feedFile: path.join(storage, "eventos.json"), accessFile: path.join(storage, "acesso.json"), open: process.env.SLIDEDEX_ABERTO?.trim() === "1", keepHoenn: true });
  // o esbuild só monta o app e carrega o código na subida; o processo dele ficaria aberto com uns 50 MB
  await stopEsbuild();
  const port = Number(process.env.PORT ?? 80);
  const server = createSiteServer(site);
  server.listen(port, () =>
    console.log("[site] SlideDex no ar na porta " + port + " (" + site.maps.views.length + " mapas, " + site.players.size + " jogadores, login " + (authConfig() ? "ligado" : "desligado") + ", pronto em " + (Date.now() - started) + " ms)."),
  );
  void site.maps.warm().catch((error: unknown) => console.error("[site] erro ao adiantar os blocos do mapa", error));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
