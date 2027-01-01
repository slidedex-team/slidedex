import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { fitName, loadDefaultBattleAssets, wrapBattleText } from "../battle-render/scene.js";
import { loadDefaultBagAssets } from "../bag-render/index.js";
import { flip } from "../bag-render/draw.js";
import type { GameArt } from "../hoenn-render/kit.js";
import { composeEmeraldItemPcScreen, composeEmeraldPcFieldScreen } from "../hoenn-render/pc.js";
import { drawMessageWindow, MESSAGE_WINDOW } from "../battle-render/dialogue.js";

/**
 * Telas do PC fora da caixa de Pokémon, como no FRLG:
 * - no campo (script_menu.c CreatePCMenu, player_pc.c, pokemon_storage_system_menu.c): o mapa, a janela de opções
 *   com a moldura do usuário (SetStdWindowBorderStyle) e a caixa de mensagem embaixo (DrawDialogueFrame);
 * - o PC de itens (item_pc.c): a lista dos itens guardados, a quantidade, o ícone e a descrição.
 */
const DIR = "assets/pc/";
const WHITE: Rgb = [255, 255, 255];
const DARK_GRAY: Rgb = [98, 98, 98];
const LIGHT_GRAY: Rgb = [213, 213, 205];
const MENU_COLORS = { fg: DARK_GRAY, shadow: LIGHT_GRAY };
const LIGHT_COLORS = { fg: WHITE, shadow: DARK_GRAY };
const CURSOR_SELECTED = { fg: LIGHT_GRAY, shadow: DARK_GRAY };
// GetMenuCursorDimensionByFont(FONT_NORMAL, 0) e o passo de 16 pixels de PrintTextArray/Menu_InitCursor
const CURSOR_WIDTH = 8;
const ROW = 16;

/** Uma janela de opções (em tiles, como o WindowTemplate: o miolo começa em left/top e a moldura fica em volta). */
export interface PcMenuWindow {
  left: number;
  top: number;
  /** Largura do miolo em tiles; sem isto, a do texto mais largo (no mínimo minWidth). */
  width?: number;
  minWidth?: number;
  options: string[];
  cursor: number;
}

export interface PcFieldScreen extends GameArt {
  /** O campo (240x160) atrás das janelas. */
  base: RgbaImage;
  menu?: PcMenuWindow;
  message?: string;
}

/** Um item guardado (id de data/generated/gen3/items.json, como na mochila). */
export interface PcStoredItem {
  name: string;
  displayName: string;
  quantity: number;
  description: string;
}

export interface ItemPcScreen extends GameArt {
  /** O campo (240x160) atrás das janelas: só no Emerald (o do FireRed é uma tela inteira). */
  base?: RgbaImage;
  /** Só no Emerald: a lista é a de jogar fora (TOSS ITEM). */
  toss?: boolean;
  items: PcStoredItem[];
  /** Linha do cursor; com cancel, items.length é o CANCELAR. */
  cursor: number;
  /** true = a linha CANCELAR do jogo no fim da lista ("Voltar ao PC."); padrão sem ela (no Discord não há botão de cancelar). */
  cancel?: boolean;
  /** Item escolhido: o cursor fica cinza e abre a janela de opções (RETIRAR/DAR/CANCELAR no jogo; Task_ItemPcSubmenuInit). */
  submenu?: { options: string[]; cursor: number };
  /** Mensagem na janelinha de baixo ("X selecionado.", "Retirar quantos?"). */
  message?: string;
}

export const PC_MENU_TEXT = {
  title: "RETIRAR\nITEM",
  cancel: "CANCELAR",
  returnToPc: "Voltar ao PC.",
} as const;

type Fonts = Awaited<ReturnType<Awaited<ReturnType<typeof loadDefaultBattleAssets>>["fontSet"]>>;

async function context() {
  const battle = await loadDefaultBattleAssets();
  const fonts = await battle.fontSet("firered-leafgreen");
  return { battle, fonts, image: (file: string) => battle.image(DIR + file) };
}

function printer(target: RgbaImage, fonts: Fonts) {
  return (font: string, text: string, x: number, y: number, colors: { fg: Rgb; shadow: Rgb }, lineSpacing = 0) =>
    drawText(target, encodeText(text, fonts.charmap), { fonts: fonts.faces, font, x, y, colors: { ...colors, bg: null }, lineSpacing });
}

function textWidth(fonts: Fonts, font: string, text: string): number {
  return Math.max(0, ...text.split("\n").map((line) => measureText(encodeText(line, fonts.charmap), fonts.faces, font)));
}

/** DrawStdWindowFrame: os 9 tiles da moldura (cantos, bordas) em volta do miolo branco. */
function drawFrame(target: RgbaImage, frame: RgbaImage, left: number, top: number, width: number, height: number, fill: Rgb | null = WHITE): void {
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

/** Largura (em tiles) de uma janela de opções com o cursor. */
export function pcMenuWidth(fonts: Fonts, menu: PcMenuWindow): number {
  if (menu.width) return menu.width;
  const widest = Math.max(...menu.options.map((option) => textWidth(fonts, "normal", option)));
  return Math.min(28, Math.max(menu.minWidth ?? 0, Math.ceil((CURSOR_WIDTH + widest + 6) / 8)));
}

async function drawMenu(target: RgbaImage, ctx: Awaited<ReturnType<typeof context>>, menu: PcMenuWindow, cursorColors = MENU_COLORS): Promise<void> {
  const width = pcMenuWidth(ctx.fonts, menu);
  const height = menu.options.length * 2;
  drawFrame(target, await ctx.image("window.png"), menu.left, menu.top, width, height);
  const print = printer(target, ctx.fonts);
  const x = menu.left * 8;
  const y = menu.top * 8;
  menu.options.forEach((option, index) => print("normal", fitName(option, width * 8 - CURSOR_WIDTH, (text) => textWidth(ctx.fonts, "normal", text)), x + CURSOR_WIDTH, y + 2 + index * ROW, MENU_COLORS));
  print("normal", "▶", x, y + 2 + Math.max(0, Math.min(menu.cursor, menu.options.length - 1)) * ROW, cursorColors);
}

/** WindowFunc_DrawDialogueFrame: a caixa de mensagem do campo (miolo em 2,15 com 26x4 tiles). */
async function drawDialogue(target: RgbaImage, ctx: Awaited<ReturnType<typeof context>>, message: string): Promise<void> {
  const wrapped = wrapBattleText(message.replace(/\s+/g, " ").trim(), (line) => textWidth(ctx.fonts, "normal", line) <= MESSAGE_WINDOW.width * 8, 2);
  await drawMessageWindow(target, ctx.battle, ctx.fonts, wrapped);
}

/** Janela de um multichoice dos scripts (script_menu.c): onde ela fica (x, y em tiles), as opções e o cursor. */
export interface MultichoiceWindow {
  x: number;
  y: number;
  options: string[];
  cursor: number;
  /** multichoicegrid: as opções em colunas (2 tiles por linha). */
  columns?: number;
  /** ShowScrollableMultichoice do Emerald: quantas opções aparecem por vez, com as setas para o resto. */
  rows?: number;
}

/**
 * DrawMultichoiceMenu: a largura sai do texto mais largo ((largura + 9) / 8 + 1 tiles) e encosta em 28 tiles; as linhas
 * têm 14 pixels (GetMCWindowHeight) e o cursor fica na coluna 0. No multichoicegrid (MultichoiceGrid_PrintItems) cada
 * coluna tem a largura da opção mais larga + 1 tile e as linhas têm 16 pixels.
 */
export async function drawMultichoice(target: RgbaImage, menu: MultichoiceWindow): Promise<void> {
  const ctx = await context();
  const print = printer(target, ctx.fonts);
  const widest = Math.max(0, ...menu.options.map((option) => textWidth(ctx.fonts, "normal", option)));
  const cursor = Math.max(0, Math.min(menu.cursor, menu.options.length - 1));
  const frame = await ctx.image("window.png");
  if (menu.columns && menu.columns > 1) {
    const columnWidth = Math.ceil(widest / 8) + 1;
    const rows = Math.ceil(menu.options.length / menu.columns);
    const left = Math.max(0, Math.min(menu.x, 28 - columnWidth * menu.columns)) + 1;
    const top = menu.y + 1;
    drawFrame(target, frame, left, top, columnWidth * menu.columns, rows * 2);
    menu.options.forEach((option, index) => {
      const x = left * 8 + (index % menu.columns!) * columnWidth * 8;
      const y = top * 8 + 1 + Math.floor(index / menu.columns!) * ROW;
      print("normal", option, x + CURSOR_WIDTH, y, MENU_COLORS);
      if (index === cursor) print("normal", "▶", x, y, MENU_COLORS);
    });
    return;
  }
  const width = Math.floor((widest + 9) / 8) + 1;
  const left = Math.max(0, Math.min(menu.x, 28 - width)) + 1;
  const top = menu.y + 1;
  const line = 14;
  drawFrame(target, frame, left, top, width, Math.ceil((menu.options.length * line) / 8));
  menu.options.forEach((option, index) => print("normal", option, left * 8 + CURSOR_WIDTH, top * 8 + 2 + index * line, MENU_COLORS));
  print("normal", "▶", left * 8, top * 8 + 2 + cursor * line, MENU_COLORS);
}

/** O PC no campo: o mapa, a janela de opções e a mensagem de baixo. */
export async function composePcFieldScreen(screen: PcFieldScreen): Promise<RgbaImage> {
  if (screen.versionGroup === "emerald") return composeEmeraldPcFieldScreen(screen);
  const ctx = await context();
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, [0, 0, 0]);
  blit(target, screen.base, 0, 0);
  if (screen.message) await drawDialogue(target, ctx, screen.message);
  if (screen.menu) await drawMenu(target, ctx, screen.menu);
  return target;
}

// item_pc.c sWindowTemplates: lista (7,1 19x12), descrição (5,14 25x6), título (1,1 5x4) e as janelinhas
const LIST = { x: 56, y: 8, width: 152, height: 96 };
const DESCRIPTION = { x: 40, y: 112, width: 200, height: 48 };
const TITLE = { x: 8, y: 8 };
// ItemPc_BuildListMenuTemplate: item_X 9, cursor_X 1, upText_Y 2, itemVerticalPadding 2; quantidade em FONT_SMALL no x 110
const LIST_ITEM_X = 9;
const LIST_CURSOR_X = 1;
const LIST_UP_Y = 2;
const LIST_PADDING = 2;
const LIST_ROWS = 6;
const QUANTITY_X = 110;
// ItemPc_PlaceTopMenuScrollIndicatorArrows: x 128, de 8 a 104
const ARROWS = { x: 128, top: 8, bottom: 104 };
// CreateItemMenuIcon: centro em (24, 140)
const ICON = { x: 8, y: 124 };

/** Primeira linha visível (ListMenu com até 6 linhas). */
export function itemPcListTop(cursor: number, total: number): number {
  return Math.max(0, Math.min(cursor - (LIST_ROWS - 2), total - LIST_ROWS));
}

export async function composeItemPcScreen(screen: ItemPcScreen): Promise<RgbaImage> {
  if (screen.versionGroup === "emerald") return composeEmeraldItemPcScreen(screen);
  const ctx = await context();
  const bag = (await loadDefaultBagAssets()).set("firered-leafgreen");
  const target = createImage(240, 160);
  blit(target, await ctx.image("item-pc.png"), 0, 0);
  const print = printer(target, ctx.fonts);
  print("small", PC_MENU_TEXT.title, TITLE.x, TITLE.y + 1, LIGHT_COLORS, 1);

  const rows = [...screen.items.map((item) => ({ label: item.displayName.toUpperCase(), quantity: item.quantity as number | undefined })), ...(screen.cancel ? [{ label: PC_MENU_TEXT.cancel, quantity: undefined }] : [])];
  const cursor = Math.max(0, Math.min(screen.cursor, rows.length - 1));
  const top = itemPcListTop(cursor, rows.length);
  const shown = Math.min(LIST_ROWS, rows.length);
  const rowHeight = ctx.fonts.faces.normal!.maxLetterHeight + LIST_PADDING;
  rows.slice(top, top + shown).forEach((row, index) => {
    const y = LIST.y + LIST_UP_Y + index * rowHeight;
    print("normal", row.label, LIST.x + LIST_ITEM_X, y, MENU_COLORS);
    if (row.quantity !== undefined) {
      const amount = String(Math.min(999, row.quantity));
      print("small", "×" + " ".repeat(3 - amount.length) + amount, LIST.x + QUANTITY_X, y, MENU_COLORS);
    }
  });
  if (rows.length) print("normal", "▶", LIST.x + LIST_CURSOR_X, LIST.y + LIST_UP_Y + (cursor - top) * rowHeight, screen.submenu || screen.message ? CURSOR_SELECTED : MENU_COLORS);

  if (!screen.submenu && !screen.message) {
    const arrow = cropImage(await ctx.battle.image(bag.scrollArrow.file), 0, bag.scrollArrow.frameHeight, bag.scrollArrow.frameHeight, bag.scrollArrow.frameHeight);
    const half = arrow.width / 2;
    if (top > 0) blit(target, arrow, ARROWS.x - half, ARROWS.top - half);
    if (top + shown < rows.length) blit(target, flip(arrow, false, true), ARROWS.x - half, ARROWS.bottom - half);
  }

  const selected = screen.items[cursor];
  const icon = selected ? (bag.icons[selected.name] ?? bag.icons.none) : screen.cancel ? bag.returnIcon : undefined;
  if (icon) blit(target, await ctx.battle.image(icon), ICON.x, ICON.y);
  if (screen.message) {
    // ItemPc_GetOrCreateSubwindow: moldura padrão em 6,15 (até 23x4) por cima da descrição
    // sSubwindowTemplates: 14 de largura com a janela RETIRAR/DAR/CANCELAR do lado, até 23 sem ela
    const width = screen.submenu ? 14 : Math.min(23, Math.max(16, Math.ceil((textWidth(ctx.fonts, "normal", screen.message) + 4) / 8)));
    drawFrame(target, await ctx.image("std.png"), 6, 15, width, 4);
    const wrapped = wrapBattleText(screen.message.replace(/[ \t]+/g, " ").trim(), (line) => textWidth(ctx.fonts, "normal", line) <= width * 8, 2);
    print("normal", wrapped, 48, 120 + 2, MENU_COLORS, ROW - ctx.fonts.faces.normal!.maxLetterHeight);
  } else {
    const description = selected ? selected.description : screen.cancel ? PC_MENU_TEXT.returnToPc : "";
    const wrapped = wrapBattleText(description.replace(/\s+/g, " ").trim(), (line) => textWidth(ctx.fonts, "normal", line) <= DESCRIPTION.width, 3);
    print("normal", wrapped, DESCRIPTION.x, DESCRIPTION.y + 3, LIGHT_COLORS);
  }
  // sWindowTemplates[4]: RETIRAR/DAR/CANCELAR em 22,13 (7x6) com a moldura do usuário; com menos opções (sem o CANCELAR)
  // a janela continua encostada embaixo, alinhada com a moldura da mensagem
  if (screen.submenu) {
    const menu = { left: 22, top: 19 - screen.submenu.options.length * 2, minWidth: 7, options: screen.submenu.options, cursor: screen.submenu.cursor };
    await drawMenu(target, ctx, { ...menu, left: Math.min(menu.left, 29 - pcMenuWidth(ctx.fonts, menu)) });
  }
  return target;
}

export async function renderPcFieldScreen(screen: PcFieldScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composePcFieldScreen(screen), scale);
}

export async function renderItemPcScreen(screen: ItemPcScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeItemPcScreen(screen), scale);
}
