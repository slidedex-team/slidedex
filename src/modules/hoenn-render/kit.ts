import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { paths } from "../../shared/paths.js";
import { loadDefaultBagAssets } from "../bag-render/index.js";
import type { BattleAssets, BattleRenderVersionGroup, LoadedFonts } from "../battle-render/assets.js";
import { drawText, encodeText, measureText, type FontFace } from "../battle-render/font.js";
import { blit, createImage, cropImage, decodeIndexed, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { localizeFontFace } from "../battle-render/localize.js";
import { loadDefaultBattleAssets, wrapBattleText } from "../battle-render/scene.js";
import { describe } from "./describe.js";

export const HOENN = "assets/hoenn/";
/** WINDOW_FRAMES_COUNT: as molduras de janela do OPTION, de 1 a 20. */
export const WINDOW_FRAMES = 20;

export type EmeraldFont = "small" | "normal" | "narrow" | "short";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Ink {
  fg: Rgb;
  shadow: Rgb;
  bg?: Rgb | null;
}

interface UiManifest {
  message: Rgb[];
  menu: Rgb[];
  text: Rgb[][];
  option: { background: Rgb; text: Rgb[] };
  short: Omit<FontFace, "image">;
}

export interface EmeraldKit {
  battle: BattleAssets;
  fonts: LoadedFonts;
  ui: UiManifest;
}

const manifests = new Map<string, unknown>();

/** data/generated/hoenn/screens/<área>.json (tools/scraper/hoenn). */
export function hoennManifest<T>(area: string): T {
  let manifest = manifests.get(area);
  if (!manifest) manifests.set(area, (manifest = JSON.parse(readFileSync(paths.resolve("data/generated/hoenn/screens/" + area + ".json"), "utf8"))));
  return manifest as T;
}

let kit: Promise<EmeraldKit> | undefined;

export function emeraldKit(): Promise<EmeraldKit> {
  kit ??= (async () => {
    const battle = await loadDefaultBattleAssets();
    const ui = hoennManifest<UiManifest>("ui");
    const fonts = await battle.fontSet("emerald");
    const short: FontFace = { ...ui.short, widths: [...ui.short.widths], image: decodeIndexed(new Uint8Array(await readFile(paths.resolve(HOENN + "ui/short.png")))) };
    localizeFontFace(short);
    return { battle, ui, fonts: { charmap: fonts.charmap, faces: { ...fonts.faces, short } } };
  })();
  kit.catch(() => (kit = undefined));
  return kit;
}

export const hoennImage = async (file: string): Promise<RgbaImage> => (await loadDefaultBattleAssets()).image(HOENN + file);

export function textWidth(kit: EmeraldKit, font: EmeraldFont, text: string): number {
  return Math.max(0, ...text.split("\n").map((line) => measureText(encodeText(line, kit.fonts.charmap), kit.fonts.faces, font)));
}

/** gSineTable: 256 passos por volta, em 8.8, cortando o resto. */
export const sine = (angle: number): number => Math.trunc(Number((Math.sin((angle * Math.PI) / 128) * 256).toFixed(6)));

/** Um quadro de uma folha com os quadros um embaixo do outro. */
export function frameOf(sheet: RgbaImage, index: number, width: number, height = width): RgbaImage {
  return cropImage(sheet, 0, index * height, width, height);
}

export interface PrintOptions {
  clip?: Box;
  lineSpacing?: number;
  /** As cores de {COLOR nome}. */
  named?: Record<string, Rgb>;
}

/** AddTextPrinterParameterized4: o texto em (x, y) da tela. */
export function print(target: RgbaImage, kit: EmeraldKit, font: EmeraldFont, text: string, x: number, y: number, ink: Ink, options: PrintOptions = {}): number {
  return drawText(target, encodeText(text, kit.fonts.charmap), {
    fonts: kit.fonts.faces,
    font,
    x,
    y,
    colors: { bg: null, ...ink },
    ...(options.clip ? { clip: options.clip } : {}),
    ...(options.lineSpacing !== undefined ? { lineSpacing: options.lineSpacing } : {}),
    ...(options.named ? { namedColors: options.named } : {}),
  }).width;
}

/** GetStringCenterAlignXOffset e GetStringRightAlignXOffset. */
export const centerX = (kit: EmeraldKit, font: EmeraldFont, text: string, width: number): number => Math.max(0, Math.floor((width - textWidth(kit, font, text)) / 2));
export const rightX = (kit: EmeraldKit, font: EmeraldFont, text: string, width: number): number => Math.max(0, width - textWidth(kit, font, text));

/** A primeira fonte em que o texto cabe na largura (a última, se em nenhuma couber). */
export function fitFont(kit: EmeraldKit, text: string, width: number, fonts: EmeraldFont[] = ["normal", "narrow", "small"]): EmeraldFont {
  return fonts.find((font) => textWidth(kit, font, text) <= width) ?? fonts.at(-1)!;
}

export function wrap(kit: EmeraldKit, font: EmeraldFont, text: string, width: number, lines: number): string {
  return wrapBattleText(text.replace(/[ \t]+/g, " ").trim(), (line) => textWidth(kit, font, line) <= width, lines);
}

/** A descrição de um item, escrita com a fonte e o corte de describe(). */
export function printDescription(target: RgbaImage, kit: EmeraldKit, text: string, box: Box, colors: Ink, options: PrintOptions = {}): void {
  const shown = describe<EmeraldFont>(text, ["normal", "narrow"], (font, line) => textWidth(kit, font, line) <= box.width, Math.floor(box.height / 16));
  print(target, kit, shown.font, shown.text, box.x, box.y + 1, colors, options);
}

/** Cores {fg, sombra} pelos índices de uma paleta. */
export const ink = (palette: Rgb[], fg: number, shadow: number, bg?: number): Ink => ({ fg: palette[fg]!, shadow: palette[shadow]!, ...(bg === undefined ? {} : { bg: palette[bg]! }) });

/** Uma janela em tiles, como o WindowTemplate (o miolo; a moldura fica em volta). */
export interface TileWindow {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const windowBox = (window: TileWindow): Box => ({ x: window.left * 8, y: window.top * 8, width: window.width * 8, height: window.height * 8 });

/** Os 9 tiles de uma moldura em volta da janela (DrawStdFrameWithCustomTileAndPalette). */
export function drawTiledFrame(target: RgbaImage, frame: RgbaImage, window: TileWindow, fill: Rgb | null): void {
  const { left, top, width, height } = window;
  const tile = (index: number, x: number, y: number) => blit(target, frame, x * 8, y * 8, { sx: (index % 3) * 8, sy: Math.floor(index / 3) * 8, width: 8, height: 8 });
  tile(0, left - 1, top - 1);
  tile(2, left + width, top - 1);
  tile(6, left - 1, top + height);
  tile(8, left + width, top + height);
  for (let x = left; x < left + width; x++) {
    tile(1, x, top - 1);
    tile(7, x, top + height);
  }
  for (let y = top; y < top + height; y++) {
    tile(3, left - 1, y);
    tile(5, left + width, y);
  }
  if (fill) fillRect(target, left * 8, top * 8, width * 8, height * 8, fill);
}

/** GetWindowFrameTilesPal: um número fora de 1 a 20 vira a moldura 1. */
export const frameFile = (frame = 1): string => "ui/frame-" + (Number.isInteger(frame) && frame >= 1 && frame <= WINDOW_FRAMES ? frame : 1) + ".png";

/** DrawStdWindowFrame / LoadUserWindowBorderGfx: a janela com a moldura do OPTION e o miolo na cor 1 (branco). */
export async function drawWindow(target: RgbaImage, kit: EmeraldKit, window: TileWindow, frame?: number, fill: Rgb | null = kit.ui.message[1]!): Promise<void> {
  drawTiledFrame(target, await hoennImage(frameFile(frame)), window, fill);
}

/** A cor das janelas do campo: letra cinza-escura (2) com sombra cinza-clara (3) sobre branco (1). */
export const windowInk = (kit: EmeraldKit): Ink => ink(kit.ui.message, 2, 3);

function flipV(source: RgbaImage): RgbaImage {
  const out = createImage(source.width, source.height);
  const stride = source.width * 4;
  for (let y = 0; y < source.height; y++) out.data.set(source.data.subarray(y * stride, (y + 1) * stride), (source.height - 1 - y) * stride);
  return out;
}

/** sStandardTextBox_WindowTemplates: a fala do campo em 2,15 (27x4 tiles). */
export const DIALOGUE: TileWindow = { left: 2, top: 15, width: 27, height: 4 };

/** WindowFunc_DrawDialogueFrame: a moldura da caixa de fala, que não muda com o OPTION. */
export async function drawDialogueFrame(target: RgbaImage, kit: EmeraldKit, window: TileWindow = DIALOGUE): Promise<void> {
  const tiles = await hoennImage("ui/message.png");
  const upside = flipV(tiles);
  const { left, top, width, height } = window;
  const put = (index: number, x: number, y: number, flipped = false) => blit(target, flipped ? upside : tiles, x * 8, y * 8, { sx: index * 8, sy: 0, width: 8, height: 8 });
  for (const [row, flipped] of [[top - 1, false], [top + height, true]] as const) {
    put(1, left - 2, row, flipped);
    put(3, left - 1, row, flipped);
    for (let x = left; x < left + width - 1; x++) put(4, x, row, flipped);
    put(5, left + width - 1, row, flipped);
    put(6, left + width, row, flipped);
  }
  for (let y = top; y < top + height; y++) {
    put(7, left - 2, y);
    for (let x = left - 1; x < left + width; x++) put(9, x, y);
    put(10, left + width, y);
  }
  fillRect(target, left * 8, top * 8, width * 8, height * 8, kit.ui.message[1]!);
}

/** A fala com até 2 linhas (AddTextPrinterForMessage: x 0, y 1, 16 pixels por linha). */
export async function drawDialogue(target: RgbaImage, kit: EmeraldKit, text: string, window: TileWindow = DIALOGUE): Promise<void> {
  await drawDialogueFrame(target, kit, window);
  print(target, kit, "normal", wrap(kit, "normal", text, window.width * 8, window.height / 2), window.left * 8, window.top * 8 + 1, windowInk(kit));
}

/** Uma janela de opções: o cursor ▶ em x 0 e os textos em x 8, com 16 pixels por linha (PrintMenuTable). */
export interface EmeraldMenu {
  left: number;
  top: number;
  /** Largura do miolo em tiles; sem isto, a do texto mais largo (no mínimo minWidth). */
  width?: number;
  minWidth?: number;
  /** Linhas de tiles do miolo; sem isto, 2 por opção. */
  height?: number;
  /** y da primeira linha dentro da janela (1). */
  textY?: number;
  options: string[];
  cursor: number;
}

export const menuWidth = (kit: EmeraldKit, menu: EmeraldMenu): number => menu.width ?? Math.max(menu.minWidth ?? 0, Math.ceil((8 + Math.max(0, ...menu.options.map((option) => textWidth(kit, "normal", option)))) / 8));

export async function drawMenu(target: RgbaImage, kit: EmeraldKit, menu: EmeraldMenu, frame?: number): Promise<TileWindow> {
  const window = { left: menu.left, top: menu.top, width: menuWidth(kit, menu), height: menu.height ?? menu.options.length * 2 };
  await drawWindow(target, kit, window, frame);
  const box = windowBox(window);
  const y = box.y + (menu.textY ?? 1);
  menu.options.forEach((option, index) => print(target, kit, fitFont(kit, option, box.width - 8, ["normal", "narrow"]), option, box.x + 8, y + index * 16, windowInk(kit), { clip: box }));
  if (menu.options.length) print(target, kit, "normal", "▶", box.x, y + Math.max(0, Math.min(menu.cursor, menu.options.length - 1)) * 16, windowInk(kit), { clip: box });
  return window;
}

/** A tela, a versão do jogo e a moldura das janelas (OPTION, de 1 a 20) que as telas de Kanto também recebem. */
export interface GameArt {
  /** O jogo do save (padrão: o FireRed, como em Kanto). */
  versionGroup?: BattleRenderVersionGroup;
  /** Moldura das janelas do Emerald (OPTION, de 1 a 20). */
  frame?: number;
}

/** ListMenuUpdateSelectedRowIndexAndScrollOffset: descendo, o cursor vai até a linha do meio e só então a lista rola. */
export const listTop = (cursor: number, total: number, shown: number): number => Math.max(0, Math.min(cursor - (Math.floor(shown / 2) + (shown % 2)), total - shown));

/** AddScrollIndicatorArrowPair na vertical: as setas vermelhas de cima e de baixo (centro x, y), só para onde há mais linhas. */
export async function drawArrows(target: RgbaImage, up: boolean, down: boolean, at: { x: number; top: number; bottom: number }): Promise<void> {
  const set = (await loadDefaultBagAssets()).set("emerald").scrollArrow;
  const arrow = cropImage(await (await loadDefaultBattleAssets()).image(set.file), 0, set.frameHeight, set.frameHeight, set.frameHeight);
  const half = set.frameHeight / 2;
  if (up) blit(target, arrow, at.x - half, at.top - half);
  if (down) blit(target, flipV(arrow), at.x - half, at.bottom - half);
}

/** O ícone 24x24 de um item (gItemIconTable), com o canto em (x, y). */
export async function drawItemIcon(target: RgbaImage, item: string | undefined, x: number, y: number): Promise<void> {
  const set = (await loadDefaultBagAssets()).set("emerald");
  const icon = item === undefined ? undefined : (set.icons[item] ?? set.icons.none);
  if (icon) blit(target, await (await loadDefaultBattleAssets()).image(icon), x, y);
}
