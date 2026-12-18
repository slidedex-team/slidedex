import { readFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { image, sprite } from "../../modules/campaign/render.js";
import type { Facing } from "../../modules/campaign/state.js";
import { blit, createImage, encodePng, flipHorizontal, type RgbaImage } from "../../modules/battle-render/image.js";
import { decodeLook, lookCode } from "../../modules/campaign/look.js";
import { paths } from "../../shared/paths.js";
import type { SiteContext } from "../context.js";
import { gameFont } from "../font.js";
import { ASSET_CACHE, IMMUTABLE, json, png, type Reply, type Route } from "../http.js";
import { routeImage } from "../routeImage.js";
import { stateVersion } from "../status.js";
import { parseTilePath, type TileSet } from "../tiles.js";
import { uiFrame, uiText } from "../ui.js";

const FACINGS: Facing[] = ["down", "up", "left", "right"];

const POKEMON_FILES: Record<string, string> = {
  front: "firered-leafgreen/front.png",
  "front-shiny": "firered-leafgreen/front-shiny.png",
  back: "firered-leafgreen/back.png",
  "back-shiny": "firered-leafgreen/back-shiny.png",
  animated: "emerald/front-animated.png",
  "animated-shiny": "emerald/front-shiny-animated.png",
  icon: "icon.png",
};

/** A forma usada quando a espécie não tem a pasta default (o Unown começa no A, o Deoxys na Normal). */
const POKEMON_FALLBACK_FORMS: Record<string, string[]> = { "0201-unown": ["a"], "0386-deoxys": ["normal"] };

/** Guarda as últimas `limit` promessas (o mais velho sai primeiro). */
function memo<T>(limit: number) {
  const cache = new Map<string, Promise<T>>();
  return (key: string, make: () => Promise<T>): Promise<T> => {
    let hit = cache.get(key);
    if (!hit) {
      hit = make();
      cache.set(key, hit);
      if (cache.size > limit) cache.delete(cache.keys().next().value!);
    }
    return hit;
  };
}

/** As imagens do site: o personagem, as fotos, os blocos do mapa (o de todos e o de quem entrou), Pokémon, itens e a fonte. */
export function imageRoutes(ctx: SiteContext): Route {
  const { catalog, maps, players, viewById } = ctx;
  const files = memo<Reply | undefined>(5000);
  const file = (key: string, absolute: string, type: string, cache = ASSET_CACHE) =>
    files(key, () => readFile(absolute).then((body) => (type.startsWith("text/") || type.startsWith("font/") ? { status: 200, type, body, gzip: gzipSync(body), cache } : { status: 200, type, body, cache }), () => undefined));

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
  const characters = memo<Buffer | undefined>(2000);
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
    const gfx = "OBJ_EVENT_GFX_" + who.toUpperCase() + (form === "bike" ? "_BIKE" : "_NORMAL") + (code ? "@" + code : "");
    return characters(key, () =>
      form === "surf"
        ? Promise.all(walking ? [surfer(who, facing, 0), surfer(who, facing, 1)] : [surfer(who, facing, 0)]).then(strip)
        : walking
          ? Promise.all(([1, 0, 2, 0] as const).map((step) => sprite(catalog.world, gfx, facing, step))).then(strip)
          : sprite(catalog.world, gfx, facing).then((picture) => (picture ? encodePng(picture) : undefined)),
    );
  };
  const photos = memo<Buffer | undefined>(2000);
  /** A foto de corpo inteiro (a do cartão de treinador) ou a de costas da batalha: red-frente.png, leaf-costas-<visual>.png. */
  const photo = (key: string) => {
    const [who, side, code, ...rest] = key.split("-");
    if (!["red", "leaf"].includes(who!) || !["frente", "costas"].includes(side!) || rest.length || (code !== undefined && !decodeLook(code))) return undefined;
    const source = "assets/battle/firered-leafgreen/trainers/" + (side === "frente" ? "front/" + who : who + "-back") + ".png";
    return photos(key, () =>
      image(source + (code ? "@" + code : ""))
        .then((picture) => encodePng(side === "costas" ? { width: picture.width, height: picture.width, data: picture.data.slice(0, picture.width * picture.width * 4) } : picture))
        .catch(() => undefined),
    );
  };
  /** Blocos da região no momento da história de cada um (os mais recentes; cada jogo tem uns 25 MB de blocos). */
  const personalTiles = new Map<string, Promise<TileSet>>();
  const personal = memo<Buffer | undefined>(60);

  return async (request, parts) => {
    const [section, slug, extra] = parts;
    if (section === "fonte" && slug === "frlg.ttf" && parts.length === 2) {
      const body = await gameFont();
      return body ? { status: 200, type: "font/ttf", body, gzip: gzipSync(body), cache: ASSET_CACHE } : undefined;
    }
    if (section !== "img") return undefined;
    if (slug === "ui" && extra === "janela.png" && parts.length === 3) {
      const body = await uiFrame();
      return body ? png(body) : undefined;
    }
    if (slug === "ui" && extra === "texto.png" && parts.length === 3) {
      const body = await uiText(request.search.get("t") ?? "", request.search.get("c") ?? "menu");
      return body ? png(body) : undefined;
    }
    // as 8 insígnias de Kanto lado a lado (16×16 cada), como no cartão de treinador do jogo
    if (slug === "insignias.png" && parts.length === 2) return file("insignias", path.join(paths.assets, "trainer-card", "firered-leafgreen", "badges.png"), "image/png");
    if (slug === "personagem" && extra?.endsWith(".png") && parts.length === 3) {
      const body = await character(extra.slice(0, -4));
      return body ? png(body) : undefined;
    }
    // o mapa do trajeto que falta, para o .viagem do Discord (só o bot pede)
    if (slug === "viagem" && extra?.endsWith(".png") && parts.length === 3) {
      if (!ctx.fromBot(request)) return json({ erro: "sem permissão" }, 401);
      const record = players.get(extra.slice(0, -4));
      if (!record) return undefined;
      const look = lookCode(decodeLook(record.state.look));
      const playerSprite = await character((record.female ? "green" : "red") + "-down" + (look ? "-" + look : ""));
      const body = await routeImage(catalog.world, maps, players, record, playerSprite).catch(() => undefined);
      return body ? png(body, "no-store") : undefined;
    }
    if (slug === "foto" && extra?.endsWith(".png") && parts.length === 3) {
      const body = await photo(extra.slice(0, -4));
      return body ? png(body) : undefined;
    }
    if ((slug === "map" || slug === "meu-mapa") && parts[3] === "t" && parts.length === 6) {
      const view = extra ? viewById.get(extra) : undefined;
      const where = parseTilePath(parts[4], parts[5]);
      if (!view?.tiles || !where) return undefined;
      let set = view.tiles;
      if (slug === "meu-mapa") {
        const user = ctx.user(request);
        const record = user ? players.get(user.id) : undefined;
        if (!user || !record) return undefined;
        const key = user.id + "/" + stateVersion(record);
        let pending = personalTiles.get(key);
        if (!pending) {
          pending = maps.renderTiles(players.stateOf(record));
          personalTiles.set(key, pending);
          pending.catch(() => personalTiles.delete(key));
          if (personalTiles.size > 3) personalTiles.delete(personalTiles.keys().next().value!);
        }
        const ready = await pending.catch(() => undefined);
        if (!ready) return undefined;
        set = ready;
      }
      const body = await set.tile(where.level, where.x, where.y);
      return body ? png(body, slug === "map" ? IMMUTABLE : "private, max-age=86400") : undefined;
    }
    if (slug === "meu-mapa" && extra?.endsWith(".png") && parts.length === 3) {
      const viewId = extra.slice(0, -4);
      const user = ctx.user(request);
      const record = user ? players.get(user.id) : undefined;
      if (!user || !record || !viewById.has(viewId)) return undefined;
      const body = await personal(user.id + "/" + viewId + "/" + stateVersion(record), () => maps.render(viewId, players.stateOf(record)));
      return body ? png(body, "private, max-age=86400") : undefined;
    }
    if (parts.length === 3 && slug && extra?.endsWith(".png")) {
      const name = extra.slice(0, -4);
      if (slug === "item") {
        const item = catalog.itemByName.get(name);
        const icon = item && catalog.itemIcon(item);
        const reply = icon && (await file("item/" + name, paths.resolve(icon), "image/png"));
        if (reply) return reply;
      }
      if (slug === "map") {
        const view = viewById.get(name);
        if (view?.png) return png(view.png);
      }
    }
    if (slug === "pokemon" && parts.length === 4 && parts[3]?.endsWith(".png")) {
      const species = catalog.speciesBySlug.get(extra!);
      const kind = POKEMON_FILES[parts[3].slice(0, -4)];
      const spriteSlug = species && catalog.spriteSlug(species);
      if (spriteSlug && kind) {
        const asked = request.search.get("forma") ?? "";
        const forms = [...(/^[a-z]{1,12}$/.test(asked) ? [asked] : []), "default", ...(POKEMON_FALLBACK_FORMS[spriteSlug] ?? [])];
        for (const form of forms) {
          const reply = await file("pokemon/" + species.name + "/" + form + "/" + kind, path.join(paths.assets, "pokemon", spriteSlug, form, kind), "image/png");
          if (reply) return reply;
        }
      }
    }
    return undefined;
  };
}
