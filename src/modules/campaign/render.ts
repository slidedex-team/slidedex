import { readFile } from "node:fs/promises";
import { paths } from "../../shared/paths.js";
import { blit, createImage, decodeRgba, encodePng, flipHorizontal, type RgbaImage } from "../battle-render/image.js";
import { localizeImage } from "../battle-render/localize.js";
import { loadDefaultBagAssets } from "../bag-render/index.js";
import { loadDefaultBattleAssets, loadDefaultSprites } from "../battle-render/scene.js";
import { cropImage, fillRect, upscale } from "../battle-render/image.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { drawMultichoice, type MultichoiceWindow } from "../pc-render/menus.js";
import { applyLook, COLOR_PARTS, decodeLook, encodeLook, keepEdges, LOOK_HATS, lookMask, lookTarget, overworldSheet, styleGfx, SWATCHES, UNCOLORED } from "./look.js";
import { dressPicture } from "./lookPhoto.js";
import { DOME, DOME_FEMALE, dressBody, dressHead, LONG_HAIR, playerNeck, styleRamps, transplantHead, type StyleSource } from "./lookStyles.js";
import type { Facing, SceneFrame } from "./state.js";
import { cellBehavior, liveCell, type World, type WorldMap } from "./world.js";

/** Tela do GBA: 15 × 10 blocos de 16 px. */
const SCREEN_W = 240;
const SCREEN_H = 160;

/**
 * Imagens já abertas, das usadas há mais tempo para as mais recentes. Kanto inteiro aberto passa de 300 MB, então
 * guarda só até IMAGE_BUDGET bytes e fecha as mais antigas (o site tem 512 MB).
 */
const images = new Map<string, { image: Promise<RgbaImage>; bytes: number }>();
const IMAGE_BUDGET = 64 * 1024 * 1024;
let imageBytes = 0;

function forget(file: string): void {
  const entry = images.get(file);
  if (!entry) return;
  imageBytes -= entry.bytes;
  images.delete(file);
}

export function image(file: string): Promise<RgbaImage> {
  const cached = images.get(file);
  if (cached) {
    images.delete(file);
    images.set(file, cached);
    return cached.image;
  }
  const [base, code] = file.split("@") as [string, string | undefined];
  const target = code !== undefined ? lookTarget(base) : undefined;
  const look = code !== undefined ? decodeLook(code) : undefined;
  // "foto.png@código": a foto do jogador com o visual do site
  const loaded = code !== undefined ? image(base).then((picture) => (target && look ? dressPicture(picture, target, look, base) : picture)) : readFile(paths.resolve(file)).then(async (buffer) => localizeImage(file, await decodeRgba(buffer)));
  const entry = { image: loaded, bytes: 0 };
  images.set(file, entry);
  entry.image.then(
    (decoded) => {
      if (images.get(file) !== entry) return;
      entry.bytes = decoded.data.byteLength;
      imageBytes += entry.bytes;
      for (const [oldest] of images) {
        if (imageBytes <= IMAGE_BUDGET || oldest === file) break;
        forget(oldest);
      }
    },
    () => {
      if (images.get(file) === entry) images.delete(file);
    },
  );
  return entry.image;
}

/**
 * Quadro do sprite: 0 = de frente, 1 = de costas, 2 = de lado (a direita é o lado espelhado). Com 9 quadros, os passos
 * 1 e 2 da caminhada ficam depois: 3-4 de frente, 5-6 de costas, 7-8 de lado.
 */
const STILL = new Set(["OBJ_EVENT_GFX_CUT_TREE", "OBJ_EVENT_GFX_ROCK_SMASH_ROCK"]);
/** Os quadros de costas (parado e os dois passos). */
const FACING_UP = new Set([1, 5, 6]);

function frameFor(facing: Facing, frames: number, step: 0 | 1 | 2 = 0): { index: number; flip: boolean } {
  if (frames < 3) return { index: 0, flip: false };
  const base = facing === "up" ? 1 : facing === "left" || facing === "right" ? 2 : 0;
  return { index: step && frames >= 9 ? 3 + base * 2 + step - 1 : base, flip: facing === "right" };
}

/** O sprite virado para o lado (parado, ou num dos dois passos da caminhada). "GFX@código" é o jogador com o visual do site (as cores trocadas). */
export async function sprite(world: World, gfx: string, facing: Facing, step: 0 | 1 | 2 = 0): Promise<RgbaImage | undefined> {
  const [name, code] = gfx.split("@") as [string, string | undefined];
  const info = world.graphics[name];
  if (!info) return undefined;
  const sheet = await image(info.file);
  // a Arvorezinha e a pedra rachada não viram: os outros quadros são a animação do Cut e do Rock Smash
  const { index, flip } = STILL.has(name) ? { index: 0, flip: false } : frameFor(facing, info.frames, step);
  let frame = createImage(info.width, info.height);
  blit(frame, sheet, 0, 0, { sx: index * info.width, sy: 0, width: info.width, height: info.height });
  const look = code ? decodeLook(code) : undefined;
  const lookSheet = overworldSheet(name);
  // as sombras do cabelo da Leaf no desenho do jogo: o comprido nas costas vai na cor do cabelo novo ou, se ele é curto, da jaqueta
  const raw = frame;
  const ownMask = lookSheet ? lookMask(lookSheet) : undefined;
  const hairGfx = look ? styleGfx(look, "head") : undefined;
  const shortHair = !!look && !!lookSheet?.startsWith("green") && !!hairGfx && !LONG_HAIR.has(hairGfx);
  // o cabelo e o chapéu do próprio jogador (o Red de boné do Red, a Leaf de chapéu da Leaf) são o desenho dele mesmo
  const walker = lookSheet?.startsWith("green") ? "OBJ_EVENT_GFX_GREEN_NORMAL" : "OBJ_EVENT_GFX_RED_NORMAL";
  const ownGfx = (gfx: string | null | undefined) => !gfx || "OBJ_EVENT_GFX_" + gfx.replace("OBJ_EVENT_GFX_", "") === walker;
  const dressed = !!look && (!ownGfx(hairGfx) || look.cap === 1 || (look.cap > 1 && !ownGfx(LOOK_HATS[look.cap]?.gfx)));
  const shade = (ramp: readonly number[] | null | undefined, from = 0) =>
    ramp && ownMask
      ? (x: number, y: number) => {
          const i = (y * raw.width + x) * 4;
          const tone = ownMask.tones.get("a")?.get((raw.data[i]! << 16) | (raw.data[i + 1]! << 8) | raw.data[i + 2]!);
          return tone === undefined ? undefined : (ramp[Math.max(from, tone)] ?? ramp[ramp.length - 1]);
        }
      : undefined;
  const ownTop = [...(ownMask?.tones.get("t") ?? new Map<number, number>())].sort((a, b) => a[1] - b[1]).map(([color]) => color);
  const hairRamp = look ? (SWATCHES.hair[look.hair]?.ramp ?? styleRamps(look).hair) : undefined;
  const topRamp = look ? (SWATCHES.top[look.top]?.ramp ?? (lookSheet?.endsWith("_normal") ? undefined : styleRamps(look, true).top) ?? ownTop) : undefined;
  // de Bicycle e surfando o boneco é outro desenho: a roupa escolhida vem nas cores dela
  if (look && lookSheet) frame = applyLook(frame, lookSheet, look, index, lookSheet.endsWith("_normal") ? undefined : styleRamps(look, true));
  // a roupa de outro personagem (andando a pé): as linhas de baixo do boneco dele no mesmo quadro, com as cores por cima
  if (look && (lookSheet === "red_normal" || lookSheet === "green_normal")) {
    const source = async (gfx: string | null | undefined): Promise<StyleSource | undefined> => {
      const style = gfx ? world.graphics[gfx] : undefined;
      return style && style.width === info.width && style.height === info.height && style.frames >= 9 ? { gfx: gfx!, sheet: await image(style.file) } : undefined;
    };
    // a roupa do próprio jogador (o Red de Red, a Leaf de Leaf) é o desenho dele mesmo
    const other = styleGfx(look, "body");
    const body = other === name ? undefined : await source(other);
    if (body) frame = dressBody(frame, index, lookSheet, look, body);
    // o cabelo e o chapéu: camadas por cima do rosto do jogador
    if (dressed) {
      const headGfx = hairGfx ?? (lookSheet === "green_normal" ? "OBJ_EVENT_GFX_GREEN_NORMAL" : "OBJ_EVENT_GFX_RED_NORMAL");
      const hair = await source(headGfx);
      const hat = look.cap === 1 ? null : await source(LOOK_HATS[look.cap]?.gfx);
      const female = DOME_FEMALE.has(headGfx);
      const dome = await source(female ? DOME.female : DOME.male);
      frame = dressHead(frame, index, lookSheet, look, hair, hat, dome, body ? playerNeck(index) : info.height, body || !lookSheet.startsWith("green") ? undefined : { color: (shortHair ? shade(topRamp, 1) : shade(hairRamp)) ?? (() => undefined), short: shortHair });
    }
  }
  // de Bicycle e surfando: a cabeça vestida (cabelo e chapéu) no lugar da cabeça do boneco
  if (look && lookSheet && !lookSheet.endsWith("_normal") && dressed) {
    const sides = await Promise.all(
      (["down", "up", "left"] as const).map(async (side) => ({
        plain: (await sprite(world, walker + "@" + encodeLook({ ...look, head: 0, body: 0, cap: 0 }), side))!,
        dressed: (await sprite(world, walker + "@" + encodeLook({ ...look, body: 0 }), side))!,
      })),
    );
    const plainRide = shortHair ? shade(topRamp, 1) : shade(hairRamp);
    // de costas, a blusa onde estava o cabelo comprido escurece nas beiradas (como a pé)
    const hairAt = (x: number, y: number) => {
      const i = (y * raw.width + x) * 4;
      return x >= 0 && x < info.width && ownMask?.rows[y]?.[index * info.width + x] === "a" && !!raw.data[i + 3] && !!(raw.data[i]! | raw.data[i + 1]! | raw.data[i + 2]!);
    };
    const ride =
      shortHair && FACING_UP.has(index) && plainRide && topRamp && topRamp.length > 2
        ? (x: number, y: number) => {
            const color = plainRide(x, y);
            return color !== undefined && (!hairAt(x - 1, y) || !hairAt(x + 1, y)) ? topRamp[2] : color;
          }
        : plainRide;
    // de lado, o cabelo curto não deixa nada pendurado atrás: a jaqueta fica só onde estão as costas do Red no mesmo quadro
    const redInfo = shortHair && (index === 2 || index === 7 || index === 8) ? world.graphics[name.replace("GREEN", "RED")] : undefined;
    const red = redInfo && redInfo.width === info.width ? await image(redInfo.file) : undefined;
    // o que o Red tem ali (pele, blusa, mochila ou contorno, pelas letras da folha dele) vira a mesma parte da Leaf, nas cores do visual
    const redMask = red ? lookMask(lookSheet.replace("green", "red") as typeof lookSheet) : undefined;
    const ownRamp = (part: "skin" | "top" | "bag" | "bottom", letter: string) => SWATCHES[part][look[part]]?.ramp ?? [...(ownMask?.tones.get(letter) ?? new Map<number, number>())].sort((a, b) => a[1] - b[1]).map(([color]) => color);
    const below = red
      ? (x: number, y: number) => {
          const i = (y * red.width + index * info.width + x) * 4;
          if (!red.data[i + 3]) return null;
          const color = (red.data[i]! << 16) | (red.data[i + 1]! << 8) | red.data[i + 2]!;
          const letter = redMask?.rows[y]?.[index * info.width + x];
          if (!color || letter === "-") return 0;
          const part = letter === "s" ? "skin" : letter === "t" ? "top" : letter === "g" ? "bag" : letter === "b" ? "bottom" : undefined;
          const tone = part ? redMask?.tones.get(letter!)?.get(color) : undefined;
          const ramp = part && tone !== undefined ? ownRamp(part, letter!) : undefined;
          return ramp?.length ? ramp[Math.min(tone!, ramp.length - 1)] : ride?.(x, y);
        }
      : ride;
    frame = transplantHead(frame, sides, playerNeck(0) - 1, ownMask?.rows, index, below);
  }
  if (look && COLOR_PARTS.some((part) => look[part])) frame = keepEdges(frame, (await sprite(world, name + "@" + encodeLook({ ...look, ...UNCOLORED }), facing === "right" ? "left" : facing, step))!);
  return flip ? flipHorizontal(frame) : frame;
}


interface Layer {
  map: { width: number; height: number; below: string; above: string };
  dx: number;
  dy: number;
}

/** O mapa e os vizinhos (conexões, jogáveis ou só paisagem), deslocados em blocos. */
function neighbors(world: World, map: WorldMap): Layer[] {
  const result: Layer[] = [{ map, dx: 0, dy: 0 }];
  for (const connection of map.connections) {
    const other = world.maps[connection.map] ?? world.scenery[connection.map];
    if (!other) continue;
    if (connection.direction === "up") result.push({ map: other, dx: connection.offset, dy: -other.height });
    if (connection.direction === "down") result.push({ map: other, dx: connection.offset, dy: map.height });
    if (connection.direction === "left") result.push({ map: other, dx: -other.width, dy: connection.offset });
    if (connection.direction === "right") result.push({ map: other, dx: map.width, dy: connection.offset });
  }
  return result;
}

const rooms = new WeakMap<RgbaImage, { x: number; y: number; width: number; height: number }>();

/** Parte do mapa que não é só preto (a parede preta em volta dos cômodos fica de fora). */
export function roomBox(picture: RgbaImage): { x: number; y: number; width: number; height: number } {
  const cached = rooms.get(picture);
  if (cached) return cached;
  let left = picture.width;
  let top = picture.height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < picture.height; y++) {
    for (let x = 0; x < picture.width; x++) {
      const i = (y * picture.width + x) * 4;
      if (picture.data[i]! + picture.data[i + 1]! + picture.data[i + 2]! === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  const box = right > left ? { x: left, y: top, width: right - left, height: bottom - top } : { x: 0, y: 0, width: picture.width, height: picture.height };
  rooms.set(picture, box);
  return box;
}

export interface Camera {
  /** Canto de cima à esquerda da tela, em pixels do mapa. */
  originX: number;
  originY: number;
  viewW: number;
  viewH: number;
}

/** O que aparece na tela: 15 × 10 blocos em volta do jogador, ou o cômodo inteiro dentro de casa. */
export async function cameraFor(world: World, scene: Pick<SceneFrame, "map" | "player">): Promise<Camera> {
  const map = world.maps[scene.map];
  if (!map) throw new Error("Mapa desconhecido: " + scene.map);
  // dentro de casa a tela fica do tamanho do cômodo (sem a parte preta em volta) e a câmera não passa da parede
  const indoor = map.type === "MAP_TYPE_INDOOR";
  const room = indoor ? roomBox(await image(map.below)) : { x: 0, y: 0, width: map.width * 16, height: map.height * 16 };
  const viewW = indoor ? Math.min(SCREEN_W, room.width) : SCREEN_W;
  const viewH = indoor ? Math.min(SCREEN_H, room.height) : SCREEN_H;
  const clamp = (value: number, start: number, size: number, view: number) => (indoor ? Math.max(start, Math.min(value, start + size - view)) : value);
  // fora de casa isso dá o jogador na coluna 7, linha 4, como no GBA
  const originX = clamp(scene.player.x * 16 + 8 - viewW / 2, room.x, room.width, viewW);
  const originY = clamp(scene.player.y * 16 + 16 - viewH / 2, room.y, room.height, viewH);
  return { originX, originY, viewW, viewH };
}

/** Bloco (em coordenadas do mapa) que aparece na tela, nem que seja só um pedaço grande dele. */
export function onScreen(camera: Camera, x: number, y: number): boolean {
  const cx = x * 16 + 8;
  const cy = y * 16 + 8;
  return cx >= camera.originX && cx < camera.originX + camera.viewW && cy >= camera.originY && cy < camera.originY + camera.viewH;
}

export async function renderOverworld(world: World, scene: Omit<SceneFrame, "text">, options: { female: boolean; look?: string; scale?: number; labels?: MapLabel[]; menu?: MultichoiceWindow }): Promise<Buffer> {
  // com um multichoice aberto a tela é a do GBA inteira (a janela fica em tiles da tela), mesmo num cômodo pequeno
  const camera = options.menu ? { originX: scene.player.x * 16 + 8 - SCREEN_W / 2, originY: scene.player.y * 16 + 16 - SCREEN_H / 2, viewW: SCREEN_W, viewH: SCREEN_H } : await cameraFor(world, scene);
  const canvas = await composeOverworld(world, scene, camera, options);
  if (scene.monPic) await drawMonPic(canvas, scene, camera, scene.monPic);
  if (scene.boxes) await drawBoxes(canvas, scene.boxes);
  if (options.menu) await drawMultichoice(canvas, options.menu);
  const scale = options.scale ?? 3;
  if (!options.labels?.length) return encodePng(canvas, scale);
  const big = upscale(canvas, scale);
  await drawMapLabels(big, options.labels, camera, scale, scene.player);
  return encodePng(big, 1);
}

/** Uma etiqueta no mapa: o nome do que está naquele bloco (pessoa, porta, placa...). */
export interface MapLabel {
  text: string;
  x: number;
  y: number;
  /** Pessoas: a etiqueta fica em cima da cabeça (sprite de 32 px). */
  tall?: boolean;
}

/** Nome curto do destino do menu para a etiqueta no mapa ("Falar com Mamãe" vira "Mamãe"). */
export function shortLabel(label: string): string {
  if (/^(Subir|Descer) a escada/.test(label)) return "Escada";
  if (label === "Usar o PC") return "PC";
  // as cadeiras do Trade Center (cableClub.ts seatLabel), lado a lado na mesa
  if (/^Sentar à /.test(label)) return "Cadeira";
  if (/^Placa\b/.test(label)) return "Placa";
  return label
    .replace(/^(Falar com |Ver: |Entrar pelos fundos: |Entrar: |Sair pelos fundos para |Sair para |Ir para )/, "")
    .replace(/ \((norte|sul|leste|oeste|d[aeo] [^)]+)\)$/, "")
    .replace(/^(Centro Pokémon|Poké Mart|Ginásio) de .+$/, "$1");
}

const LABEL_TEXT_SCALE = 2;
const LABEL_ALPHA = 0.45;
const NO_SHADOW: [number, number, number] = [1, 2, 3];

/** Etiquetas com fundo preto meio transparente e texto branco (fonte pequena do jogo), sem uma cobrir a outra. */
async function drawMapLabels(target: RgbaImage, labels: MapLabel[], camera: Camera, scale: number, player: { x: number; y: number }): Promise<void> {
  const battle = await loadDefaultBattleAssets();
  const fonts = await battle.fontSet("firered-leafgreen");
  const face = fonts.faces.small!;
  type Box = { x: number; y: number; width: number; height: number };
  const placed: Box[] = [];
  const hit = (box: Box, other: Box, gap: number) => box.x < other.x + other.width + gap && other.x < box.x + box.width + gap && box.y < other.y + other.height + gap && other.y < box.y + box.height + gap;
  // as pessoas da tela: uma etiqueta não cobre o sprite de outra pessoa
  const spriteBox = (x: number, y: number) => ({ x: (x * 16 - camera.originX) * scale, y: (y * 16 - 10 - camera.originY) * scale, width: 16 * scale, height: 26 * scale });
  const sprites: { owner: MapLabel | null; box: Box }[] = [{ owner: null, box: spriteBox(player.x, player.y) }, ...labels.filter((label) => label.tall).map((label) => ({ owner: label, box: spriteBox(label.x, label.y) }))];
  const blocked = (box: Box, owner: MapLabel) => placed.some((other) => hit(box, other, 2)) || sprites.some((sprite) => sprite.owner !== owner && hit(box, sprite.box, 0));
  for (const label of [...labels].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const tokens = encodeText(label.text, fonts.charmap);
    const textWidth = measureText(tokens, fonts.faces, "small");
    if (!textWidth) continue;
    const glyphs = createImage(textWidth + 1, face.maxLetterHeight + 2);
    drawText(glyphs, tokens, { fonts: fonts.faces, font: "small", x: 0, y: 0, colors: { fg: [255, 255, 255], shadow: NO_SHADOW, bg: null } });
    // só o traço do texto, sem a sombra da fonte (fica mais leve)
    for (let i = 0; i < glyphs.data.length; i += 4) if (glyphs.data[i] === NO_SHADOW[0] && glyphs.data[i + 1] === NO_SHADOW[1] && glyphs.data[i + 2] === NO_SHADOW[2]) glyphs.data[i + 3] = 0;
    const text = upscale(cropToInk(glyphs), LABEL_TEXT_SCALE);
    const width = text.width + 6;
    const height = text.height + 4;
    const centerX = (label.x * 16 + 8 - camera.originX) * scale;
    const top = (label.y * 16 - (label.tall ? 11 : 1) - camera.originY) * scale - height;
    const below = (label.y * 16 + 16 - camera.originY) * scale + 2;
    const fit = (y: number): Box => ({ x: Math.round(Math.max(0, Math.min(target.width - width, centerX - width / 2))), y: Math.round(Math.max(0, Math.min(target.height - height, y))), width, height });
    // em cima; se cobrir outra etiqueta ou pessoa, embaixo dos pés; senão um pouco mais para cima
    const box = [fit(top), fit(below), fit(top - height - 2), fit(below + height + 2)].find((candidate) => !blocked(candidate, label));
    if (!box) continue;
    placed.push(box);
    shade(target, box);
    blit(target, text, box.x + 3, box.y + 2);
  }
}

function cropToInk(image: RgbaImage): RgbaImage {
  let top = image.height;
  let bottom = -1;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4 + 3]) {
        top = Math.min(top, y);
        bottom = y;
        break;
      }
    }
  }
  return bottom < 0 ? image : cropImage(image, 0, top, image.width, bottom - top + 1);
}

/** Escurece o retângulo (cantos arredondados de 1 px). */
function shade(target: RgbaImage, box: { x: number; y: number; width: number; height: number }): void {
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      const edgeX = x === box.x || x === box.x + box.width - 1;
      const edgeY = y === box.y || y === box.y + box.height - 1;
      if (edgeX && edgeY) continue;
      const i = (y * target.width + x) * 4;
      for (let c = 0; c < 3; c++) target.data[i + c] = Math.round(target.data[i + c]! * (1 - LABEL_ALPHA));
    }
  }
}

/**
 * ScriptMenu_ShowPokemonPic: janela padrão de 8x8 tiles em (x, y) da tela e o sprite de frente no meio
 * (CreateMonSprite_PicBox em 8x + 40, 8y + 40). A tela do GBA tem o jogador no bloco (7, 4).
 */
export const BOX_TEXT = { money: "DINHEIRO", coins: "FICHAS", powder: "PÓ" } as const;

/**
 * A caixa de dinheiro ou de fichas (DrawMoneyBox / ShowCoinsWindow): janela 8x3 tiles em (x + 1, y + 1) com moldura
 * padrão, o título em FONT_NORMAL e o valor em FONT_SMALL alinhado à direita na 2ª linha.
 */
export async function drawInfoBox(target: RgbaImage, tile: { x: number; y: number }, title: string, value: string): Promise<void> {
  const [battle, bag] = await Promise.all([loadDefaultBattleAssets(), loadDefaultBagAssets()]);
  const fonts = await battle.fontSet("firered-leafgreen");
  const set = bag.set("firered-leafgreen");
  const frame = await battle.image(set.moneyBox.frame);
  const box = { x: (tile.x + 1) * 8, y: (tile.y + 1) * 8, width: 64, height: 24 };
  const piece = (index: number, x: number, y: number) => blit(target, frame, x, y, { sx: (index % 3) * 8, sy: Math.floor(index / 3) * 8, width: 8, height: 8 });
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  piece(0, box.x - 8, box.y - 8);
  piece(2, right, box.y - 8);
  piece(6, box.x - 8, bottom);
  piece(8, right, bottom);
  for (let x = box.x; x < right; x += 8) {
    piece(1, x, box.y - 8);
    piece(7, x, bottom);
  }
  for (let y = box.y; y < bottom; y += 8) {
    piece(3, box.x - 8, y);
    piece(5, right, y);
  }
  const palette = set.moneyBox.palette;
  fillRect(target, box.x, box.y, box.width, box.height, palette[1]!);
  const colors = { fg: palette[2]!, shadow: palette[3]!, bg: palette[1]! };
  const print = (font: string, line: string, x: number, y: number) => drawText(target, encodeText(line, fonts.charmap), { fonts: fonts.faces, font, x: box.x + x, y: box.y + y, colors, clip: box });
  print("normal", title, 0, 0);
  print("small", value, box.width - measureText(encodeText(value, fonts.charmap), fonts.faces, "small"), 12);
}

/** PrintMoneyAmountInMoneyBox: 6 casas alinhadas à direita com o ¥ colado. */
export function moneyBoxValue(amount: number): string {
  const digits = String(Math.min(999999, Math.max(0, Math.trunc(amount))));
  return " ".repeat(6 - digits.length) + "¥" + digits;
}

/** PrintCoinsString: "{4 casas} FICHAS". */
export function coinsBoxValue(coins: number): string {
  return String(Math.min(9999, Math.max(0, Math.trunc(coins)))).padStart(4, " ") + " " + BOX_TEXT.coins;
}

async function drawBoxes(canvas: RgbaImage, boxes: NonNullable<SceneFrame["boxes"]>): Promise<void> {
  if (boxes.money !== undefined) await drawInfoBox(canvas, boxes.moneyAt ?? { x: 0, y: 0 }, BOX_TEXT.money, moneyBoxValue(boxes.money));
  if (boxes.coins !== undefined) await drawInfoBox(canvas, boxes.coinsAt ?? { x: 0, y: 0 }, BOX_TEXT.coins, coinsBoxValue(boxes.coins));
  // DisplayBerryPowderVendorMenu: janela 8x3 em (1, 1) com "POWDER" e a quantidade em 5 casas
  if (boxes.powder !== undefined) await drawInfoBox(canvas, { x: 0, y: 0 }, BOX_TEXT.powder, String(Math.min(99999, Math.max(0, Math.trunc(boxes.powder)))).padStart(5, " "));
}

async function drawMonPic(canvas: RgbaImage, scene: Omit<SceneFrame, "text">, camera: Camera, pic: NonNullable<SceneFrame["monPic"]>): Promise<void> {
  const [battle, bag, sprites] = await Promise.all([loadDefaultBattleAssets(), loadDefaultBagAssets(), loadDefaultSprites()]);
  const screenX = scene.player.x * 16 - 112 - camera.originX;
  const screenY = scene.player.y * 16 - 64 - camera.originY;
  const left = Math.max(8, Math.min(canvas.width - 72, screenX + pic.x * 8));
  const top = Math.max(8, Math.min(canvas.height - 72, screenY + pic.y * 8));
  const set = bag.set("firered-leafgreen");
  const frame = await battle.image(set.moneyBox.frame);
  const tile = (index: number, x: number, y: number) => blit(canvas, frame, x, y, { sx: (index % 3) * 8, sy: Math.floor(index / 3) * 8, width: 8, height: 8 });
  for (let i = 0; i < 8; i++) {
    tile(1, left + i * 8, top - 8);
    tile(7, left + i * 8, top + 64);
    tile(3, left - 8, top + i * 8);
    tile(5, left + 64, top + i * 8);
  }
  tile(0, left - 8, top - 8);
  tile(2, left + 64, top - 8);
  tile(6, left - 8, top + 64);
  tile(8, left + 64, top + 64);
  fillRect(canvas, left, top, 64, 64, set.moneyBox.palette[1]!);
  // OpenMuseumFossilPic: no lugar do Pokémon, o desenho do fóssil do Museu
  if (pic.fossil) {
    const fossil = await image("assets/overworld/fossils/" + pic.fossil + ".png").catch(() => undefined);
    if (fossil) blit(canvas, fossil, left, top);
    return;
  }
  const pokemon = sprites.getPokemon(pic.species);
  const form = pokemon ? sprites.findForm(pokemon) : undefined;
  const resolved = pokemon && form ? sprites.resolve({ pokemon, form }, { facing: "front", shiny: false, gender: "male", animated: false, versionGroup: "firered-leafgreen" }) : undefined;
  if (resolved) blit(canvas, await battle.image(resolved.path), left, top);
}

/** O mapa, os personagens e o jogador vistos por uma câmera (a tela do campo ou o pedaço do mapa na loja). */
/** As camadas do mapa com os blocos trocados por setmetatile (cada bloco substitui os 16x16 pixels, inclusive o transparente). */
async function patchedLayers(map: WorldMap, tiles: SceneFrame["tiles"]): Promise<{ below: RgbaImage; above: RgbaImage }> {
  const below = await image(map.below);
  const above = await image(map.above);
  const swaps = Object.entries(tiles ?? {}).filter(([, tile]) => map.metatiles?.[tile.metatile]);
  if (!swaps.length) return { below, above };
  const copy = (source: RgbaImage): RgbaImage => ({ width: source.width, height: source.height, data: new Uint8Array(source.data) });
  const out = { below: copy(below), above: copy(above) };
  for (const [key, tile] of swaps) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    const art = map.metatiles![tile.metatile]!;
    for (const [layer, file] of [["below", art.below], ["above", art.above]] as const) {
      const piece = await image(file);
      const target = out[layer];
      for (let row = 0; row < 16; row++) {
        const start = ((y * 16 + row) * target.width + x * 16) * 4;
        if (start < 0 || start + 64 > target.data.length) continue;
        target.data.set(piece.data.subarray(row * 64, row * 64 + 64), start);
      }
    }
  }
  return out;
}

export async function composeOverworld(world: World, scene: Omit<SceneFrame, "text">, camera: Camera, options: { female: boolean; look?: string; hidePlayer?: boolean }): Promise<RgbaImage> {
  const map = world.maps[scene.map];
  if (!map) throw new Error("Mapa desconhecido: " + scene.map);
  const { originX, originY, viewW, viewH } = camera;
  const canvas = createImage(viewW, viewH);
  for (let i = 3; i < canvas.data.length; i += 4) canvas.data[i] = 255;
  const layers = neighbors(world, map);
  // fora de todos os mapas: o bloco de borda repetido (árvores, água, parede), nunca preto
  const borderBelow = await image(map.border.below);
  const borderAbove = await image(map.border.above);
  const outside: { x: number; y: number; sx: number; sy: number }[] = [];
  const firstX = Math.floor(originX / 16);
  const firstY = Math.floor(originY / 16);
  for (let my = firstY; my <= firstY + viewH / 16; my++) {
    for (let mx = firstX; mx <= firstX + viewW / 16; mx++) {
      const covered = layers.some((layer) => mx >= layer.dx && mx < layer.dx + layer.map.width && my >= layer.dy && my < layer.dy + layer.map.height);
      if (covered) continue;
      const sx = (((mx % map.border.width) + map.border.width) % map.border.width) * 16;
      const sy = (((my % map.border.height) + map.border.height) % map.border.height) * 16;
      outside.push({ x: mx * 16 - originX, y: my * 16 - originY, sx, sy });
      blit(canvas, borderBelow, mx * 16 - originX, my * 16 - originY, { sx, sy, width: 16, height: 16 });
    }
  }
  const own = await patchedLayers(map, scene.tiles);
  for (const layer of layers) blit(canvas, layer.map === map ? own.below : await image(layer.map.below), layer.dx * 16 - originX, layer.dy * 16 - originY);
  const who = options.female ? "GREEN" : "RED";
  const playerGfx = scene.avatar === "surf" ? "OBJ_EVENT_GFX_" + who + "_SURF" : scene.avatar === "bike" ? "OBJ_EVENT_GFX_" + who + "_BIKE" : "OBJ_EVENT_GFX_" + who + "_NORMAL";
  const actors = [
    ...scene.objects.map((object) => ({ gfx: object.gfx, x: object.x, y: object.y, facing: object.facing, player: false })),
    ...(options.hidePlayer ? [] : [{ gfx: (world.graphics[playerGfx] ? playerGfx : "OBJ_EVENT_GFX_" + who + "_NORMAL") + (options.look ? "@" + options.look : ""), x: scene.player.x, y: scene.player.y, facing: scene.player.facing, player: true }]),
  ].sort((a, b) => a.y - b.y);
  const grass = world.graphics.TALL_GRASS ? await image(world.graphics.TALL_GRASS.file) : undefined;
  for (const actor of actors) {
    // outro jogador (service.ts otherPlayers): o boneco do jogador dele, de Bicycle ou surfando como na tela dele
    const rider = /^OBJ_EVENT_GFX_(RED|GREEN)_(BIKE|SURF)(@|$)/.exec(actor.gfx);
    // surfando: a prancha azul embaixo (sSurfBlobAnim: 0 de frente, 2 de costas, 4 de lado) e o jogador sentado nela
    const surfing = actor.player ? scene.avatar === "surf" : rider?.[2] === "SURF";
    if (surfing) {
      const blob = await surfBlob(world, actor.player ? who : rider![1]!, actor.facing);
      if (blob) blit(canvas, blob, actor.x * 16 + 8 - blob.width / 2 - originX, actor.y * 16 + 16 - blob.height + 4 - originY);
    }
    const picture = await sprite(world, actor.gfx, actor.facing);
    if (!picture) continue;
    // o velhinho deitado ocupa dois blocos a partir do dele; a Bicycle (32 px) fica centrada no bloco
    const x = actor.x * 16 + (picture.width > 16 && !actor.player && !rider ? 0 : 8 - picture.width / 2) - originX;
    const y = actor.y * 16 + 16 - picture.height - originY - (surfing ? 4 : 0);
    blit(canvas, picture, x, y);
    // no mato alto, a folhagem (FLDEFF_TALL_GRASS parado: o quadro 0) cobre as pernas
    const cell = liveCell(map, scene.tiles, actor.x, actor.y);
    if (!surfing && grass && cell !== undefined && cellBehavior(cell) === world.behaviors.MB_TALL_GRASS) blit(canvas, grass, actor.x * 16 - originX, actor.y * 16 - originY, { sx: 0, sy: 0, width: 16, height: 16 });
  }
  for (const layer of layers) blit(canvas, layer.map === map ? own.above : await image(layer.map.above), layer.dx * 16 - originX, layer.dy * 16 - originY);
  for (const tile of outside) blit(canvas, borderAbove, tile.x, tile.y, { sx: tile.sx, sy: tile.sy, width: 16, height: 16 });
  if (scene.dark) darken(canvas, scene.player.x * 16 + 8 - originX, scene.player.y * 16 + 8 - originY);
  return canvas;
}

/** Caverna sem Flash (sFlashLevelToRadius): tudo preto menos um círculo pequeno em volta do jogador. */
const DARK_RADIUS = 28;

function darken(canvas: RgbaImage, cx: number, cy: number): void {
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= DARK_RADIUS ** 2) continue;
      const i = (y * canvas.width + x) * 4;
      canvas.data[i] = canvas.data[i + 1] = canvas.data[i + 2] = 0;
    }
  }
}

async function surfBlob(world: World, who: string, facing: Facing): Promise<RgbaImage | undefined> {
  const info = world.graphics["SURF_BLOB_" + who];
  if (!info) return undefined;
  const sheet = await image(info.file);
  const index = facing === "up" ? 2 : facing === "left" || facing === "right" ? 4 : 0;
  const frame = createImage(info.width, info.height);
  blit(frame, sheet, 0, 0, { sx: index * info.width, sy: 0, width: info.width, height: info.height });
  return facing === "right" ? flipHorizontal(frame) : frame;
}
