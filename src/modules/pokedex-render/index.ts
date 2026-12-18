import { readFileSync } from "node:fs";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, fillRect, flipHorizontal, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { paths } from "../../shared/paths.js";
import { translateTypeIcon } from "../summary-render/ptLabels.js";

/**
 * A Pokédex do FireRed (pokedex_screen.c): barra de título e barra de controles (janelas 0 e 1, 30x2, paleta 15),
 * o índice (sWindowTemplate_ModeSelect 20x16 em 1,2 com o contador em 21,2 e o ícone em 21,11), as listas
 * (sWindowTemplate_OrderedListMenu 23x16 em 2,2, 9 linhas), as páginas de habitat (até 4 Pokémon na janela redonda com
 * a plaquinha) e a página da espécie (foto 8x8 em 19,3, dados 13x8 em 2,3 e o texto 30x7 em 0,11).
 */

const DIR = "assets/pokedex/";
const SUMMARY = "assets/summary/firered-leafgreen/";
/** Linhas de cada lista (maxShowed). */
export const DEX_ROWS = 9;
const ROW = 14;

export type DexKey = "a" | "b" | "start" | "updown" | "leftright";

export interface DexMenuItem {
  label: string;
  header?: boolean;
  /** Habitat sem nenhum Pokémon visto: aparece apagado (ItemPrintFunc_DexModeSelect). */
  locked?: boolean;
  /** Ícone do quadro da direita (cat-*.png). */
  icon?: string;
}

export interface DexListRow {
  dex: number;
  /** Nome em maiúsculas ou "-----" se nunca foi visto. */
  name: string;
  caught: boolean;
  types: string[];
}

export interface DexHabitatMon {
  dex: number;
  name: string;
  caught: boolean;
  pic?: string;
}

export interface DexEntryMon {
  dex: number;
  name: string;
  caught: boolean;
  /** "POKéMON SEMENTE" ou "POKéMON ?????". */
  category: string;
  height: string;
  weight: string;
  flavor?: string;
  pic?: string;
}

export type DexScreen =
  | {
      mode: "menu";
      title: string;
      controls: string;
      items: DexMenuItem[];
      cursor: number;
      seen: number;
      owned: number;
      /** Com a National Dex o contador mostra Kanto e Nacional (DexScreen_InitGfxForTopMenu). */
      national?: { seen: number; owned: number };
      labels: { seen: string; owned: string; kanto?: string; national?: string };
    }
  | { mode: "list"; title: string; controls: string; rows: DexListRow[]; cursor: number }
  | { mode: "habitat"; title: string; pageLabel: string; controls: string; mons: DexHabitatMon[]; cursor: number; previous: boolean; next: boolean }
  | { mode: "entry"; controls: string; mon: DexEntryMon; labels: { height: string; weight: string }; /** gText_Cry ({START}CRY) no canto esquerdo da barra. */ cry?: string };

interface Colors {
  window: Rgb[];
  bar: Rgb[];
}
let colors: Colors | undefined;
const palette = () => (colors ??= JSON.parse(readFileSync(paths.resolve(DIR + "colors.json"), "utf8")) as Colors);

/** sPageIconCoords_*: janela redonda (x, y) e plaquinha (x, y) em tiles para 1 a 4 Pokémon na página. */
export const HABITAT_SLOTS: [number, number, number, number][][] = [
  [[11, 3, 11, 11]],
  [
    [3, 3, 11, 3],
    [18, 9, 10, 11],
  ],
  [
    [1, 2, 9, 2],
    [11, 9, 3, 11],
    [21, 3, 21, 11],
  ],
  [
    [0, 2, 6, 3],
    [7, 10, 0, 12],
    [15, 10, 22, 11],
    [22, 2, 15, 4],
  ],
];

/** O primeiro item visível para o cursor ficar na tela (ListMenu sem scrollMultiple). */
export function dexListTop(cursor: number, total: number, rows = DEX_ROWS): number {
  return Math.max(0, Math.min(cursor - Math.floor(rows / 2), total - rows));
}

/** Quebra o texto da Pokédex em linhas de até 232 px na fonte normal. */
export function wrapFlavor(text: string, fits: (line: string) => boolean): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? line + " " + word : word;
    if (line && !fits(next)) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export async function composeDexScreen(screen: DexScreen): Promise<RgbaImage> {
  const battle = await loadDefaultBattleAssets();
  const fonts = await battle.fontSet("firered-leafgreen");
  const image = (file: string) => battle.image(file);
  const { window, bar } = palette();
  const target = createImage(240, 160);
  const ink = { fg: window[1]!, shadow: window[3]!, bg: null };
  const red = { fg: window[15]!, shadow: window[14]!, bg: null };
  const width = (text: string, font = "normal") => measureText(encodeText(text, fonts.charmap), fonts.faces, font);
  const print = (text: string, x: number, y: number, font = "normal", textColors: { fg: Rgb; shadow: Rgb; bg: null } = ink) =>
    drawText(target, encodeText(text, fonts.charmap), { fonts: fonts.faces, font, x, y, colors: textColors });
  const arrows = await image(DIR + "arrows.png");
  // ScrollArrowsTemplate: quadro 0 (esquerda, espelhado = direita) e 4 (cima, de cabeça para baixo = baixo), 16x16 centrado
  const arrow = (kind: "up" | "down" | "left" | "right", x: number, y: number) => {
    const frame = cropImage(arrows, 0, kind === "left" || kind === "right" ? 0 : 16, 16, 16);
    const flipped = kind === "right" ? flipHorizontal(frame) : kind === "down" ? flipVertical(frame) : frame;
    blit(target, flipped, x - 8, y - 8);
  };

  blit(target, await image(DIR + (screen.mode === "entry" ? "page-bg.png" : "list-bg.png")), 0, 0);
  if (screen.mode === "habitat") fillRect(target, 0, 0, 240, 160, window[3]!);

  // janelas 0 e 1 (paleta 15, cor 15): título e os controles (DexScreen_PrintControlInfo: alinhado em 236, cor 4)
  fillRect(target, 0, 0, 240, 16, bar[15]!);
  fillRect(target, 0, 144, 240, 16, bar[15]!);
  const barText = { fg: bar[1]!, shadow: bar[2]!, bg: null };
  await drawControls(target, screen.controls, fonts, barText, image);
  // DexScreen_DrawMonDexPage: {START}CRY em (8, 2) da janela de baixo
  if (screen.mode === "entry" && screen.cry) await drawControls(target, screen.cry, fonts, barText, image, { right: 8 + controlsWidth(screen.cry, fonts, (await image(DIR + "keypad-start.png")).width), y: 144 + 2 });
  if (screen.mode === "habitat") {
    print(screen.title, 8, 2, "normal", barText);
    print(screen.pageLabel, 232 - width(screen.pageLabel), 2, "normal", barText);
  } else if (screen.mode !== "entry") {
    const title = screen.title;
    print(title, Math.floor((240 - width(title)) / 2), 2, "normal", barText);
  }

  if (screen.mode === "menu") {
    const top = dexListTop(screen.cursor, screen.items.length);
    for (let i = 0; i < Math.min(DEX_ROWS, screen.items.length); i++) {
      const item = screen.items[top + i]!;
      const y = 16 + 2 + i * ROW;
      if (item.header) print(item.label, 8, y, "normal", red);
      else print(item.label, 8 + 12, y, "normal", item.locked ? { fg: window[10]!, shadow: window[11]!, bg: null } : ink);
      if (top + i === screen.cursor) print("▶", 8 + 4, y);
    }
    if (top > 0) arrow("up", 200, 19);
    if (top + DEX_ROWS < screen.items.length) arrow("down", 200, 141);
    // sWindowTemplate_DexCounts (9x9 em 21,2): "Vistos:" e "Capturados:" com os números em vermelho
    if (screen.national) {
      // a versão da National Dex: fonte pequena, "Vistos:" e "Pegos:" com uma linha de Kanto e outra Nacional
      const lines: [string, number, number][] = [
        [screen.labels.kanto ?? "KANTO", screen.seen, 13],
        [screen.labels.national ?? "NATIONAL", screen.national.seen, 24],
        [screen.labels.kanto ?? "KANTO", screen.owned, 48],
        [screen.labels.national ?? "NATIONAL", screen.national.owned, 59],
      ];
      print(screen.labels.seen, 168, 16 + 2, "small");
      print(screen.labels.owned, 168, 16 + 37, "small");
      for (const [label, count, y] of lines) {
        print(label, 168 + 8, 16 + y, "small");
        print(String(count).padStart(3, " "), 168 + 52, 16 + y, "small", red);
      }
    } else {
      print(screen.labels.seen, 168, 16 + 9, "normal-copy-1");
      print(String(screen.seen).padStart(3, " "), 168 + 32, 16 + 21, "normal-copy-1", red);
      print(screen.labels.owned, 168, 16 + 37, "normal-copy-1");
      print(String(screen.owned).padStart(3, " "), 168 + 32, 16 + 49, "normal-copy-1", red);
    }
    const icon = screen.items[screen.cursor]?.icon;
    if (icon) blit(target, await image(DIR + "cat-" + icon + ".png"), 168, 88);
  }

  if (screen.mode === "list") {
    const top = dexListTop(screen.cursor, screen.rows.length);
    const ball = await image(DIR + "caught-ball.png");
    const x0 = 16;
    for (let i = 0; i < Math.min(DEX_ROWS, screen.rows.length); i++) {
      const row = screen.rows[top + i]!;
      const y = 16 + 2 + i * ROW;
      // ItemPrintFunc_OrderedListMenu: número em 12, Poké Ball em 0x28, nome em item_X 56, tipos em 0x78 e 0x98
      print("{NO}" + String(row.dex).padStart(3, "0"), x0 + 12, y, "small");
      if (row.caught) {
        blit(target, ball, x0 + 0x28, y);
        for (const [n, type] of row.types.slice(0, 2).entries()) blit(target, translateTypeIcon({ fonts }, type, await image(SUMMARY + "type-" + type + ".png")), x0 + (n ? 0x98 : 0x78), y);
      }
      print(row.name, x0 + 56, y);
      if (top + i === screen.cursor) print("▶", x0 + 4, y);
    }
    if (top > 0) arrow("up", 200, 19);
    if (top + DEX_ROWS < screen.rows.length) arrow("down", 200, 141);
  }

  if (screen.mode === "habitat") {
    const slots = HABITAT_SLOTS[screen.mons.length - 1] ?? [];
    const circle = await image(DIR + "circle.png");
    const circleOn = await image(DIR + "circle-selected.png");
    const plate = await image(DIR + "mini-page.png");
    const marker = await image(DIR + "caught-marker.png");
    for (const [i, mon] of screen.mons.entries()) {
      const [cx, cy, px, py] = slots[i]!;
      blit(target, i === screen.cursor ? circleOn : circle, cx * 8, cy * 8);
      if (mon.pic) {
        const pic = await image(mon.pic).catch(() => undefined);
        if (pic) blit(target, cropImage(pic, 0, 0, 64, 64), cx * 8, cy * 8);
      }
      blit(target, plate, px * 8, py * 8);
      print("{NO}" + String(mon.dex).padStart(3, "0"), px * 8 + 12, py * 8, "small");
      print(mon.name, px * 8 + 2, py * 8 + 13);
      if (mon.caught) blit(target, marker, px * 8 + 2, py * 8 + 3);
    }
    const chosen = slots[screen.cursor];
    if (chosen) await drawOutline(target, await image(DIR + "outline.png"), chosen[2] * 8, chosen[3] * 8, 64, 40);
    if (screen.previous) arrow("left", 16, 80);
    if (screen.next) arrow("right", 224, 80);
  }

  if (screen.mode === "entry") {
    const { mon } = screen;
    if (mon.pic) {
      const pic = await image(mon.pic).catch(() => undefined);
      if (pic) blit(target, cropImage(pic, 0, 0, 64, 64), 19 * 8, 3 * 8);
    }
    // DexScreen_DrawMonDexPage: janela dos dados em (2, 3)
    const sx = 16;
    const sy = 24;
    print("{NO}" + String(mon.dex).padStart(3, "0"), sx, sy + 8, "small");
    print(mon.name, sx + 28, sy + 8);
    print(mon.category, sx, sy + 24, "small");
    print(screen.labels.height, sx, sy + 36, "small");
    print(mon.height, sx + 30, sy + 36, "small");
    print(screen.labels.weight, sx, sy + 48, "small");
    print(mon.weight, sx + 30, sy + 48, "small");
    if (mon.caught) blit(target, cropImage(await image(DIR + "footprints.png"), 0, (mon.dex - 1) * 16, 16, 16), sx + 88, sy + 40);
    if (mon.caught && mon.flavor) {
      const flavorInk = { fg: window[1]!, shadow: window[2]!, bg: null };
      const lines = wrapFlavor(mon.flavor, (line) => width(line) <= 232);
      const block = Math.max(...lines.map((line) => width(line)));
      const y = 88 + (lines.length > 3 ? 0 : 8);
      lines.slice(0, 4).forEach((line, i) => print(line, Math.max(0, Math.floor((240 - block) / 2)), y + i * ROW, "normal", flavorInk));
    }
  }
  return target;
}

function flipVertical(source: RgbaImage): RgbaImage {
  const out = createImage(source.width, source.height);
  const stride = source.width * 4;
  for (let y = 0; y < source.height; y++) out.data.set(source.data.subarray(y * stride, (y + 1) * stride), (source.height - 1 - y) * stride);
  return out;
}

/** ListMenuAddRedOutlineCursorObject: cantos (tiles 0, 1, 6, 7) e bordas (2, 5 em cima/baixo e 3, 4 dos lados) de 8x8. */
async function drawOutline(target: RgbaImage, tiles: RgbaImage, x: number, y: number, width: number, height: number): Promise<void> {
  const tile = (n: number) => cropImage(tiles, (n % (tiles.width / 8)) * 8, Math.floor(n / (tiles.width / 8)) * 8, 8, 8);
  for (let i = 8; i < width - 8; i += 8) {
    blit(target, tile(2), x + i, y);
    blit(target, tile(5), x + i, y + height - 8);
  }
  for (let j = 8; j < height - 8; j += 8) {
    blit(target, tile(3), x, y + j);
    blit(target, tile(4), x + width - 8, y + j);
  }
  blit(target, tile(0), x, y);
  blit(target, tile(1), x + width - 8, y);
  blit(target, tile(6), x, y + height - 8);
  blit(target, tile(7), x + width - 8, y + height - 8);
}

/** A largura de um texto de controle que só tem o {START} (24 px) de ícone. */
export function controlsWidth(controls: string, fonts: Awaited<ReturnType<Awaited<ReturnType<typeof loadDefaultBattleAssets>>["fontSet"]>>, startWidth: number): number {
  return startWidth + measureText(encodeText(controls.replace("{START}", ""), fonts.charmap), fonts.faces, "small");
}

/** Os controles com os botões do keypad_icons ({A}, {B}, {START}, {UPDOWN}, {LEFTRIGHT}), alinhados à direita (236 na Pokédex). */
export async function drawControls(target: RgbaImage, controls: string, fonts: Awaited<ReturnType<Awaited<ReturnType<typeof loadDefaultBattleAssets>>["fontSet"]>>, textColors: { fg: Rgb; shadow: Rgb; bg: null }, image: (file: string) => Promise<RgbaImage>, at = { right: 236, y: 144 + 2 }): Promise<void> {
  const parts = controls.split(/(\{(?:A|B|START|UPDOWN|LEFTRIGHT)\})/).filter(Boolean);
  const pieces: ({ text: string; width: number } | { icon: RgbaImage; width: number })[] = [];
  for (const part of parts) {
    const key = /^\{(\w+)\}$/.exec(part)?.[1];
    if (key) {
      const icon = await image(DIR + "keypad-" + key.toLowerCase() + ".png");
      pieces.push({ icon, width: icon.width });
    } else pieces.push({ text: part, width: measureText(encodeText(part, fonts.charmap), fonts.faces, "small") });
  }
  let x = at.right - pieces.reduce((sum, piece) => sum + piece.width, 0);
  for (const piece of pieces) {
    if ("icon" in piece) blit(target, piece.icon, x, at.y);
    else drawText(target, encodeText(piece.text, fonts.charmap), { fonts: fonts.faces, font: "small", x, y: at.y, colors: textColors });
    x += piece.width;
  }
}

export async function renderDexScreen(screen: DexScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeDexScreen(screen), scale);
}
