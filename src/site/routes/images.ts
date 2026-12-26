import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { image, sprite, sunk } from "../../modules/campaign/render.js";
import { isEdition } from "../../domain/games.js";
import type { Facing } from "../../modules/campaign/state.js";
import { blit, createImage, encodePng, flipHorizontal, type RgbaImage } from "../../modules/battle-render/image.js";
import { decodeLook, decodeRedLook, RED_CODE } from "../../modules/look/catalog.js";
import { redPhoto } from "../../modules/look/red.js";
import { leafPhoto } from "../../modules/look/render.js";
import { paths } from "../../shared/paths.js";
import type { SiteContext } from "../context.js";
import { visualOf } from "../players.js";
import { gameFont } from "../font.js";
import { ASSET_CACHE, HTML_CACHE, IMMUTABLE, json, png, PRIVATE, type Reply, type Route, type SiteRequest } from "../http.js";
import { routeImage } from "../routeImage.js";
import { stateVersion } from "../status.js";
import { FEET_COVERS } from "../travel.js";
import type { SiteViews } from "../views.js";
import { friendsWallpaper } from "../../modules/hoenn-render/wallpaper.js";
import { WALDA } from "../pc.js";
import { parseTilePath, type TileSet } from "../tiles.js";
import { uiFrame, uiText } from "../ui.js";

const FACINGS: Facing[] = ["down", "up", "left", "right"];

/** O mapa de cada um: só no navegador dele (nunca na CDN), guardado pela versão do jogo que vai no endereço. */
const PERSONAL = "private, max-age=86400";

/** Só a parte desenhada (sem a sobra transparente do quadro), para o boneco ficar centralizado e do mesmo jeito em todos. */
export function trimImage(picture: RgbaImage): RgbaImage {
  const { width, height, data } = picture;
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3]) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
  if (right < 0) return picture;
  const out = createImage(right - left + 1, bottom - top + 1);
  for (let y = top; y <= bottom; y++) out.data.set(data.subarray((y * width + left) * 4, (y * width + right + 1) * 4), (y - top) * out.width * 4);
  return out;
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

/** A arte de quem ainda não entrou (data/acesso): a tela de título e o Prof. Oak. */
const ACCESS_ART = new Set(["oak", "plataforma", "fundo", "logo", "press-start", "charizard", "venusaur", "chamas", "folhas", "risco"].map((name) => name + ".png"));

/** A arte do PC (assets/pc e assets/egg, do pokefirered) que a Pokémon Box usa. */
const PC_FILES: Record<string, string> = {
  setas: "pc/arrows.png",
  mao: "pc/cursor.png",
  equipe: "pc/party.png",
  "vaga-ocupada": "pc/slot-filled.png",
  "vaga-livre": "pc/slot-empty.png",
  ovo: "egg/icon.png",
  "ovo-frente": "egg/front.png",
};

/** A forma usada quando a espécie não tem a pasta default (o Unown começa no A, o Deoxys na Normal). */
const POKEMON_FALLBACK_FORMS: Record<string, string[]> = { "0201-unown": ["a"], "0386-deoxys": ["normal"] };

/** O arquivo de um nome do endereço ("constructor" e outros nomes que todo objeto tem não são arquivo). */
const fileOf = (files: Record<string, string>, name: string): string | undefined => (Object.hasOwn(files, name) ? files[name] : undefined);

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
export function imageRoutes(ctx: SiteContext, views: Pick<SiteViews, "groundOf">): Route {
  const { catalog, maps, players, viewById } = ctx;
  const files = memo<Reply | undefined>(5000);
  const file = (key: string, absolute: string, type: string, cache = ASSET_CACHE) =>
    files(key, () => readFile(absolute).then((body) => (type.startsWith("text/") || type.startsWith("font/") ? { status: 200, type, body, gzip: gzipSync(body), cache } : { status: 200, type, body, cache }), () => undefined));

  // os emojis em pixel do bot (o mesmo desenho no site): o nome de cada app emoji no manifesto e o PNG do Discord, guardado
  const emojiIds = readFile(paths.emojiManifest, "utf8")
    .then((text) => {
      const manifest = JSON.parse(text) as Record<string, unknown>;
      const ids = new Map<string, string>();
      for (const table of Object.values(manifest))
        if (table && typeof table === "object") for (const value of Object.values(table as Record<string, unknown>)) if (typeof value === "string") {
          const match = /^<a?:(\w+):(\d+)>$/.exec(value);
          if (match) ids.set(match[1]!, match[2]!);
        }
      return ids;
    })
    .catch(() => new Map<string, string>());
  const emojiPngs = new Map<string, Promise<Buffer | undefined>>();
  const emojiPng = (name: string, id: string) => {
    let pending = emojiPngs.get(name);
    if (!pending) {
      pending = fetch("https://cdn.discordapp.com/emojis/" + id + ".png", { signal: AbortSignal.timeout(10_000) })
        .then(async (response) => (response.ok ? Buffer.from(await response.arrayBuffer()) : undefined))
        .catch(() => undefined);
      emojiPngs.set(name, pending);
      // o que falhou pode dar certo na próxima
      void pending.then((body) => body || emojiPngs.delete(name));
    }
    return pending;
  };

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
  const surfer = async (who: string, facing: Facing, frame: 0 | 1, suffix = "") => {
    const info = catalog.world.graphics["SURF_BLOB_" + who.toUpperCase()];
    const rider = await sprite(catalog.world, "OBJ_EVENT_GFX_" + who.toUpperCase() + "_SURF" + suffix, facing);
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
  const hoenn = catalog.world.region === "hoenn";
  const heroes = ["red", "green"];
  const characters = memo<Buffer | undefined>(2000);
  const waldaPapers = memo<Buffer>(20);
  /**
   * red-left.png (o boneco do mapa do jogo) ou, com o visual da Leaf, leaf-<código>-left.png (o código no nome: o
   * endereço muda junto com o visual). De Bicycle, red-left-bike.png (32×32, o bloco no meio embaixo); surfando,
   * red-left-surf.png (32×40, a prancha junto); debaixo d'água (só em Hoenn), red-left-dive.png, o do surf na cor do
   * fundo do mar. Com -andando no fim, a tira da caminhada na ordem do jogo (passo,
   * parado, outro passo, parado) ou, surfando, os dois quadros da prancha.
   */
  const character = (key: string) => {
    const walking = key.endsWith("-andando");
    const parts = (walking ? key.slice(0, -8) : key).split("-");
    // red-<código>-…: o Red com as cores escolhidas
    const code = parts[0] === "leaf" ? parts.splice(0, 2, "green")[1] : parts[0] === "red" && RED_CODE.test(parts[1] ?? "") ? parts.splice(0, 2, "red")[1] : undefined;
    if (code !== undefined && !(parts[0] === "green" ? decodeLook(code) : decodeRedLook(code))) return undefined;
    const suffix = code ? "@" + code : "";
    const [who = "", facing = "down" as Facing] = parts as [string, Facing];
    const form = parts[2] === "bike" || parts[2] === "surf" || parts[2] === "dive" ? parts[2] : undefined;
    if (parts.length !== (form ? 3 : 2) || !heroes.includes(who) || !FACINGS.includes(facing)) return undefined;
    const gfx = "OBJ_EVENT_GFX_" + who.toUpperCase() + (form === "bike" ? "_BIKE" : "_NORMAL") + suffix;
    return characters(key, () =>
      form === "surf" || form === "dive"
        ? Promise.all((walking ? ([0, 1] as const) : ([0] as const)).map((frame) => surfer(who, facing, frame, suffix))).then((frames) => strip(form === "dive" ? frames.map((frame) => frame && sunk(frame)) : frames))
        : walking
          ? Promise.all(([1, 0, 2, 0] as const).map((step) => sprite(catalog.world, gfx, facing, step))).then(strip)
          : sprite(catalog.world, gfx, facing).then((picture) => (picture ? encodePng(picture) : undefined)),
    );
  };
  const photos = memo<Buffer | undefined>(2000);
  const people = memo<Buffer | undefined>(300);
  /**
   * A foto de corpo inteiro (a do cartão de treinador) ou a de costas da batalha: red-frente.png, leaf-costas.png e,
   * com o visual da Leaf, leaf-frente-<código>.png (o servidor monta a foto e guarda).
   */
  const photo = (key: string) => {
    const [who, side, code, ...rest] = key.split("-");
    if (!["red", "leaf"].includes(who!) || !["frente", "costas"].includes(side!) || rest.length) return undefined;
    if (code !== undefined) {
      const look = who === "leaf" && side === "frente" ? decodeLook(code) : undefined;
      const red = who === "red" && side === "frente" ? decodeRedLook(code) : undefined;
      return look ? photos(key, () => encodePng(leafPhoto(look))) : red ? photos(key, () => encodePng(redPhoto(red))) : undefined;
    }
    const source = "assets/battle/" + catalog.game + "/trainers/" + (side === "frente" ? "front/" + who : who + "-back") + ".png";
    return photos(key, () =>
      image(source)
        .then((picture) => encodePng(side === "costas" ? { width: picture.width, height: picture.width, data: picture.data.slice(0, picture.width * picture.width * 4) } : picture))
        .catch(() => undefined),
    );
  };
  /**
   * O mapa de cada um é sempre o do jogo dele (sem jogo: o começo do jogo): a região em blocos (map.ts divide os blocos
   * de quem está no mesmo ponto da história) e os cômodos inteiros, com as cavernas escuras pretas.
   */
  const animZipped = new Map<string, Buffer>();
  const animGzip = (id: string, body: Buffer) => {
    let zipped = animZipped.get(id);
    if (!zipped) animZipped.set(id, (zipped = gzipSync(body)));
    return zipped;
  };
  const personalTiles = new Map<string, Promise<TileSet>>();
  const personal = memo<Buffer | undefined>(200);
  const lights = memo<Awaited<ReturnType<typeof maps.light>>>(200);
  /** O jogo do mapa: o de quem vê ou, com ?de=, o de quem ele divide servidor (null: não pode). */
  const stateFor = async (userId: string, id: string | null) => {
    const record = ctx.subject(userId, id);
    if (record === null) return null;
    return { state: record ? players.stateOf(record) : undefined, version: await views.groundOf(record) };
  };
  /** O endereço pede outra versão (o jogo mudou no meio do caminho): a imagem vale agora, mas não fica guardada nele. */
  const cacheFor = (request: SiteRequest, version: string) => {
    const asked = request.search.get("v");
    return asked && !asked.startsWith(version + "-") ? PRIVATE : PERSONAL;
  };

  return async (request, parts) => {
    const [section, slug, extra] = parts;
    if (section === "fonte" && slug === "frlg.ttf" && parts.length === 2) {
      const body = await gameFont();
      return body ? { status: 200, type: "font/ttf", body, gzip: gzipSync(body), cache: ASSET_CACHE } : undefined;
    }
    // o trailer do lançamento (assets/trailer): o Discord busca daqui o vídeo do anúncio, em 1080p
    if (section === "trailer" && slug && /^[a-z0-9-]+\.mp4$/.test(slug) && parts.length === 2) {
      const file = path.join(paths.assets, "trailer", slug);
      const info = await stat(file).catch(() => undefined);
      return info?.isFile() ? { status: 200, type: "video/mp4", body: Buffer.alloc(0), cache: IMMUTABLE, file: { path: file, size: info.size } } : undefined;
    }
    if (section !== "img") return undefined;
    // a tela de título (graphics/title_screen) para entrar e o Prof. Oak (graphics/oak_speech) para a waitlist: abertos sem login
    if (slug === "acesso" && ACCESS_ART.has(extra ?? "") && parts.length === 3) return file("acesso/" + extra, paths.resolve("data/acesso/" + extra), "image/png");
    if (slug === "ui" && extra === "janela.png" && parts.length === 3) {
      const body = await uiFrame();
      return body ? png(body) : undefined;
    }
    if (slug === "ui" && extra === "texto.png" && parts.length === 3) {
      const body = await uiText(request.search.get("t") ?? "", request.search.get("c") ?? "menu");
      return body ? png(body) : undefined;
    }
    // a tela de título de cada versão (a página Versões)
    if (slug === "versao" && parts.length === 3 && isEdition(extra?.replace(/\.png$/, ""))) return file("versao/" + extra, path.join(paths.assets, "editions", extra!.replace(/\.png$/, ""), "screen.png"), "image/png");
    // a arte do PC do jogo para a Pokémon Box: os 16 papéis de parede, as setas, a mão, o painel da equipe e o ovo
    if (slug === "pc" && extra?.endsWith(".png") && parts.length === 3) {
      const asset = fileOf(PC_FILES, extra.slice(0, -4)) ?? (/^papel-(\d|1[0-5])\.png$/.test(extra) ? "pc/wallpapers/" + extra.slice(6, -4) + ".png" : undefined);
      return asset ? file("pc/" + extra, path.join(paths.assets, asset), "image/png") : undefined;
    }
    // a arte do PC do Emerald para o save de Hoenn; o papel de parede da Walda é montado com as cores da frase
    if (slug === "pc" && extra === "hoenn" && parts[3]?.endsWith(".png") && parts.length === 4) {
      const name = parts[3].slice(0, -4);
      const walda = name.startsWith("amigos-") ? WALDA.exec(name.slice(7)) : null;
      if (walda) {
        const body = await waldaPapers(name, async () => {
          const color = (hex: string) => [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
          return encodePng(await friendsWallpaper({ pattern: Number(walda[1]), icon: Number(walda[2]), colors: [color(walda[3]!), color(walda[4]!)] }));
        });
        return png(body);
      }
      const paper = /^papel-(\d|1[0-5])$/.exec(name);
      const art = fileOf(PC_FILES, name);
      const asset = paper ? "wallpapers/" + paper[1] + ".png" : art?.startsWith("pc/") ? art.slice(3) : undefined;
      return asset ? file("pc/hoenn/" + name, path.join(paths.assets, "hoenn", "pc", asset), "image/png") : undefined;
    }
    // o ícone do PC com os 2 quadros do jogo (assets/pc/icons, npm run assets); sem ele, o ícone de 1 quadro de sempre
    if (slug === "pc" && extra === "icone" && parts[3]?.endsWith(".png") && parts.length === 4) {
      const species = catalog.speciesBySlug.get(parts[3].slice(0, -4));
      const spriteSlug = species && catalog.spriteSlug(species);
      if (!species || !spriteSlug) return undefined;
      const asked = request.search.get("forma") ?? "";
      const form = /^[a-z]{1,12}$/.test(asked) ? asked : "";
      const dex = String(species.dex).padStart(4, "0");
      const forms = [...(form ? [form] : []), "default", ...(POKEMON_FALLBACK_FORMS[spriteSlug] ?? [])];
      const candidates = [...(form ? [path.join(paths.assets, "pc", "icons", dex + "-" + form + ".png")] : []), path.join(paths.assets, "pc", "icons", dex + ".png"), ...forms.map((entry) => path.join(paths.assets, "pokemon", spriteSlug, entry, "icon.png"))];
      for (const candidate of candidates) {
        const reply = await file("pc-icone/" + path.relative(paths.assets, candidate), candidate, "image/png");
        if (reply) return reply;
      }
      return undefined;
    }
    // as 8 insígnias de Kanto lado a lado (16×16 cada), como no cartão de treinador do jogo
    if (slug === "insignias-hoenn.png" && parts.length === 2) return file("insignias-hoenn", path.join(paths.assets, "trainer-card", "emerald", "badges.png"), "image/png");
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
      const code = visualOf(record);
      const playerSprite = await character((code ? (record.female ? "leaf-" : "red-") + code : heroes[record.female ? 1 : 0]) + "-down");
      const body = await routeImage(catalog.world, maps, players, record, playerSprite).catch(() => undefined);
      return body ? png(body, "no-store") : undefined;
    }
    // as pessoas do mapa de frente (o boneco do jogo) e a foto de batalha dos treinadores, para a página NPCs
    if (slug === "npc" && extra?.endsWith(".png") && parts.length === 3) {
      const gfx = "OBJ_EVENT_GFX_" + extra.slice(0, -4).toUpperCase().replace(/-/g, "_");
      if (!/^OBJ_EVENT_GFX_[A-Z0-9_]+$/.test(gfx) || !catalog.world.graphics[gfx]) return undefined;
      const body = await people(gfx, () => sprite(catalog.world, gfx, "down").then((picture) => (picture ? encodePng(trimImage(picture)) : undefined)));
      return body ? png(body) : undefined;
    }
    if (slug === "treinador" && extra && /^[a-z0-9-]+\.png$/.test(extra) && parts.length === 3) {
      return file("treinador/" + extra, path.join(paths.assets, "battle", "firered-leafgreen", "trainers", "front", extra), "image/png");
    }
    if (slug === "emoji" && extra && /^[a-z0-9_]{1,32}\.png$/.test(extra) && parts.length === 3) {
      const name = extra.slice(0, -4);
      const id = (await emojiIds).get(name);
      const body = id ? await emojiPng(name, id) : undefined;
      return body ? png(body) : undefined;
    }
    // as aulas do Como jogar (tools/site/tutorial.ts): as telas gravadas do bot e as imagens delas, com o nome do conteúdo
    if (slug === "tutorial" && extra && /^[a-z]+\.json$/.test(extra) && parts.length === 3) {
      return files("tutorial/" + extra, () => readFile(path.join(paths.assets, "tutorial", extra)).then((body) => ({ status: 200, type: "application/json; charset=utf-8", body, gzip: gzipSync(body), cache: HTML_CACHE }), () => undefined));
    }
    if (slug === "tutorial" && extra && /^[0-9a-f]{12}\.webp$/.test(extra) && parts.length === 3) {
      return file("tutorial/" + extra, path.join(paths.assets, "tutorial", extra), "image/webp", IMMUTABLE);
    }
    if (slug === "foto" && extra?.endsWith(".png") && parts.length === 3) {
      const body = await photo(extra.slice(0, -4));
      return body ? png(body) : undefined;
    }
    // o mapa no jogo de quem pede (o endereço é novo: o /img/map/ de antes era público e mostrava as cavernas claras)
    if (slug === "mapa" && extra === "luz" && parts[3]?.endsWith(".png") && parts.length === 4) {
      const id = parts[3].slice(0, -4);
      const record = players.all().find((entry) => ctx.publicId(entry.userId) === id);
      if (!record) return undefined;
      const lit = await lights(record.userId + "/" + record.state.map + "/" + record.state.player.x + "," + record.state.player.y + "/" + stateVersion(record), () => maps.light(players.stateOf(record)));
      return lit ? png(lit.png, PERSONAL) : undefined;
    }
    // os quadros dos blocos animados (água, flores, areia, fontes) e onde fica cada um em cada vista
    if (slug === "mapa" && extra === "anim.png" && parts.length === 3) {
      const atlas = catalog.world.tileAnims.atlas;
      return atlas ? file("anim-atlas", paths.resolve(atlas), "image/png", IMMUTABLE) : undefined;
    }
    // o que cobre os pés de quem está no mato (e, em Hoenn, na fonte termal)
    if (slug === "mapa" && extra === "pes" && parts[3]?.endsWith(".png") && parts.length === 4) {
      const info = catalog.world.graphics[FEET_COVERS[parts[3].slice(0, -4)]?.gfx ?? ""];
      return info ? file("pes/" + info.file, paths.resolve(info.file), "image/png") : undefined;
    }
    // o pedaço de cima de cada mapa (telhados, copas): o site desenha por cima das pessoas
    if (slug === "mapa" && extra === "acima" && parts[3]?.endsWith(".png") && parts.length === 4) {
      const map = catalog.world.maps[parts[3].slice(0, -4).toUpperCase()];
      if (map && request.search.get("jogo")) {
        const user = ctx.user(request);
        const subject = user ? await stateFor(user.id, request.search.get("de")) : { state: undefined, version: await views.groundOf(undefined) };
        const body = subject && (await personal(subject.version + "/acima/" + map.id, () => maps.renderAbove(map.id, subject.state)));
        return body ? png(body, PERSONAL) : undefined;
      }
      return map ? file("acima/" + map.id, paths.resolve(map.above), "image/png") : undefined;
    }
    // a folha inteira de cada pessoa do mapa (parada e andando para cada lado), para o site animar
    // as de Hoenn ficam em /img/folha/hoenn/: os dois jogos têm desenhos diferentes com o mesmo nome (a enfermeira)
    if (slug === "folha" && extra === "hoenn" && hoenn && parts[3]?.endsWith(".png") && parts.length === 4) {
      const name = parts[3].slice(0, -4).toUpperCase().replace(/-/g, "_");
      const tree = /^BERRY_TREE_([A-Z]+)_([1-5])$/.exec(name);
      if (tree) {
        const body = await people(name, () => sprite(catalog.world, "BERRY_TREE_" + tree[1] + "/" + tree[2], "down").then((picture) => (picture ? encodePng(picture) : undefined), () => undefined));
        return body ? png(body) : undefined;
      }
      const info = catalog.world.graphics["OBJ_EVENT_GFX_" + name];
      return info ? file("folha/" + info.file, paths.resolve(info.file), "image/png") : undefined;
    }
    if (slug === "folha" && extra?.endsWith(".png") && parts.length === 3) {
      const info = catalog.world.graphics["OBJ_EVENT_GFX_" + extra.slice(0, -4).toUpperCase().replace(/-/g, "_")];
      return info ? file("folha/" + info.file, paths.resolve(info.file), "image/png") : undefined;
    }
    if (slug === "mapa" && parts[3] === "anim.bin" && parts.length === 4) {
      const body = extra ? viewById.get(extra)?.anim : undefined;
      return body ? { status: 200, type: "application/octet-stream", body, gzip: animGzip(extra!, body), cache: IMMUTABLE } : undefined;
    }
    if (slug === "mapa" && parts[3] === "t" && parts.length === 6) {
      const view = extra ? viewById.get(extra) : undefined;
      const where = parseTilePath(parts[4], parts[5]);
      const user = ctx.user(request);
      const subject = user && (await stateFor(user.id, request.search.get("de")));
      if (!view?.tiles || !where || !subject) return undefined;
      const { state, version } = subject;
      let pending = personalTiles.get(version);
      if (!pending) {
        pending = maps.renderTiles(state);
        personalTiles.set(version, pending);
        pending.catch(() => personalTiles.delete(version));
        if (personalTiles.size > 40) personalTiles.delete(personalTiles.keys().next().value!);
      }
      const ready = await pending.catch(() => undefined);
      const body = ready && (await ready.tile(where.level, where.x, where.y));
      return body ? png(body, cacheFor(request, version)) : undefined;
    }
    if (slug === "mapa" && extra?.endsWith(".png") && parts.length === 3) {
      const viewId = extra.slice(0, -4);
      const user = ctx.user(request);
      const subject = user && (await stateFor(user.id, request.search.get("de")));
      if (!subject || !viewById.has(viewId) || viewId === maps.region) return undefined;
      const { state, version } = subject;
      const body = await personal(version + "/" + viewId, () => maps.render(viewId, state));
      return body ? png(body, cacheFor(request, version)) : undefined;
    }
    if (parts.length === 3 && slug && extra?.endsWith(".png")) {
      const name = extra.slice(0, -4);
      if (slug === "item") {
        const item = catalog.itemByName.get(name) ?? catalog.data.item(name);
        const icon = item && catalog.itemIcon(item);
        const reply = icon && (await file("item/" + name, paths.resolve(icon), "image/png"));
        if (reply) return reply;
      }
    }
    if (slug === "pokemon" && parts.length === 4 && parts[3]?.endsWith(".png")) {
      const species = catalog.speciesBySlug.get(extra!);
      const kind = fileOf(POKEMON_FILES, parts[3].slice(0, -4));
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
