import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { paths } from "../shared/paths.js";
import { loadCatalog, type Catalog } from "./catalog.js";
import { buildMapViews, type MapView } from "./map.js";
import { commandsPage, homePage, itemPage, itemsPage, mapPage, movePage, movesPage, notFoundPage, pokedexPage, pokemonPage } from "./pages.js";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");

interface Reply {
  status: number;
  type: string;
  body: Buffer;
  gzip?: Buffer;
  cache: string;
}

const HTML_CACHE = "public, max-age=300";
const ASSET_CACHE = "public, max-age=86400";

function textReply(body: string, type: string, status = 200, cache = HTML_CACHE): Reply {
  const buffer = Buffer.from(body, "utf8");
  return { status, type, body: buffer, gzip: gzipSync(buffer), cache };
}

const POKEMON_FILES: Record<string, string> = {
  front: "firered-leafgreen/front.png",
  "front-shiny": "firered-leafgreen/front-shiny.png",
  back: "firered-leafgreen/back.png",
  "back-shiny": "firered-leafgreen/back-shiny.png",
  animated: "emerald/front-animated.png",
  "animated-shiny": "emerald/front-shiny-animated.png",
  icon: "icon.png",
};

const STATIC_TYPES: Record<string, string> = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8" };

export interface Site {
  catalog: Catalog;
  views: MapView[];
  handle(pathname: string, search: URLSearchParams): Promise<Reply>;
}

export async function createSite(): Promise<Site> {
  const catalog = await loadCatalog();
  const views = await buildMapViews(catalog);
  const viewById = new Map(views.map((view) => [view.id, view]));
  const pages = new Map<string, Reply>();
  const files = new Map<string, Promise<Reply | undefined>>();

  const cachedPage = (key: string, build: () => string | undefined): Reply | undefined => {
    const hit = pages.get(key);
    if (hit) return hit;
    const body = build();
    if (body === undefined) return undefined;
    const reply = textReply(body, "text/html; charset=utf-8");
    pages.set(key, reply);
    return reply;
  };

  const file = (key: string, absolute: string, type: string, cache = ASSET_CACHE) => {
    let hit = files.get(key);
    if (!hit) {
      hit = readFile(absolute).then(
        (body) => (type.startsWith("text/") ? { status: 200, type, body, gzip: gzipSync(body), cache } : { status: 200, type, body, cache }),
        () => undefined,
      );
      files.set(key, hit);
    }
    return hit;
  };

  const notFound = () => ({ ...cachedPage("404", notFoundPage)!, status: 404 });

  async function handle(pathname: string): Promise<Reply> {
    const parts = pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
    const [section, slug, extra] = parts;
    if (!section) return cachedPage("/", () => homePage(catalog))!;
    if (parts.length === 1) {
      if (section === "pokedex") return cachedPage("/pokedex", () => pokedexPage(catalog))!;
      if (section === "golpes") return cachedPage("/golpes", () => movesPage(catalog))!;
      if (section === "itens") return cachedPage("/itens", () => itemsPage(catalog))!;
      if (section === "comandos") return cachedPage("/comandos", () => commandsPage())!;
      if (section === "mapa") return cachedPage("/mapa", () => mapPage(views))!;
      if (section === "saude") return textReply("ok", "text/plain; charset=utf-8", 200, "no-store");
    }
    if (parts.length === 2 && slug) {
      if (section === "pokedex") {
        const species = catalog.speciesBySlug.get(slug) ?? (/^\d+$/.test(slug) ? catalog.data.species(Number(slug)) : undefined);
        if (species) return cachedPage("/pokedex/" + species.name, () => pokemonPage(catalog, species))!;
      }
      if (section === "golpes") {
        const move = catalog.moveByName.get(slug);
        if (move) return cachedPage("/golpes/" + move.name, () => movePage(catalog, move))!;
      }
      if (section === "itens") {
        const item = catalog.itemByName.get(slug);
        if (item) return cachedPage("/itens/" + item.name, () => itemPage(catalog, item))!;
      }
      if (section === "static" && /^[a-z-]+\.(css|js)$/.test(slug)) {
        const reply = await file("static/" + slug, path.join(PUBLIC, slug), STATIC_TYPES[path.extname(slug)]!, "public, max-age=600");
        if (reply) return reply;
      }
    }
    if (section === "img" && parts.length === 3 && slug && extra?.endsWith(".png")) {
      const name = extra.slice(0, -4);
      if (slug === "item") {
        const item = catalog.itemByName.get(name);
        const icon = item && catalog.itemIcon(item);
        const reply = icon && (await file("item/" + name, paths.resolve(icon), "image/png"));
        if (reply) return reply;
      }
      if (slug === "map") {
        const view = viewById.get(name);
        if (view) return { status: 200, type: "image/png", body: view.png, cache: ASSET_CACHE };
      }
    }
    if (section === "img" && slug === "pokemon" && parts.length === 4 && parts[3]?.endsWith(".png")) {
      const species = catalog.speciesBySlug.get(extra!);
      const kind = POKEMON_FILES[parts[3].slice(0, -4)];
      const sprite = species && catalog.spriteSlug(species);
      if (sprite && kind) {
        const reply = await file("pokemon/" + species.name + "/" + kind, path.join(paths.assets, "pokemon", sprite, "default", kind), "image/png");
        if (reply) return reply;
      }
    }
    return notFound();
  }

  return { catalog, views, handle: (pathname) => handle(pathname) };
}

function send(request: IncomingMessage, response: ServerResponse, reply: Reply): void {
  const gzip = reply.gzip && /\bgzip\b/.test(String(request.headers["accept-encoding"] ?? ""));
  const body = gzip ? reply.gzip! : reply.body;
  response.writeHead(reply.status, {
    "content-type": reply.type,
    "content-length": body.length,
    "cache-control": reply.cache,
    "x-content-type-options": "nosniff",
    ...(gzip ? { "content-encoding": "gzip", vary: "accept-encoding" } : reply.gzip ? { vary: "accept-encoding" } : {}),
  });
  response.end(request.method === "HEAD" ? undefined : body);
}

async function main(): Promise<void> {
  const started = Date.now();
  const site = await createSite();
  const port = Number(process.env.PORT ?? 80);
  const server = createServer((request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { allow: "GET, HEAD" }).end();
      return;
    }
    const url = new URL(request.url ?? "/", "http://localhost");
    site.handle(url.pathname, url.searchParams).then(
      (reply) => send(request, response, reply),
      (error: unknown) => {
        console.error("[site] erro em " + url.pathname, error);
        if (!response.headersSent) response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        response.end("Erro interno.");
      },
    );
  });
  server.listen(port, () => console.log("[site] SlideDex no ar na porta " + port + " (" + site.views.length + " mapas, pronto em " + (Date.now() - started) + " ms)."));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
