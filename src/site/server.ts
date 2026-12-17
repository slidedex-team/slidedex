import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { mapLabel } from "../modules/campaign/world.js";
import { objectPosition, objectVisible } from "../modules/campaign/script.js";
import { image, sprite } from "../modules/campaign/render.js";
import { encodePng } from "../modules/battle-render/image.js";
import type { Facing } from "../modules/campaign/state.js";
import { paths } from "../shared/paths.js";
import { authConfig, authorizeUrl, avatarUrl, cookie, exchangeCode, newState, parseCookies, readSession, sessionCookie, SESSION_COOKIE, STATE_COOKIE, type AuthConfig, type SiteUser } from "./auth.js";
import { loadCatalog, type Catalog } from "./catalog.js";
import { LOOK_RENDER, STATIC_VERSIONS } from "./html.js";
import { interaction } from "./interact.js";
import { buildMapViews, type MapSet } from "./map.js";
import { parseTilePath, type TileSet } from "./tiles.js";
import { characterPage, commandsPage, homePage, itemPage, itemsPage, loginErrorPage, mapPage, movePage, movesPage, notFoundPage, pokedexPage, pokemonPage } from "./pages.js";
import { parsePlayers, PlayerStore, type PlayerRecord } from "./players.js";
import { travelInfo, TravelRequests } from "./travel.js";
import { uiFrame, uiText } from "./ui.js";
import { gameFont } from "./font.js";
import { routeImage } from "./routeImage.js";
import { decodeLook, DEFAULT_LOOK, encodeLook, lookCode, LOOK_PARTS, partLabel, SWATCHES } from "../modules/campaign/look.js";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");

export interface Reply {
  status: number;
  type: string;
  body: Buffer;
  gzip?: Buffer;
  cache: string;
  headers?: Record<string, string | string[]>;
}

export interface SiteRequest {
  method: string;
  pathname: string;
  search: URLSearchParams;
  cookies: Record<string, string>;
  authorization?: string;
  body?: unknown;
}

const HTML_CACHE = "public, max-age=300";
const FACINGS: Facing[] = ["down", "up", "left", "right"];
const ASSET_CACHE = "public, max-age=86400";

function textReply(body: string, type: string, status = 200, cache = HTML_CACHE): Reply {
  const buffer = Buffer.from(body, "utf8");
  return { status, type, body: buffer, gzip: gzipSync(buffer), cache };
}

const json = (data: unknown, status = 200) => textReply(JSON.stringify(data), "application/json; charset=utf-8", status, "private, no-store");
const redirect = (location: string, cookies: string[] = []): Reply => ({ status: 302, type: "text/plain; charset=utf-8", body: Buffer.from(""), cache: "no-store", headers: { location, ...(cookies.length ? { "set-cookie": cookies } : {}) } });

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
  maps: MapSet;
  players: PlayerStore;
  handle(request: SiteRequest): Promise<Reply>;
}

export interface SiteOptions {
  env?: NodeJS.ProcessEnv;
  /** arquivo onde o progresso dos jogadores fica salvo (undefined: só em memória) */
  playersFile?: string;
}

/** Hash curto do progresso (muda quando algo no mapa da pessoa muda). */
/** Muda quando muda o desenho do personagem: as máscaras de data/look e o código que pinta e veste o boneco e as fotos. */
function lookRenderVersion(): string {
  const hash = createHash("sha1");
  const lookDir = paths.resolve("data/look");
  const here = path.dirname(fileURLToPath(import.meta.url));
  const files = [
    ...readdirSync(lookDir).sort().map((name) => path.join(lookDir, name)),
    ...["look", "lookStyles", "lookPhoto", "lookBack", "render"].map((name) => path.join(here, "../modules/campaign", name + path.extname(fileURLToPath(import.meta.url)))),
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

function stateVersion(record: PlayerRecord): string {
  return createHash("sha1").update(JSON.stringify(record.state) + (record.female ? "f" : "m")).digest("hex").slice(0, 12);
}

export async function createSite(options: SiteOptions = {}): Promise<Site> {
  const env = options.env ?? process.env;
  for (const name of readdirSync(PUBLIC)) STATIC_VERSIONS[name] = createHash("sha1").update(readFileSync(path.join(PUBLIC, name))).digest("hex").slice(0, 10);
  LOOK_RENDER.version = lookRenderVersion();
  const catalog = await loadCatalog();
  const maps = await buildMapViews(catalog);
  const views = maps.views;
  const viewById = new Map(views.map((view) => [view.id, view]));
  const auth: AuthConfig | undefined = authConfig(env);
  const syncToken = env.SITE_SYNC_TOKEN;
  const players = new PlayerStore(options.playersFile);
  const requests = new TravelRequests();
  /** O token do bot (o mesmo do envio do progresso). */
  const fromBot = (request: SiteRequest) => {
    const given = Buffer.from(request.authorization?.replace(/^Bearer /, "") ?? "");
    const expected = Buffer.from(syncToken ?? "");
    return Boolean(syncToken) && given.length === expected.length && timingSafeEqual(given, expected);
  };
  const pages = new Map<string, Reply>();
  const files = new Map<string, Promise<Reply | undefined>>();
  const personal = new Map<string, Promise<Buffer | undefined>>();
  /** Blocos da região no momento da história de cada um (os mais recentes; cada jogo tem uns 25 MB de blocos). */
  const personalTiles = new Map<string, Promise<TileSet>>();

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

  /** O que muda no mapa para quem entrou: onde ele está, quem aparece e o que vale agora em cada personagem. */
  function personalMap(user: SiteUser, record: PlayerRecord | undefined) {
    const base = { logado: true, nome: user.name, avatar: avatarUrl(user) };
    if (!record) return { ...base, jogo: null };
    const state = players.stateOf(record);
    const version = stateVersion(record);
    const where = maps.place(state.map);
    const objects: Record<string, { x: number; y: number; visible: boolean }> = {};
    const now: Record<string, Record<number, number[]>> = {};
    for (const view of views) {
      view.markers.forEach((marker, index) => {
        if (marker.oid) {
          const [mapId, objectId] = marker.oid.split(":") as [string, string];
          const template = catalog.world.maps[mapId]?.objects.find((object) => object.id === objectId);
          const place = maps.place(mapId);
          if (template && place) {
            const there = { ...state, map: mapId };
            const position = objectPosition(there, template);
            objects[marker.oid] = { x: place.ox + position.x * 16, y: place.oy + position.y * 16, visible: objectVisible(there, template) };
          }
        }
        if (!marker.script || !marker.info) return;
        const current = interaction(catalog, marker.script, { state }).cases.map((entry) => JSON.stringify(entry.steps));
        const matches = marker.info.cases.flatMap((entry, caseIndex) => (current.includes(JSON.stringify(entry.steps)) ? [caseIndex] : []));
        if (matches.length) (now[view.id] ??= {})[index] = matches;
      });
    }
    return {
      ...base,
      jogo: {
        versao: version,
        lugar: mapLabel(state.map),
        mapa: state.map,
        menina: record.female,
        ...(record.state.look ? { visual: record.state.look } : {}),
        atualizado: record.updatedAt,
        voce: where ? { view: where.view, x: where.ox + state.player.x * 16, y: where.oy + state.player.y * 16 } : null,
        objetos: objects,
        agora: now,
      },
    };
  }

  /**
   * Os outros jogadores no mapa: onde cada um está e com qual personagem (todo mundo vê). O nome só vai para quem
   * divide algum servidor do Discord com ele; os servidores em si nunca saem do site.
   */
  function playersOnMap(user: SiteUser | undefined) {
    const mine = new Set(user ? (players.get(user.id)?.guilds ?? []) : []);
    return players.all().flatMap((record) => {
      const where = maps.place(record.state.map);
      if (!where) return [];
      const self = user?.id === record.userId;
      const shared = self || (record.guilds ?? []).some((guild) => mine.has(guild));
      return [
        {
          view: where.view,
          x: where.ox + record.state.player.x * 16,
          y: where.oy + record.state.player.y * 16,
          lado: FACINGS.includes(record.state.player.facing) ? record.state.player.facing : "down",
          menina: record.female,
          ...(record.state.look ? { visual: record.state.look } : {}),
          atualizado: record.updatedAt,
          ...(self ? { voce: true } : {}),
          ...(shared && record.name ? { nome: record.name } : {}),
        },
      ];
    });
  }

  const characters = new Map<string, Promise<Buffer | undefined>>();
  /**
   * red-left.png, ou red-left-<visual>.png com as cores escolhidas no site. Com -andando no fim, a tira da caminhada
   * na ordem do jogo (passo, parado, outro passo, parado), para o boneco da viagem andar no mapa do site.
   */
  const character = (key: string) => {
    const walking = key.endsWith("-andando");
    const [who, facing, code, ...rest] = (walking ? key.slice(0, -8) : key).split("-") as [string, Facing, string | undefined];
    if (!["red", "green"].includes(who) || !FACINGS.includes(facing) || rest.length || (code !== undefined && !decodeLook(code))) return undefined;
    let hit = characters.get(key);
    if (!hit) {
      const gfx = (who === "green" ? "OBJ_EVENT_GFX_GREEN_NORMAL" : "OBJ_EVENT_GFX_RED_NORMAL") + (code ? "@" + code : "");
      hit = walking
        ? Promise.all(([1, 0, 2, 0] as const).map((step) => sprite(catalog.world, gfx, facing, step))).then((frames) => {
            if (frames.some((frame) => !frame)) return undefined;
            const { width, height } = frames[0]!;
            const data = new Uint8Array(width * 4 * height * 4);
            frames.forEach((frame, n) => {
              for (let y = 0; y < height; y++) data.set(frame!.data.subarray(y * width * 4, (y + 1) * width * 4), (y * width * 4 + n * width) * 4);
            });
            return encodePng({ width: width * 4, height, data });
          })
        : sprite(catalog.world, gfx, facing).then((picture) => (picture ? encodePng(picture) : undefined));
      characters.set(key, hit);
      if (characters.size > 2000) characters.delete(characters.keys().next().value!);
    }
    return hit;
  };

  const photos = new Map<string, Promise<Buffer | undefined>>();
  /** A foto de corpo inteiro (a do cartão de treinador) ou a de costas da batalha: red-frente.png, leaf-costas-<visual>.png. */
  const photo = (key: string) => {
    const [who, side, code, ...rest] = key.split("-");
    if (!["red", "leaf"].includes(who!) || !["frente", "costas"].includes(side!) || rest.length || (code !== undefined && !decodeLook(code))) return undefined;
    let hit = photos.get(key);
    if (!hit) {
      const file = "assets/battle/firered-leafgreen/trainers/" + (side === "frente" ? "front/" + who : who + "-back") + ".png";
      hit = image(file + (code ? "@" + code : ""))
        .then((picture) => encodePng(side === "costas" ? { width: picture.width, height: picture.width, data: picture.data.slice(0, picture.width * picture.width * 4) } : picture))
        .catch(() => undefined);
      photos.set(key, hit);
      if (photos.size > 2000) photos.delete(photos.keys().next().value!);
    }
    return hit;
  };

  /** As partes do visual e as cores de cada uma (os nomes mudam para a Leaf: chapéu, blusa, saia, bolsa). */
  const lookParts = (female: boolean) =>
    LOOK_PARTS.map((part) => ({ id: part, nome: partLabel(part, female), cores: SWATCHES[part].map((swatch) => ({ nome: swatch.name, tons: swatch.ramp?.map((value) => "#" + value.toString(16).padStart(6, "0")) ?? null })) }));
  /** O que a tela Personagem precisa: as partes, as cores de cada uma e o visual de agora. */
  const lookInfo = (record: PlayerRecord) => ({
    logado: true,
    jogo: true,
    menina: record.female,
    visual: encodeLook(decodeLook(record.state.look) ?? decodeLook("000000")!),
    partes: lookParts(record.female),
    bot: requests.online(),
  });
  /** Sem conta (ou sem jogo), a tela Personagem fica de provador: dá para montar o visual, só não dá para salvar. */
  const lookPreview = () => ({ menina: false, visual: encodeLook(DEFAULT_LOOK), partes: lookParts(false), partesMenina: lookParts(true) });

  async function handle(request: SiteRequest): Promise<Reply> {
    const parts = request.pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
    const [section, slug, extra] = parts;
    const user = readSession(auth, request.cookies);

    if (request.method === "POST" && request.pathname === "/api/eu/viagem") {
      if (!user) return json({ erro: "Entre com o Discord para viajar." }, 401);
      const record = players.get(user.id);
      if (!record) return json({ erro: "Você ainda não começou o jogo no Discord." }, 404);
      const added = requests.add(user.id, request.body);
      return "erro" in added ? json(added, 400) : json({ ok: true, pedido: added.pedido });
    }
    if (request.method === "POST" && request.pathname === "/api/eu/visual") {
      if (!user) return json({ erro: "Entre com o Discord para mudar o visual." }, 401);
      const record = players.get(user.id);
      if (!record) return json({ erro: "Você ainda não começou o jogo no Discord." }, 404);
      const look = decodeLook((request.body as { visual?: unknown } | undefined)?.visual);
      if (!look) return json({ erro: "Visual inválido." }, 400);
      const added = requests.add(user.id, { acao: "visual", item: encodeLook(look) });
      if ("erro" in added) return json(added, 400);
      players.setLook(user.id, lookCode(look));
      return json({ ok: true, visual: encodeLook(look), pedido: added.pedido });
    }
    if (request.method === "POST" && request.pathname === "/api/bot/resultados") {
      if (!fromBot(request)) return json({ erro: "sem permissão" }, 401);
      return json({ ok: true, recebidos: requests.answer(request.body) });
    }
    if (request.method === "POST") {
      if (request.pathname !== "/api/sincronizar") return json({ erro: "não encontrado" }, 404);
      if (!fromBot(request)) return json({ erro: "sem permissão" }, 401);
      try {
        return json({ ok: true, recebidos: players.put(parsePlayers(request.body)) });
      } catch (error) {
        return json({ erro: String((error as Error).message) }, 400);
      }
    }

    if (section === "entrar" && parts.length === 1) {
      if (!auth) return textReply(loginErrorPage("O login com o Discord ainda não foi configurado neste site."), "text/html; charset=utf-8", 503, "no-store");
      const state = newState();
      return redirect(authorizeUrl(auth, state), [cookie(STATE_COOKIE, state, 600)]);
    }
    if (section === "entrar" && slug === "discord" && parts.length === 2) {
      if (!auth) return redirect("/");
      const code = request.search.get("code");
      const state = request.search.get("state");
      if (request.search.get("error") === "consent_required" || request.search.get("error") === "interaction_required") {
        const retry = newState();
        return redirect(authorizeUrl(auth, retry).replace("&prompt=none", ""), [cookie(STATE_COOKIE, retry, 600)]);
      }
      if (!code || !state || state !== request.cookies[STATE_COOKIE]) return textReply(loginErrorPage("O login não foi concluído. Tente entrar de novo."), "text/html; charset=utf-8", 400, "no-store");
      try {
        const signed = await exchangeCode(auth, code);
        return redirect("/mapa?eu=1", [sessionCookie(auth, signed), cookie(STATE_COOKIE, "", 0)]);
      } catch (error) {
        console.error("[site] login falhou", error);
        return textReply(loginErrorPage("O Discord não confirmou o login. Tente de novo em alguns instantes."), "text/html; charset=utf-8", 502, "no-store");
      }
    }
    if (section === "sair" && parts.length === 1) return redirect("/", [cookie(SESSION_COOKIE, "", 0)]);

    if (section === "api" && slug === "eu" && parts.length === 2) {
      if (!auth) return json({ configurado: false, logado: false });
      if (!user) return json({ configurado: true, logado: false });
      const record = players.get(user.id);
      return json({ configurado: true, logado: true, nome: user.name, avatar: avatarUrl(user), jogo: record ? { lugar: mapLabel(record.state.map), atualizado: record.updatedAt, menina: record.female, ...(record.state.look ? { visual: record.state.look } : {}) } : null });
    }
    if (section === "api" && slug === "eu" && extra === "mapa" && parts.length === 3) {
      if (!user) return json({ logado: false }, 401);
      return json(personalMap(user, players.get(user.id)));
    }
    if (section === "api" && slug === "jogadores" && parts.length === 2) return json({ jogadores: playersOnMap(user) });
    if (section === "api" && slug === "eu" && extra === "visual" && parts.length === 3) {
      if (!user) return json({ logado: false, ...lookPreview() }, 401);
      const record = players.get(user.id);
      if (!record) return json({ logado: true, jogo: false, ...lookPreview() });
      return json({ ...lookInfo(record), pedido: requests.pendingOf(user.id) ?? null, resultado: requests.resultOf(user.id) ?? null });
    }
    if (section === "fonte" && slug === "frlg.ttf" && parts.length === 2) {
      const body = await gameFont();
      return body ? { status: 200, type: "font/ttf", body, gzip: gzipSync(body), cache: ASSET_CACHE } : notFound();
    }
    if (section === "img" && slug === "ui" && extra === "janela.png" && parts.length === 3) {
      const body = await uiFrame();
      return body ? { status: 200, type: "image/png", body, cache: ASSET_CACHE } : notFound();
    }
    if (section === "img" && slug === "ui" && extra === "texto.png" && parts.length === 3) {
      const body = await uiText(request.search.get("t") ?? "", request.search.get("c") ?? "menu");
      return body ? { status: 200, type: "image/png", body, cache: ASSET_CACHE } : notFound();
    }
    if (section === "api" && slug === "eu" && extra === "viagem" && parts.length === 3) {
      if (!user) return json({ logado: false }, 401);
      const record = players.get(user.id);
      if (!record) return json({ logado: true, jogo: false });
      const lugar = request.search.get("lugar") ?? undefined;
      const ponto = request.search.get("ponto")?.slice(0, 80) ?? undefined;
      return json({ logado: true, jogo: true, ...travelInfo(catalog.world, maps, players, requests, record, { ...(lugar ? { lugar } : {}), ...(ponto ? { ponto } : {}), ...(request.search.get("via") ? { via: request.search.get("via")! } : {}), leve: request.search.get("leve") === "1" }) });
    }
    if (section === "api" && slug === "bot" && extra === "pedidos" && parts.length === 3) {
      if (!fromBot(request)) return json({ erro: "sem permissão" }, 401);
      return json({ pedidos: requests.take() });
    }
    if (section === "img" && slug === "personagem" && extra?.endsWith(".png") && parts.length === 3) {
      const body = await character(extra.slice(0, -4));
      return body ? { status: 200, type: "image/png", body, cache: ASSET_CACHE } : notFound();
    }
    // o mapa do trajeto que falta, para o .viagem do Discord (só o bot pede)
    if (section === "img" && slug === "viagem" && extra?.endsWith(".png") && parts.length === 3) {
      if (!fromBot(request)) return json({ erro: "sem permissão" }, 401);
      const record = players.get(extra.slice(0, -4));
      if (!record) return notFound();
      const look = lookCode(decodeLook(record.state.look));
      const sprite = await character((record.female ? "green" : "red") + "-down" + (look ? "-" + look : ""));
      const body = await routeImage(catalog.world, maps, players, record, sprite).catch(() => undefined);
      return body ? { status: 200, type: "image/png", body, cache: "no-store" } : notFound();
    }
    if (section === "img" && slug === "foto" && extra?.endsWith(".png") && parts.length === 3) {
      const body = await photo(extra.slice(0, -4));
      return body ? { status: 200, type: "image/png", body, cache: ASSET_CACHE } : notFound();
    }
    if (section === "img" && (slug === "map" || slug === "meu-mapa") && parts[3] === "t" && parts.length === 6) {
      const view = extra ? viewById.get(extra) : undefined;
      const where = parseTilePath(parts[4], parts[5]);
      if (!view?.tiles || !where) return notFound();
      let set = view.tiles;
      if (slug === "meu-mapa") {
        const record = user ? players.get(user.id) : undefined;
        if (!user || !record) return notFound();
        const key = user.id + "/" + stateVersion(record);
        let pending = personalTiles.get(key);
        if (!pending) {
          pending = maps.renderTiles(players.stateOf(record), record.female);
          personalTiles.set(key, pending);
          pending.catch(() => personalTiles.delete(key));
          if (personalTiles.size > 3) personalTiles.delete(personalTiles.keys().next().value!);
        }
        const ready = await pending.catch(() => undefined);
        if (!ready) return notFound();
        set = ready;
      }
      const body = await set.tile(where.level, where.x, where.y);
      return body ? { status: 200, type: "image/png", body, cache: slug === "map" ? "public, max-age=31536000, immutable" : "private, max-age=86400" } : notFound();
    }
    if (section === "img" && slug === "meu-mapa" && extra?.endsWith(".png") && parts.length === 3) {
      const viewId = extra.slice(0, -4);
      const record = user ? players.get(user.id) : undefined;
      if (!user || !record || !viewById.has(viewId)) return notFound();
      const key = user.id + "/" + viewId + "/" + stateVersion(record);
      let png = personal.get(key);
      if (!png) {
        png = maps.render(viewId, players.stateOf(record), record.female);
        personal.set(key, png);
        if (personal.size > 60) personal.delete(personal.keys().next().value!);
      }
      const body = await png;
      return body ? { status: 200, type: "image/png", body, cache: "private, max-age=86400" } : notFound();
    }

    if (!section) return cachedPage("/", () => homePage(catalog))!;
    if (parts.length === 1) {
      if (section === "pokedex") return cachedPage("/pokedex", () => pokedexPage(catalog))!;
      if (section === "golpes") return cachedPage("/golpes", () => movesPage(catalog))!;
      if (section === "itens") return cachedPage("/itens", () => itemsPage(catalog))!;
      if (section === "comandos") return cachedPage("/comandos", () => commandsPage())!;
      if (section === "mapa") return cachedPage("/mapa", () => mapPage(views))!;
      if (section === "personagem") return cachedPage("/personagem", () => characterPage())!;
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
      if (section === "static" && STATIC_VERSIONS[slug]) {
        const versioned = request.search.get("v") === STATIC_VERSIONS[slug];
        const reply = await file("static/" + slug, path.join(PUBLIC, slug), STATIC_TYPES[path.extname(slug)]!, versioned ? "public, max-age=31536000, immutable" : "public, max-age=300");
        if (reply) return { ...reply, cache: versioned ? "public, max-age=31536000, immutable" : "public, max-age=300" };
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
        if (view?.png) return { status: 200, type: "image/png", body: view.png, cache: ASSET_CACHE };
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

  return { catalog, maps, players, handle };
}

function send(request: IncomingMessage, response: ServerResponse, reply: Reply): void {
  const gzip = reply.gzip && /\bgzip\b/.test(String(request.headers["accept-encoding"] ?? ""));
  const body = gzip ? reply.gzip! : reply.body;
  response.writeHead(reply.status, {
    "content-type": reply.type,
    "content-length": body.length,
    "cache-control": reply.cache,
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    ...(gzip ? { "content-encoding": "gzip", vary: "accept-encoding" } : reply.gzip ? { vary: "accept-encoding" } : {}),
    ...(reply.headers ?? {}),
  });
  response.end(request.method === "HEAD" ? undefined : body);
}

async function readBody(request: IncomingMessage, limit = 4_000_000): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("Corpo grande demais");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

async function main(): Promise<void> {
  const started = Date.now();
  const site = await createSite({ playersFile: path.join(paths.root, "storage", "site", "jogadores.json") });
  const port = Number(process.env.PORT ?? 80);
  const server = createServer((request, response) => {
    const method = request.method ?? "GET";
    if (method !== "GET" && method !== "HEAD" && method !== "POST") {
      response.writeHead(405, { allow: "GET, HEAD, POST" }).end();
      return;
    }
    const url = new URL(request.url ?? "/", "http://localhost");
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
        }),
      )
      .then(
        (reply) => send(request, response, reply),
        (error: unknown) => {
          console.error("[site] erro em " + url.pathname, error);
          if (!response.headersSent) response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
          response.end("Erro interno.");
        },
      );
  });
  server.listen(port, () =>
    console.log("[site] SlideDex no ar na porta " + port + " (" + site.maps.views.length + " mapas, " + site.players.size + " jogadores, login " + (authConfig() ? "ligado" : "desligado") + ", pronto em " + (Date.now() - started) + " ms)."),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
