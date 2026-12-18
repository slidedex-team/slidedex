import { readFileSync } from "node:fs";
import { encodeGif } from "../battle-anim/gif.js";
import { drawText, encodeText } from "../battle-render/font.js";
import { blit, createImage, encodePng, fillRect, flipHorizontal, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { composeOverworld, image } from "../campaign/render.js";
import type { World } from "../campaign/world.js";
import { paths } from "../../shared/paths.js";

/**
 * A tela da Teachy TV (teachy_tv.c): o aparelho no BG1 com a janela de texto embaixo (26x4 tiles em 2,15), o chiado
 * ou o logo no BG2, a Route 1 no BG3 (TeachyTvLoadBg3Map: 16x9 blocos a partir do bloco 8,6, rolada -16,+40) e o
 * Poké Dude (OBJ_EVENT_GFX_TEACHY_TV_HOST). No menu, a lista de programas (janela 1 no BG0) e a área dela escurecida
 * (WIN0 28..212 x 12..100, BLDY 5).
 */

const DIR = "assets/teachy-tv/";
const HOST = "OBJ_EVENT_GFX_TEACHY_TV_HOST";
/** Área da TV (TeachyTvBg2AnimController: linhas 1..12, colunas 2..27). */
export const TV = { x: 16, y: 8, width: 208, height: 96 };
/** sWindowTemplates[0]: a janela de texto do Poké Dude. */
export const TV_TEXT = { x: 16, y: 120, width: 208, height: 32 };
const LIST = { x: 32, y: 8, width: 176, height: 96 };
const DARK_WINDOW = { x: 28, y: 12, width: 184, height: 88 };
/** BG3 no começo: ChangeBgX(3, 16, subtrai) e ChangeBgY(3, 40, soma) sobre o pedaço que começa no bloco (8, 6). */
const ROUTE_ORIGIN = { x: 8 * 16 - 16, y: 6 * 16 + 40 };

export type DudeFacing = "down" | "up" | "left" | "right";

export interface TvDude {
  /** Centro do sprite (x2, y2 de TeachyTvSetSpriteCoordsAndSwitchFrame). */
  x: number;
  y: number;
  facing: DudeFacing;
  /** Andando: quadro da animação GO_* (sAnimTable_Standard, 8 quadros cada). */
  walkFrame?: number;
}

export type TvScreen =
  | { mode: "menu"; items: string[]; cursor: number; scroll?: number; noiseSeed?: number }
  | { mode: "noise"; noiseSeed?: number }
  | { mode: "title"; noiseSeed?: number }
  | {
      mode: "show";
      /** Quanto o BG3 andou desde o começo (o Poké Dude entrou na grama: x +48, y -48). */
      scroll?: { x: number; y: number };
      dude?: TvDude;
      text?: string;
      /** sBg1EndGraphic em 20,10. */
      end?: boolean;
    };

interface Colors {
  window: Rgb[];
}

let colors: Colors | undefined;
function palette(): Colors {
  colors ??= JSON.parse(readFileSync(paths.resolve(DIR + "colors.json"), "utf8")) as Colors;
  return colors;
}

function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => (s = (Math.imul(s, 1103515245) + 24691) >>> 0) >>> 16;
}

/** TeachyTvBg2AnimController: o tile 0x1F com espelhamento sorteado em cada célula da TV. */
async function drawNoise(target: RgbaImage, seed: number): Promise<void> {
  const tile = await image(DIR + "noise.png");
  const flips = [tile, flipHorizontal(tile), flipVertical(tile), flipVertical(flipHorizontal(tile))];
  const random = seeded(seed);
  for (let row = 1; row < 13; row++) for (let col = 2; col < 28; col++) blit(target, flips[random() & 3]!, col * 8, row * 8);
}

function flipVertical(source: RgbaImage): RgbaImage {
  const out = createImage(source.width, source.height);
  const stride = source.width * 4;
  for (let y = 0; y < source.height; y++) out.data.set(source.data.subarray(y * stride, (y + 1) * stride), (source.height - 1 - y) * stride);
  return out;
}

/** sAnimTable_Standard: parado (FACE_*) ou andando (GO_*: passo, parado, outro passo, parado). */
function dudeFrame(dude: TvDude): { index: number; flip: boolean } {
  const walking = dude.walkFrame !== undefined;
  const step = walking ? Math.floor(dude.walkFrame! / 8) % 4 : 1;
  const pick = (still: number, a: number, b: number) => (step === 0 ? a : step === 2 ? b : still);
  switch (dude.facing) {
    case "up":
      return { index: pick(1, 5, 6), flip: false };
    case "left":
      return { index: pick(2, 7, 8), flip: false };
    case "right":
      return { index: pick(2, 7, 8), flip: true };
    default:
      return { index: pick(0, 3, 4), flip: false };
  }
}

async function drawDude(target: RgbaImage, world: World, dude: TvDude): Promise<void> {
  const info = world.graphics[HOST];
  if (!info) return;
  const sheet = await image(info.file);
  const { index, flip } = dudeFrame(dude);
  const frame = createImage(info.width, info.height);
  blit(frame, sheet, 0, 0, { sx: index * info.width, sy: 0, width: info.width, height: info.height });
  blit(target, flip ? flipHorizontal(frame) : frame, dude.x - info.width / 2, dude.y - info.height / 2, { clip: TV });
}

function tvFonts() {
  return loadDefaultBattleAssets().then((assets) => assets.fontSet("firered-leafgreen"));
}

function darken(target: RgbaImage, area: { x: number; y: number; width: number; height: number }, evy: number): void {
  for (let y = area.y; y < area.y + area.height; y++) {
    for (let x = area.x; x < area.x + area.width; x++) {
      const i = (y * target.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const five = target.data[i + c]! >> 3;
        target.data[i + c] = (five - ((five * evy) >> 4)) << 3;
      }
    }
  }
}

export async function composeTvScreen(world: World, screen: TvScreen): Promise<RgbaImage> {
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, [0, 0, 0]);
  const scroll = screen.mode === "show" ? (screen.scroll ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
  // BG3: o pedaço da Route 1 (só a TV deixa ver)
  const route = await composeOverworld(world, { map: "MAP_ROUTE1", player: { x: -20, y: -20, facing: "down" }, objects: [] }, { originX: ROUTE_ORIGIN.x + scroll.x, originY: ROUTE_ORIGIN.y + scroll.y, viewW: 240, viewH: 160 }, { female: false });
  blit(target, route, TV.x, TV.y, { sx: TV.x, sy: TV.y, width: TV.width, height: TV.height });
  // BG2: chiado ou o logo por cima do chiado apagado
  if (screen.mode === "menu" || screen.mode === "noise") await drawNoise(target, screen.noiseSeed ?? 1);
  if (screen.mode === "title") blit(target, await image(DIR + "title.png"), 0, 0, { clip: TV });
  if (screen.mode === "show" && screen.dude) await drawDude(target, world, screen.dude);
  if (screen.mode === "menu") darken(target, DARK_WINDOW, 5);
  // BG1: o aparelho e a janela de texto
  blit(target, await image(DIR + "screen.png"), 0, 0);
  const { window } = palette();
  fillRect(target, TV_TEXT.x, TV_TEXT.y, TV_TEXT.width, TV_TEXT.height, window[12]!);
  const fonts = await tvFonts();
  const lineSpacing = 16 - fonts.faces.normal!.maxLetterHeight;
  if (screen.mode === "show" && screen.text) {
    drawText(target, encodeText(screen.text, fonts.charmap), { fonts: fonts.faces, font: "normal", x: TV_TEXT.x, y: TV_TEXT.y + 1, colors: { fg: window[1]!, shadow: window[3]!, bg: null }, clip: TV_TEXT, lineSpacing });
  }
  if (screen.mode === "show" && screen.end) blit(target, await image(DIR + "end.png"), 160, 80);
  // BG0: a lista de programas (ListMenu: item_X 8, cursor_X 0, upText_Y 6 com 6 ou mais linhas e +8 a cada linha a
  // menos, como os 14 do jogo com 5 itens; 6 linhas à mostra)
  if (screen.mode === "menu") {
    const shown = Math.min(6, screen.items.length);
    const top = 6 + (6 - shown) * 8;
    const row = fonts.faces.normal!.maxLetterHeight;
    const first = Math.max(0, Math.min(screen.scroll ?? Math.max(0, screen.cursor - shown + 1), screen.items.length - shown));
    const colorsList = { fg: window[1]!, shadow: window[2]!, bg: null };
    for (let i = 0; i < shown; i++) {
      const index = first + i;
      const y = LIST.y + top + i * row;
      drawText(target, encodeText(screen.items[index]!, fonts.charmap), { fonts: fonts.faces, font: "normal", x: LIST.x + 8, y, colors: colorsList, clip: LIST });
      if (index === screen.cursor) drawText(target, encodeText("▶", fonts.charmap), { fonts: fonts.faces, font: "normal", x: LIST.x, y, colors: colorsList, clip: LIST });
    }
  }
  return target;
}

export async function renderTvScreen(world: World, screen: TvScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeTvScreen(world, screen), scale);
}

/** Um trecho animado (GIF que toca uma vez): cada quadro com quantos quadros do jogo ele dura. */
export async function renderTvAnimation(world: World, frames: { screen: TvScreen; duration: number }[], scale = 3, loop = 1): Promise<Buffer> {
  const images: RgbaImage[] = [];
  for (const frame of frames) images.push(await composeTvScreen(world, frame.screen));
  return encodeGif(images, frames.map((frame) => frame.duration), scale, loop);
}

/** TTVcmd_TransitionRenderBg2TeachyTvGraphicInitNpcPos .. TTVcmd_NpcMoveAndSetupTextPrinter: chiado, logo e o Poké Dude entrando. */
export function openingFrames(): { screen: TvScreen; duration: number }[] {
  const frames: { screen: TvScreen; duration: number }[] = [];
  for (let i = 0; i < 16; i++) frames.push({ screen: { mode: "noise", noiseSeed: i + 1 }, duration: 4 });
  frames.push({ screen: { mode: "title" }, duration: 134 });
  frames.push({ screen: { mode: "show" }, duration: 35 });
  for (let x = 8; x < 120; x += 2) frames.push({ screen: { mode: "show", dude: { x, y: 56, facing: "right", walkFrame: x - 8 } }, duration: 2 });
  frames.push({ screen: { mode: "show", dude: { x: 120, y: 56, facing: "down" } }, duration: 30 });
  return frames;
}

/** TTVcmd_StartAnimNpcWalkIntoGrass, DudeMoveUp e DudeMoveRight: o Poké Dude anda na grama até achar um Pokémon. */
export function intoGrassFrames(text?: string): { screen: TvScreen; duration: number }[] {
  const frames: { screen: TvScreen; duration: number }[] = [];
  for (let t = 0; t <= 48; t += 2) frames.push({ screen: { mode: "show", scroll: { x: 0, y: -t }, dude: { x: 120, y: 56, facing: "up", walkFrame: t } }, duration: 2 });
  for (let t = 2; t <= 48; t += 2) frames.push({ screen: { mode: "show", scroll: { x: t, y: -48 }, dude: { x: 120, y: 56, facing: "right", walkFrame: t } }, duration: 2 });
  frames.push({ screen: { mode: "show", scroll: { x: 48, y: -48 }, dude: { x: 120, y: 56, facing: "right" }, ...(text ? { text } : {}) }, duration: 40 });
  return frames;
}

/** Depois do programa: TTVcmd_DudeTurnLeft, DudeMoveLeft e o "THE END" (127 quadros). */
export function closingFrames(scroll: { x: number; y: number }): { screen: TvScreen; duration: number }[] {
  const frames: { screen: TvScreen; duration: number }[] = [];
  for (let x = 120; x >= 8; x -= 2) frames.push({ screen: { mode: "show", scroll, dude: { x, y: 56, facing: "left", walkFrame: 120 - x } }, duration: 2 });
  frames.push({ screen: { mode: "show", scroll, end: true }, duration: 127 });
  for (let i = 0; i < 16; i++) frames.push({ screen: { mode: "noise", noiseSeed: 100 + i }, duration: 4 });
  return frames;
}
