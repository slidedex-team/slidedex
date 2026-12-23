import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SiteResult } from "../modules/site/SiteRequests.js";
import { paths } from "../shared/paths.js";
import { authConfig, memberGuilds, parseCookies } from "./auth.js";
import { loadStatic } from "./bundle.js";
import { canonicalRedirect } from "./canonical.js";
import { loadCatalog, type Catalog } from "./catalog.js";
import { createCommunity } from "./community.js";
import { createContext } from "./context.js";
import { createSiteData } from "./data.js";
import { FeedStore } from "./feed.js";
import { BadRequest, readBody, send, type Reply, type Route, type SiteRequest } from "./http.js";
import { attachLive, type EventBus, type LiveServer } from "./live.js";
import { buildMapViews, type MapSet } from "./map.js";
import { PlayerStore, type PlayerRecord } from "./players.js";
import { apiRoutes } from "./routes/api.js";
import { authRoutes } from "./routes/auth.js";
import { imageRoutes } from "./routes/images.js";
import { createLive } from "./routes/live.js";
import { pageRoutes } from "./routes/pages.js";
import { LOOK_RENDER, MAP_FILE } from "./shell.js";
import { TravelRequests } from "./travel.js";
import { createViews } from "./views.js";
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
}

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
  const feed = new FeedStore(options.feedFile);
  const ctx = createContext({ env, catalog, maps, players, requests: new TravelRequests(), feed, list: options.accessFile ? new AccessStore(options.accessFile === "memoria" ? undefined : options.accessFile, memberGuilds(env)) : undefined });
  if (ctx.list) ctx.list.onJoin = (userId) => ctx.requests.wakeAccess(userId);
  const views = createViews(ctx);
  const community = createCommunity(ctx, views);
  const data = createSiteData(ctx);
  MAP_FILE.version = data.mapFile().version;
  const live = createLive(ctx, views, data.placeOf);
  const api = apiRoutes(ctx, views, community, data);
  const pages = pageRoutes(ctx, data, api, statics);
  const routes: Route[] = [accessRoutes(ctx, pages.render), api.route, authRoutes(ctx, pages.render), imageRoutes(ctx, views), pages.route];

  async function handle(request: SiteRequest): Promise<Reply> {
    let parts: string[];
    try {
      parts = request.pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
    } catch {
      return pages.notFound(request);
    }
    // o site é só de quem entrou e está no servidor (gate.ts); a tela de entrar, o bot e as imagens fixas passam
    if (isOpen(parts)) {
      const reply = await answer(request, parts);
      // entrar e sair dependem do cookie (quem já entrou vai direto ao site): nunca guardados para outra pessoa
      return ["entrar", "sair", "waitlist", "banido"].includes(parts[0] ?? "") ? privatize(reply) : reply;
    }
    if (ctx.fromBot(request)) return privatize(await answer(request, parts));
    const access = ctx.access(request);
    if ("erro" in access && access.erro === "lista") return privatize(closed(request, parts, access.acesso));
    if ("erro" in access) return privatize(denied(request, parts, access.erro));
    return privatize(await answer(request, parts));
  }

  async function answer(request: SiteRequest, parts: string[]): Promise<Reply> {
    for (const route of routes) {
      const reply = await route(request, parts);
      if (reply) return reply;
    }
    return pages.notFound(request);
  }

  return { catalog, maps, players, feed, handle, bus: ctx.bus, live };
}

/** O site no http nativo: as páginas e a API pelo handle. */
export function siteListener(site: Site): (request: IncomingMessage, response: ServerResponse) => void {
  return (request, response) => {
    const method = request.method ?? "GET";
    if (method !== "GET" && method !== "HEAD" && method !== "POST") {
      response.writeHead(405, { allow: "GET, HEAD, POST" }).end();
      return;
    }
    const official = canonicalRedirect(process.env.SITE_URL, request.headers["x-forwarded-host"]?.toString() ?? request.headers.host, method, request.url ?? "/");
    if (official) {
      response.writeHead(301, { location: official, "cache-control": "public, max-age=3600" }).end();
      return;
    }
    const url = new URL(request.url ?? "/", "http://localhost");
    const closed = new AbortController();
    response.on("close", () => {
      if (!response.writableFinished) closed.abort();
    });
    const body = method === "POST" ? readBody(request) : Promise.resolve(undefined);
    body
      .then((parsed) =>
        site.handle({
          method,
          pathname: url.pathname,
          search: url.searchParams,
          cookies: parseCookies(request.headers.cookie),
          ...(request.headers.authorization ? { authorization: request.headers.authorization } : {}),
          body: parsed,
          signal: closed.signal,
        }),
      )
      .then(
        (reply) => send(request, response, reply),
        (error: unknown) => {
          const bad = error instanceof BadRequest;
          if (!bad) console.error("[site] erro em " + url.pathname, error);
          if (!response.headersSent) response.writeHead(bad ? 400 : 500, { "content-type": "text/plain; charset=utf-8" });
          response.end(bad ? "Pedido inválido." : "Erro interno.");
        },
      );
  };
}

/** O servidor http do site: as páginas, a API e o WebSocket ao vivo (/api/ao-vivo). */
export function createSiteServer(site: Site): Server {
  const server = createServer(siteListener(site));
  attachLive(server, site.live);
  server.on("close", () => site.live.close());
  return server;
}

async function main(): Promise<void> {
  const started = Date.now();
  const storage = path.join(paths.root, "storage", "site");
  const site = await createSite({ playersFile: path.join(storage, "jogadores.json"), feedFile: path.join(storage, "eventos.json"), ...(process.env.SLIDEDEX_ABERTO?.trim() === "1" ? {} : { accessFile: path.join(storage, "acesso.json") }) });
  const port = Number(process.env.PORT ?? 80);
  const server = createSiteServer(site);
  server.listen(port, () =>
    console.log("[site] SlideDex no ar na porta " + port + " (" + site.maps.views.length + " mapas, " + site.players.size + " jogadores, login " + (authConfig() ? "ligado" : "desligado") + ", pronto em " + (Date.now() - started) + " ms)."),
  );
  void site.maps.warm().catch((error: unknown) => console.error("[site] erro ao adiantar os blocos do mapa", error));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
