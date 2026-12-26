import { readFile } from "node:fs/promises";
import { paths } from "../../shared/paths.js";
import { blit, createImage, decodeRgba, encodePng, flipHorizontal, type RgbaImage } from "../battle-render/image.js";
import { localizeImage } from "../battle-render/localize.js";
import { loadDefaultBagAssets } from "../bag-render/index.js";
import { loadDefaultBattleAssets, loadDefaultSprites } from "../battle-render/scene.js";
import { cropImage, fillRect, upscale } from "../battle-render/image.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { drawMultichoice, type MultichoiceWindow } from "../pc-render/menus.js";
import { drawEmeraldBattlePointsBox, drawEmeraldCoinsBox, drawEmeraldFloorBox, drawEmeraldMonPic, drawEmeraldMoneyBox, drawEmeraldMultichoice, drawEmeraldPowderBox } from "../hoenn-render/field.js";
import { emeraldKit } from "../hoenn-render/kit.js";
import { drawCallWindow } from "../hoenn-render/pokenav.js";
import type { BattleRenderVersionGroup } from "../battle-render/assets.js";
import { dressedMapSheet } from "../look/overworld.js";
import { dressedPhoto } from "../look/render.js";
import { numbered, unnumbered } from "./labels.js";
import type { Facing, SceneFrame } from "./state.js";
import { TREE_FRAMES, treeSheet } from "./emerald/berryTrees.js";
import { darkensMap, drawWeather, overlay, weatherNow } from "./weather.js";
import { cellBehavior, cellElevation, liveCell, type World, type WorldMap } from "./world.js";

/** Tela do GBA: 15 × 10 blocos de 16 px. */
const SCREEN_W = 240;
const SCREEN_H = 160;

/**
 * Imagens já abertas, das usadas há mais tempo para as mais recentes. Kanto inteiro aberto passa de 300 MB, então
 * guarda só até imageBudget bytes e fecha as mais antigas (o site tem 512 MB, e guarda menos: limitImages).
 */
const images = new Map<string, { image: Promise<RgbaImage>; bytes: number }>();
let imageBudget = 64 * 1024 * 1024;
let imageBytes = 0;

export function limitImages(bytes: number): void {
  imageBudget = bytes;
}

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
  // "pyramid-floor-0-below.png#0,3,…:4,7;12,3;…": o andar da Battle Pyramid, com os pedaços dele e os blocos de saída cobertos
  const [strip, floor] = file.split("#") as [string, string | undefined];
  const [base, code] = file.split("@") as [string, string | undefined];
  // "foto.png@código": a foto de frente da Leaf com o visual do site; "green_normal.png@código": o boneco do mapa
  const dressed = code !== undefined ? (dressedPhoto(file) ?? dressedMapSheet(file)) : undefined;
  const loaded = floor !== undefined ? image(strip).then((pieces) => pyramidFloorImage(pieces, floor)) : code !== undefined ? (dressed ? Promise.resolve(dressed) : image(base)) : readFile(paths.resolve(file)).then(async (buffer) => localizeImage(file, await decodeRgba(buffer)));
  const entry = { image: loaded, bytes: 0 };
  images.set(file, entry);
  entry.image.then(
    (decoded) => {
      if (images.get(file) !== entry) return;
      entry.bytes = decoded.data.byteLength;
      imageBytes += entry.bytes;
      for (const [oldest] of images) {
        if (imageBytes <= imageBudget || oldest === file) break;
        forget(oldest);
      }
    },
    () => {
      if (images.get(file) === entry) images.delete(file);
    },
  );
  return entry.image;
}

/** Os 16 pedaços da Battle Pyramid no lugar de cada um; na tira eles estão lado a lado e, no fim, o bloco que cobre a saída dos outros. */
function pyramidFloorImage(strip: RgbaImage, layout: string): RgbaImage {
  const [squares, covered] = layout.split(":") as [string, string];
  const floor = createImage(512, 512);
  squares.split(",").forEach((offset, square) => blit(floor, strip, (square % 4) * 128, Math.floor(square / 4) * 128, { sx: Number(offset) * 128, sy: 0, width: 128, height: 128 }));
  for (const tile of covered.split(";")) {
    const [x, y] = tile.split(",").map(Number) as [number, number];
    fillRect(floor, x * 16, y * 16, 16, 16, null);
    blit(floor, strip, x * 16, y * 16, { sx: strip.width - 16, sy: 0, width: 16, height: 16 });
  }
  return floor;
}

/**
 * Quadro do sprite: 0 = de frente, 1 = de costas, 2 = de lado (a direita é o lado espelhado). Com 9 quadros, os passos
 * 1 e 2 da caminhada ficam depois: 3-4 de frente, 5-6 de costas, 7-8 de lado.
 */
const STILL = new Set(["OBJ_EVENT_GFX_CUT_TREE", "OBJ_EVENT_GFX_ROCK_SMASH_ROCK", "OBJ_EVENT_GFX_CUTTABLE_TREE", "OBJ_EVENT_GFX_BREAKABLE_ROCK", "OBJ_EVENT_GFX_RAYQUAZA"]);

/** `running`: o Brendan e a May (18 quadros) correm com os quadros 9 a 17, na mesma ordem dos de andar. */
function frameFor(facing: Facing, frames: number, step: 0 | 1 | 2 = 0, running = false): { index: number; flip: boolean } {
  if (frames < 3) return { index: 0, flip: false };
  const base = facing === "up" ? 1 : facing === "left" || facing === "right" ? 2 : 0;
  return { index: (step && frames >= 9 ? 3 + base * 2 + step - 1 : base) + (running && frames === 18 ? 9 : 0), flip: facing === "right" };
}

/** sAnimTable_Fishing com a vara já na água (o último quadro de cada lado): 0-3 de lado, 4-7 de costas, 8-11 de frente. */
const fishingFrame = (facing: Facing) => ({ index: facing === "up" ? 7 : facing === "down" ? 11 : 3, flip: facing === "right" });

/** O boneco do jogador: o Red ou a Leaf, os mesmos nas duas regiões. Sem desenho próprio (pescando, regando), ele fica de pé. */
export function playerGraphics(female: boolean, avatar?: SceneFrame["avatar"]): string {
  const pose = avatar === "surf" || avatar === "dive" ? "_SURF" : avatar === "bike" || avatar === "acro-bike" ? "_BIKE" : "_NORMAL";
  return "OBJ_EVENT_GFX_" + (female ? "GREEN" : "RED") + pose;
}

/** Debaixo d'água, quem mergulha e o Pokémon que o leva ficam na cor do fundo do mar, como no Emerald. */
export function sunk(picture: RgbaImage): RgbaImage {
  const data = Uint8Array.from(picture.data);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i]! * 0.62;
    data[i + 1] = data[i + 1]! * 0.72;
    data[i + 2] = data[i + 2]! * 0.95;
  }
  return { ...picture, data };
}

/** O sprite virado para o lado (parado, ou num dos dois passos da caminhada). "OBJ_EVENT_GFX_GREEN_NORMAL@código": a Leaf com o visual. */
export async function sprite(world: World, gfx: string, facing: Facing, step: 0 | 1 | 2 = 0, running = false): Promise<RgbaImage | undefined> {
  const [who, code] = gfx.split("@") as [string, string | undefined];
  // "BERRY_TREE_ORAN/5": a planta na fase em que está
  const [name, stage] = who.split("/") as [string, string | undefined];
  const info = world.graphics[name];
  if (!info) return undefined;
  const rock = name === "OBJ_EVENT_GFX_DEOXYS_TRIANGLE" && code ? await image("assets/hoenn/films/rock-" + code + ".png").catch(() => undefined) : undefined;
  const sheet = rock ?? (await image(stage ? treeSheet(name) : code ? info.file + "@" + code : info.file));
  // a Arvorezinha e a pedra rachada não viram: os outros quadros são a animação do Cut e do Rock Smash
  const { index, flip } = stage ? { index: TREE_FRAMES[Number(stage)] ?? 0, flip: false } : STILL.has(name) ? { index: 0, flip: false } : name.endsWith("_FISHING") ? fishingFrame(facing) : name.endsWith("_FIELD_MOVE") ? { index: 4, flip: false } : frameFor(facing, info.frames, step, running);
  const frame = createImage(info.width, info.height);
  blit(frame, sheet, 0, 0, { sx: index * info.width, sy: 0, width: info.width, height: info.height });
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

export async function renderOverworld(world: World, scene: Omit<SceneFrame, "text">, options: { female: boolean; look?: string; scale?: number; labels?: MapLabel[]; menu?: MultichoiceWindow; versionGroup?: BattleRenderVersionGroup; /** Moldura das janelas do Emerald (OPTION, de 1 a 20). */ frame?: number }): Promise<Buffer> {
  // com um multichoice aberto a tela é a do GBA inteira (a janela fica em tiles da tela), mesmo num cômodo pequeno
  const camera = options.menu || scene.call ? { originX: scene.player.x * 16 + 8 - SCREEN_W / 2, originY: scene.player.y * 16 + 16 - SCREEN_H / 2, viewW: SCREEN_W, viewH: SCREEN_H } : await cameraFor(world, scene);
  const canvas = await composeOverworld(world, scene, camera, options);
  if (options.versionGroup === "emerald") {
    if (scene.monPic) {
      const { left, top } = monPicAt(canvas, scene, camera, scene.monPic);
      await drawEmeraldMonPic(canvas, scene.monPic.species, { x: left / 8 - 1, y: top / 8 - 1 }, options.frame, scene.monPic.look);
    }
    if (scene.boxes?.money !== undefined) await drawEmeraldMoneyBox(canvas, scene.boxes.money, scene.boxes.moneyAt, options.frame);
    if (scene.boxes?.coins !== undefined) await drawEmeraldCoinsBox(canvas, scene.boxes.coins, scene.boxes.coinsAt, options.frame);
    if (scene.boxes?.powder !== undefined) await drawEmeraldPowderBox(canvas, scene.boxes.powder, options.frame);
    if (scene.boxes?.floor !== undefined) await drawEmeraldFloorBox(canvas, scene.boxes.floor, options.frame);
    if (scene.boxes?.battlePoints !== undefined) await drawEmeraldBattlePointsBox(canvas, scene.boxes.battlePoints, options.frame);
    if (options.menu) await drawEmeraldMultichoice(canvas, options.menu, options.frame);
    if (scene.call) await drawCallWindow(canvas, await emeraldKit(), scene.call, 15);
  } else {
    if (scene.monPic) await drawMonPic(canvas, scene, camera, scene.monPic);
    if (scene.boxes) await drawBoxes(canvas, scene.boxes);
    if (options.menu) await drawMultichoice(canvas, options.menu);
  }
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

/**
 * Nome curto do destino do menu para a etiqueta no mapa ("Falar com Mamãe" vira "Mamãe"). Com o número dos repetidos
 * (index), a etiqueta leva o mesmo número do menu: "Falar com Arvorezinha 2" vira "Arvorezinha 2".
 */
export function shortLabel(label: string, index?: number): string {
  return index === undefined ? baseLabel(label) : numbered(baseLabel(unnumbered(label, index)), index);
}

function baseLabel(label: string): string {
  if (/^(Subir|Descer) a escada/.test(label)) return "Escada";
  if (label === "Usar o PC") return "PC";
  // as cadeiras do Trade Center (cableClub.ts seatLabel), lado a lado na mesa
  if (/^Sentar à /.test(label)) return "Cadeira";
  if (/^Placa\b/.test(label)) return "Placa";
  return label
    .replace(/^(Falar com |Ver: |Entrar pelos fundos: |Entrar: |Sair pelos fundos para |Subir para |Descer para |Teleporte para |Sair para |Ir para )/, "")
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

function monPicAt(canvas: RgbaImage, scene: Omit<SceneFrame, "text">, camera: Camera, pic: NonNullable<SceneFrame["monPic"]>): { left: number; top: number } {
  const screenX = scene.player.x * 16 - 112 - camera.originX;
  const screenY = scene.player.y * 16 - 64 - camera.originY;
  return { left: Math.max(8, Math.min(canvas.width - 72, screenX + pic.x * 8)), top: Math.max(8, Math.min(canvas.height - 72, screenY + pic.y * 8)) };
}

async function drawMonPic(canvas: RgbaImage, scene: Omit<SceneFrame, "text">, camera: Camera, pic: NonNullable<SceneFrame["monPic"]>): Promise<void> {
  const [battle, bag, sprites] = await Promise.all([loadDefaultBattleAssets(), loadDefaultBagAssets(), loadDefaultSprites()]);
  const { left, top } = monPicAt(canvas, scene, camera, pic);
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
export async function patchedLayers(map: WorldMap, tiles: SceneFrame["tiles"]): Promise<{ below: RgbaImage; above: RgbaImage }> {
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

/** options.look: o código do visual (lookCode: a Leaf vestida ou as cores do Red), para o boneco do jogador no mapa. */
export async function composeOverworld(world: World, scene: Omit<SceneFrame, "text">, camera: Camera, options: { female: boolean; look?: string; hidePlayer?: boolean }): Promise<RgbaImage> {
  const map = world.maps[scene.map];
  if (!map) throw new Error("Mapa desconhecido: " + scene.map);
  const { originX, originY, viewW, viewH } = camera;
  const canvas = createImage(viewW, viewH);
  for (let i = 3; i < canvas.data.length; i += 4) canvas.data[i] = 255;
  const layers = neighbors(world, map);
  const weather = weatherNow(scene.weather ?? map.weather);
  // WEATHER_SHADE (Viridian Forest, Pokémon Mansion) e a chuva de Hoenn: as paletas do mapa escurecem; os bonecos não
  const tone = (picture: RgbaImage): RgbaImage => (darkensMap(weather) ? shaded(picture) : picture);
  // fora de todos os mapas: o bloco de borda repetido (árvores, água, parede), nunca preto
  const borderBelow = tone(await image(map.border.below));
  const borderAbove = tone(await image(map.border.above));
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
  for (const layer of layers) blit(canvas, tone(layer.map === map ? own.below : await image(layer.map.below)), layer.dx * 16 - originX, layer.dy * 16 - originY);
  // WEATHER_FOG_HORIZONTAL: a névoa por cima do chão e embaixo dos bonecos e da camada de cima (prioridade 2), BLDALPHA 12/8;
  // debaixo d'água a mesma névoa quase não aparece (BLDALPHA 4/16)
  if ((weather === "fog" || weather === "underwater-bubbles") && world.graphics.FOG_HORIZONTAL) overlay(canvas, await image(world.graphics.FOG_HORIZONTAL.file), originX, originY, weather === "fog" ? 12 : 4, weather === "fog" ? 8 : 16);
  const hoenn = world.region === "hoenn";
  const actors = [
    ...scene.objects.map((object) => ({ gfx: object.gfx, x: object.x, y: object.y, facing: object.facing, player: false, elevation: object.elevation ?? map.objects.find((entry) => entry.id === object.id)?.elevation })),
    ...(options.hidePlayer || scene.playerHidden ? [] : [{ gfx: playerGraphics(options.female, scene.avatar) + (options.look ? "@" + options.look : ""), x: scene.player.x, y: scene.player.y, facing: scene.player.facing, player: true, elevation: scene.player.elevation }]),
  ].sort((a, b) => a.y - b.y);
  // o que cobre os pés de quem está parado no bloco: o mato, e em Hoenn também o mato altíssimo, o baixo e a fonte termal
  const covers = new Map<number, RgbaImage>();
  for (const [behavior, key] of [["MB_TALL_GRASS", "TALL_GRASS"], ["MB_LONG_GRASS", "LONG_GRASS"], ["MB_SHORT_GRASS", "SHORT_GRASS"], ["MB_HOT_SPRINGS", "HOT_SPRINGS_WATER"]] as const) {
    const info = world.graphics[key];
    if (!info || world.behaviors[behavior] === undefined) continue;
    // sBasePaletteColorMapTypes: em Hoenn a paleta desses efeitos (do 12 em diante) escurece junto com o mapa
    const picture = await image(info.file);
    covers.set(world.behaviors[behavior], hoenn ? tone(picture) : picture);
  }
  const drawActor = async (actor: (typeof actors)[number]) => {
    // outro jogador (service.ts otherPlayers): o boneco do jogador dele, de Bicycle ou surfando como na tela dele (com "@código", o visual da Leaf dele)
    const rider = /^OBJ_EVENT_GFX_(RED|GREEN)_(BIKE|SURF)(@.*)?$/.exec(actor.gfx);
    // surfando: a prancha azul embaixo (sSurfBlobAnim: 0 de frente, 2 de costas, 4 de lado) e o jogador sentado nela
    const surfing = rider?.[2] === "SURF";
    const wet = (picture: RgbaImage) => (surfing && map.type === "MAP_TYPE_UNDERWATER" ? sunk(picture) : picture);
    if (surfing) {
      const blob = await surfBlob(world, rider![1]!, actor.facing);
      if (blob) blit(canvas, wet(blob), actor.x * 16 + 8 - blob.width / 2 - originX, actor.y * 16 + 16 - blob.height + 4 - originY);
    }
    const picture = await sprite(world, actor.gfx, actor.facing);
    if (!picture) return;
    // AlignFishingAnimationFrames: a vara estica o desenho para o lado da água
    const rod = actor.gfx.endsWith("_FISHING");
    // o velhinho deitado ocupa dois blocos a partir do dele; a Bicycle (32 px) fica centrada no bloco, como tudo em Hoenn
    const x = actor.x * 16 + (picture.width > 16 && !actor.player && !rider && !hoenn ? 0 : 8 - picture.width / 2) - originX + (!rod ? 0 : actor.facing === "left" ? -8 : actor.facing === "right" ? 8 : 0);
    const y = actor.y * 16 + 16 - picture.height - originY - (surfing ? 4 : 0) + (rod && actor.facing === "down" ? 8 : 0);
    blit(canvas, wet(picture), x, y);
    // no mato alto, a folhagem (FLDEFF_TALL_GRASS parado: o quadro 0) cobre as pernas
    const cell = liveCell(map, scene.tiles, actor.x, actor.y);
    const cover = cell === undefined || surfing ? undefined : covers.get(cellBehavior(cell));
    if (cover) blit(canvas, cover, actor.x * 16 - originX, actor.y * 16 - originY, { sx: 0, sy: 0, width: 16, height: 16 });
  };
  // sElevationToPriority (a mesma tabela no FireRed e no Emerald): nas alturas pares de 4 a 12 (o alto da Safari Zone, as pontes de Fortree e da Rota 120) a pessoa fica por cima da camada de cima
  const raised = (actor: (typeof actors)[number]) => {
    const cell = liveCell(map, scene.tiles, actor.x, actor.y);
    const elevation = actor.elevation ?? (cell === undefined ? 3 : cellElevation(cell));
    return elevation >= 4 && elevation <= 14 && (elevation % 2 === 0 || elevation === 13);
  };
  for (const actor of actors) if (!raised(actor)) await drawActor(actor);
  for (const layer of layers) blit(canvas, tone(layer.map === map ? own.above : await image(layer.map.above)), layer.dx * 16 - originX, layer.dy * 16 - originY);
  for (const tile of outside) blit(canvas, borderAbove, tile.x, tile.y, { sx: tile.sx, sy: tile.sy, width: 16, height: 16 });
  for (const actor of actors) if (raised(actor)) await drawActor(actor);
  // FldEff_HeartIcon: 16 px acima do meio do boneco
  for (const id of scene.hearts ?? []) {
    const person = scene.objects.find((object) => object.id === id);
    if (person) blit(canvas, await image("assets/hoenn/contest/heart.png"), person.x * 16 - originX, person.y * 16 - 24 - originY);
  }
  await drawWeather(canvas, world, weather, originX, originY, image);
  if (scene.dark || scene.light !== undefined) darken(canvas, scene.player.x * 16 + 8 - originX, scene.player.y * 16 + 8 - originY, scene.light ?? DARK_RADIUS);
  return canvas;
}

const shadeCache = new WeakMap<RgbaImage, RgbaImage>();

/** Shade_InitVars (gammaTargetIndex 3): cada canal de 5 bits vira gammaShifts[2], ou seja, 13/16 do original. */
export function shaded(source: RgbaImage): RgbaImage {
  const cached = shadeCache.get(source);
  if (cached) return cached;
  const out: RgbaImage = { width: source.width, height: source.height, data: new Uint8Array(source.data) };
  for (let i = 0; i < out.data.length; i += 4) {
    for (let c = 0; c < 3; c++) out.data[i + c] = (((out.data[i + c]! >> 3) * 13) >> 4) << 3;
  }
  shadeCache.set(source, out);
  return out;
}

/** Caverna sem Flash (sFlashLevelToRadius): tudo preto menos um círculo pequeno em volta do jogador. */
export const DARK_RADIUS = 28;

function darken(canvas: RgbaImage, cx: number, cy: number, radius: number): void {
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) continue;
      const i = (y * canvas.width + x) * 4;
      canvas.data[i] = canvas.data[i + 1] = canvas.data[i + 2] = 0;
    }
  }
}

async function surfBlob(world: World, who: string, facing: Facing): Promise<RgbaImage | undefined> {
  const info = world.graphics["SURF_BLOB_" + who];
  if (!info) return undefined;
  const sheet = await image(info.file);
  // em Kanto cada lado tem dois quadros; em Hoenn, um
  const index = (facing === "up" ? 1 : facing === "left" || facing === "right" ? 2 : 0) * (info.frames / 3);
  const frame = createImage(info.width, info.height);
  blit(frame, sheet, 0, 0, { sx: index * info.width, sy: 0, width: info.width, height: info.height });
  return facing === "right" ? flipHorizontal(frame) : frame;
}
