import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { mapLabel, type World } from "../modules/campaign/world.js";
import { biking, objectPosition, objectVisible } from "../modules/campaign/script.js";
import { planJourney } from "../modules/campaign/journey.js";
import type { CampaignState } from "../modules/campaign/state.js";
import { image, sprite } from "../modules/campaign/render.js";
import { blit, createImage, encodePng, flipHorizontal, type RgbaImage } from "../modules/battle-render/image.js";
import type { Facing } from "../modules/campaign/state.js";
import { attachLive, EventBus, LiveServer } from "./live.js";
import type { SiteResult } from "../modules/site/SiteRequests.js";
import type { SiteActivity } from "../modules/site/SiteSync.js";
import { paths } from "../shared/paths.js";
import { authConfig, authorizeUrl, avatarUrl, cookie, exchangeCode, newState, parseCookies, readSession, sessionCookie, SESSION_COOKIE, STATE_COOKIE, type AuthConfig, type SiteUser } from "./auth.js";
import { loadCatalog, type Catalog } from "./catalog.js";
import { LOOK_RENDER, STATIC_VERSIONS } from "./html.js";
import { interaction } from "./interact.js";
import { buildMapViews, type MapSet } from "./map.js";
import { parseTilePath, type TileSet } from "./tiles.js";
import { characterPage, commandsPage, homePage, itemPage, itemsPage, loginErrorPage, mapPage, movePage, movesPage, notFoundPage, pokedexPage, pokemonPage } from "./pages.js";
import { parsePlayers, PlayerStore, type PlayerRecord } from "./players.js";
import { hostOf, trail, travelInfo, TravelRequests, type TrailPoint } from "./travel.js";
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
  /** Aborta quando a conexão fecha (a busca pendurada do bot não entrega pedidos para ninguém). */
  signal?: AbortSignal;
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
  /** O barramento ao vivo: qualquer fonte publica aqui (o envio do bot, depois o LISTEN/NOTIFY do banco). */
  bus: EventBus<PlayerRecord, SiteResult & { at: number }>;
  /** Os WebSockets dos navegadores (/api/ao-vivo). */
  live: LiveServer<PlayerRecord, SiteResult & { at: number }>;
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

/**
 * Muda quando muda o que a imagem do mapa de quem entrou mostra (a história). Onde o jogador está, a viagem e a batalha
 * ficam de fora: o boneco é desenhado por cima, ao vivo, e um passo não faz o site desenhar o mapa todo de novo.
 */
function stateVersion(record: PlayerRecord): string {
  const { player: _player, journey: _journey, surfing: _surfing, ...story } = record.state;
  return createHash("sha1").update(JSON.stringify(story)).digest("hex").slice(0, 12);
}

/** O que cada atividade vira no site: o texto do estado e o balão em cima do boneco. */
const ACTIVITY_TEXT: Record<SiteActivity, string> = {
  selvagem: "em batalha contra um Pokémon selvagem",
  treinador: "em batalha contra um treinador",
  jogador: "em batalha contra outro jogador",
  troca: "numa troca",
  loja: "fazendo compras",
  pc: "mexendo no PC",
  minijogo: "num minijogo",
  lendo: "lendo",
};

/**
 * Como o boneco aparece agora, como na tela do bot (snapshot: surfando, ou de Bicycle onde o mapa deixa), o que ele
 * está fazendo (estado) e o balão em cima dele: a atividade, a viagem ou o Centro Pokémon.
 */
export function playerStatus(world: World, record: PlayerRecord): { forma?: "bike" | "surf"; estado?: string; balao?: SiteActivity | "viagem" | "parada" | "centro" } {
  const state = record.state;
  const map = world.maps[state.map];
  const forma = state.surfing ? "surf" : map && biking(map, state as CampaignState) ? "bike" : undefined;
  const journey = state.journey;
  const center = /_POKEMON_CENTER_/.test(state.map);
  const [estado, balao] = record.activity
    ? [ACTIVITY_TEXT[record.activity], record.activity]
    : journey
      ? journey.until !== undefined
        ? ["viajando para " + journey.label, "viagem" as const]
        : ["viagem parada a caminho de " + journey.label, "parada" as const]
      : center
        ? ["no Centro Pokémon", "centro" as const]
        : forma === "surf"
          ? ["surfando", undefined]
          : forma === "bike"
            ? ["de Bicycle", undefined]
            : [undefined, undefined];
  return { ...(forma ? { forma } : {}), ...(estado ? { estado } : {}), ...(balao ? { balao } : {}) };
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
        ...playerStatus(catalog.world, record),
        atualizado: record.updatedAt,
        voce: where ? { view: where.view, x: where.ox + state.player.x * 16, y: where.oy + state.player.y * 16 } : null,
        objetos: objects,
        agora: now,
      },
    };
  }

  /** Uma chave de cada jogador para o navegador (o id do Discord não sai do site; muda quando o site reinicia). */
  const salt = randomBytes(8);
  const publicId = (userId: string) => createHash("sha1").update(salt).update(userId).digest("hex").slice(0, 12);
  /** O caminho da viagem andando de cada um (o mesmo do bot), guardado até o próximo envio dele. */
  const trails = new Map<string, { at: number; caminho: TrailPoint[] | null }>();
  const trailOf = (record: PlayerRecord): TrailPoint[] | null => {
    const hit = trails.get(record.userId);
    if (hit && hit.at === record.updatedAt) return hit.caminho;
    const journey = record.state.journey;
    const host = hostOf(catalog.world, players, record);
    const plan = journey ? planJourney(host, journey) : null;
    const caminho = plan ? trail(host, plan, maps) : null;
    trails.set(record.userId, { at: record.updatedAt, caminho });
    return caminho;
  };

  /**
   * Um jogador no mapa: onde está, com qual personagem, como (a pé, de Bicycle, surfando) e, viajando, o caminho e os
   * horários para o boneco andar nele (todo mundo vê). O nome só vai para quem divide algum servidor do Discord com
   * ele; os servidores em si nunca saem do site.
   */
  function playerEntry(record: PlayerRecord, viewer: string | undefined, mine: Set<string>) {
    const where = maps.place(record.state.map);
    if (!where) return undefined;
    const self = viewer === record.userId;
    const shared = self || (record.guilds ?? []).some((guild) => mine.has(guild));
    const journey = record.state.journey;
    const caminho = journey?.until !== undefined ? trailOf(record) : null;
    return {
      id: publicId(record.userId),
      view: where.view,
      x: where.ox + record.state.player.x * 16,
      y: where.oy + record.state.player.y * 16,
      lado: FACINGS.includes(record.state.player.facing) ? record.state.player.facing : "down",
      menina: record.female,
      ...(record.state.look ? { visual: record.state.look } : {}),
      ...playerStatus(catalog.world, record),
      atualizado: record.updatedAt,
      ...(journey && caminho?.length ? { viagem: { destino: journey.label, saida: journey.clock, ...(journey.until !== undefined ? { ate: journey.until } : {}), ...(journey.eta !== undefined ? { chegada: journey.eta } : {}), caminho } } : {}),
      ...(self ? { voce: true } : {}),
      ...(shared && record.name ? { nome: record.name } : {}),
    };
  }
  const guildsOf = (viewer: string | undefined) => new Set(viewer ? (players.get(viewer)?.guilds ?? []) : []);
  function playersOnMap(user: SiteUser | undefined) {
    const mine = guildsOf(user?.id);
    return players.all().flatMap((record) => playerEntry(record, user?.id, mine) ?? []);
  }

  /** O que muda a cada passo de quem entrou (a imagem do mapa só muda com a versão). */
  const selfUpdate = (record: PlayerRecord) => {
    const where = maps.place(record.state.map);
    return {
      versao: stateVersion(record),
      atualizado: record.updatedAt,
      lugar: mapLabel(record.state.map),
      mapa: record.state.map,
      voce: where ? { view: where.view, x: where.ox + record.state.player.x * 16, y: where.oy + record.state.player.y * 16 } : null,
      ...playerStatus(catalog.world, record),
      viagem: record.state.journey ? [record.state.journey.key, record.state.journey.clock, record.state.journey.until ?? null, record.state.journey.steps].join("|") : null,
    };
  };

  /** Um pedido de viagem (partir, cancelar, Repel…) de quem entrou: pelo POST /api/eu/viagem ou pelo WebSocket. */
  const travelRequest = (userId: string | undefined, body: unknown): { status: number; body: unknown } => {
    if (!userId) return { status: 401, body: { erro: "Entre com o Discord para viajar." } };
    if (!players.get(userId)) return { status: 404, body: { erro: "Você ainda não começou o jogo no Discord." } };
    const added = requests.add(userId, body);
    return "erro" in added ? { status: 400, body: added } : { status: 200, body: { ok: true, pedido: added.pedido } };
  };

  // ao vivo: as fontes publicam no barramento (hoje o envio do bot e as respostas aos pedidos; depois o LISTEN/NOTIFY
  // do banco) e cada navegador conectado recebe, na hora, o que mudou do jeito que ele pode ver
  const bus = new EventBus<PlayerRecord, SiteResult & { at: number }>();
  players.onChange = (records) => bus.publish({ type: "players", records });
  requests.onResult = (result) => bus.publish({ type: "result", userId: result.userId, result });
  const live = new LiveServer(bus, {
    user: (request) => readSession(auth, parseCookies(request.headers.cookie))?.id,
    hello: (userId) => {
      const own = userId ? players.get(userId) : undefined;
      return { agora: Date.now(), jogadores: players.all().flatMap((record) => playerEntry(record, userId, guildsOf(userId)) ?? []), eu: own ? selfUpdate(own) : null };
    },
    project(event, userId) {
      if (event.type === "result") return event.userId === userId ? [{ type: "result", resultado: event.result }] : [];
      if (event.type === "event") return !event.userId || event.userId === userId ? [{ type: "event", kind: event.kind, data: event.data }] : [];
      const mine = guildsOf(userId);
      const jogadores = event.records.flatMap((record) => playerEntry(record, userId, mine) ?? []);
      const own = userId ? event.records.find((record) => record.userId === userId) : undefined;
      return [...(jogadores.length ? [{ type: "players" as const, agora: Date.now(), jogadores }] : []), ...(own ? [{ type: "self" as const, eu: selfUpdate(own) }] : [])];
    },
    action: async (userId, action, body) => (action === "viagem" ? travelRequest(userId, body) : { status: 400, body: { erro: "Ação desconhecida." } }),
  });

  const characters = new Map<string, Promise<Buffer | undefined>>();
  /** Os quadros lado a lado, numa tira só (o navegador anda por ela com CSS). */
  const strip = (frames: (RgbaImage | undefined)[]) => {
    if (frames.some((frame) => !frame)) return undefined;
    const { width, height } = frames[0]!;
    const canvas = createImage(width * frames.length, height);
    frames.forEach((frame, n) => blit(canvas, frame!, n * width, 0));
    return encodePng(canvas);
  };
  /**
   * Surfando, como o bot desenha: a prancha (SURF_BLOB) embaixo e o jogador sentado 4 px acima, numa caixa de 32×40 com
   * o bloco do jogador em (8, 20). Os dois quadros da prancha (sSurfBlobAnim_*: 48 quadros cada) e, no segundo, o
   * jogador 1 px mais baixo (UpdateSurfBlobFieldEffect: playerSprite->y2++ quando animCmdIndex != 0).
   */
  const surfer = async (who: string, facing: Facing, frame: 0 | 1) => {
    const info = catalog.world.graphics["SURF_BLOB_" + who.toUpperCase()];
    const rider = await sprite(catalog.world, "OBJ_EVENT_GFX_" + who.toUpperCase() + "_SURF", facing);
    if (!info || !rider) return undefined;
    const sheet = await image(info.file);
    const index = (facing === "up" ? 2 : facing === "left" || facing === "right" ? 4 : 0) + frame;
    let blob = createImage(info.width, info.height);
    blit(blob, sheet, 0, 0, { sx: index * info.width, sy: 0, width: info.width, height: info.height });
    if (facing === "right") blob = flipHorizontal(blob);
    const canvas = createImage(32, 40);
    blit(canvas, blob, 16 - blob.width / 2, 40 - blob.height);
    blit(canvas, rider, 16 - rider.width / 2, 36 - 4 - rider.height + frame);
    return canvas;
  };
  /**
   * red-left.png, ou red-left-<visual>.png com as cores escolhidas no site. De Bicycle, red-left-bike.png (32×32, o
   * bloco no meio embaixo); surfando, red-left-surf.png (32×40, a prancha junto). Com -andando no fim, a tira da
   * caminhada na ordem do jogo (passo, parado, outro passo, parado) ou, surfando, os dois quadros da prancha.
   */
  const character = (key: string) => {
    const walking = key.endsWith("-andando");
    const parts = (walking ? key.slice(0, -8) : key).split("-");
    const [who = "", facing = "down" as Facing] = parts as [string, Facing];
    const form = parts[2] === "bike" || parts[2] === "surf" ? parts[2] : undefined;
    const [code, ...rest] = parts.slice(form ? 3 : 2);
    if (parts.length < 2 || !["red", "green"].includes(who) || !FACINGS.includes(facing) || rest.length || (code !== undefined && !decodeLook(code))) return undefined;
    let hit = characters.get(key);
    if (!hit) {
      const gfx = "OBJ_EVENT_GFX_" + who.toUpperCase() + (form === "bike" ? "_BIKE" : "_NORMAL") + (code ? "@" + code : "");
      hit =
        form === "surf"
          ? Promise.all(walking ? [surfer(who, facing, 0), surfer(who, facing, 1)] : [surfer(who, facing, 0)]).then(strip)
          : walking
            ? Promise.all(([1, 0, 2, 0] as const).map((step) => sprite(catalog.world, gfx, facing, step))).then(strip)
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
      const reply = travelRequest(user?.id, request.body);
      return json(reply.body, reply.status);
    }
    if (request.method === "POST" && request.pathname === "/api/eu/visual") {
      if (!user) return json({ erro: "Entre com o Discord para mudar o visual." }, 401);
      return json({ erro: "A personalização do personagem chega em breve." }, 403);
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
      return json({ configurado: true, logado: true, nome: user.name, avatar: avatarUrl(user), jogo: record ? { lugar: mapLabel(record.state.map), atualizado: record.updatedAt, menina: record.female, ...(record.state.look ? { visual: record.state.look } : {}), ...playerStatus(catalog.world, record) } : null });
    }
    if (section === "api" && slug === "eu" && extra === "mapa" && parts.length === 3) {
      if (!user) return json({ logado: false }, 401);
      return json(personalMap(user, players.get(user.id)));
    }
    if (section === "api" && slug === "jogadores" && parts.length === 2) return json({ jogadores: playersOnMap(user), agora: Date.now() });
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
      // long-poll: com ?espera=ms, a resposta sai assim que entra um pedido (o bot recebe o clique na hora)
      const wait = Math.min(30_000, Math.max(0, Number(request.search.get("espera")) || 0));
      return json({ pedidos: await requests.next(wait, request.signal) });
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
          pending = maps.renderTiles(players.stateOf(record));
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
        png = maps.render(viewId, players.stateOf(record));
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

  return { catalog, maps, players, handle, bus, live };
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

/** O site no http nativo: as páginas e a API pelo handle. */
export function siteListener(site: Site): (request: IncomingMessage, response: ServerResponse) => void {
  return (request, response) => {
    const method = request.method ?? "GET";
    if (method !== "GET" && method !== "HEAD" && method !== "POST") {
      response.writeHead(405, { allow: "GET, HEAD, POST" }).end();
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
          console.error("[site] erro em " + url.pathname, error);
          if (!response.headersSent) response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
          response.end("Erro interno.");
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
  const site = await createSite({ playersFile: path.join(paths.root, "storage", "site", "jogadores.json") });
  const port = Number(process.env.PORT ?? 80);
  const server = createSiteServer(site);
  server.listen(port, () =>
    console.log("[site] SlideDex no ar na porta " + port + " (" + site.maps.views.length + " mapas, " + site.players.size + " jogadores, login " + (authConfig() ? "ligado" : "desligado") + ", pronto em " + (Date.now() - started) + " ms)."),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
