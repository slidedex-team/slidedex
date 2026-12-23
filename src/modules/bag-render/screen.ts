import type { BattleRenderVersionGroup, LoadedFonts } from "../battle-render/assets.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { rightAlign } from "../battle-render/healthbox.js";
import { blit, cloneImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets, wrapBattleText } from "../battle-render/scene.js";
import { describe } from "../hoenn-render/describe.js";
import { BagAssets, type BagAssetSetRef, type BagGender, type BagPocket } from "./assets.js";
import { composeCaseScreen } from "./cases.js";
import { drawScrollArrows, flip, sheetFrame } from "./draw.js";
import { BAG_POCKET_NAMES, BAG_TEXT } from "./labels.js";
import { BAG_LAYOUT, bagListView, type BagLayout, type BagTextColors, type BagWindow } from "./layout.js";

export interface BagScreenItem {
  // id do item em data/generated/gen3/items.json (ex.: "potion", "tm01")
  name: string;
  displayName: string;
  quantity: number;
  // Emerald, bolso TMs & HMs: a lista mostra o golpe ("No01 FOCUS PUNCH"); sem isto usa displayName
  moveName?: string;
  // TM Case do FRLG: tipo (cor do disco e ícone) e PODER/PRECISÃO/PP do golpe
  move?: BagMoveInfo;
}

export interface BagMoveInfo {
  type: string;
  power: number;
  accuracy: number;
  pp: number;
}

export interface BagScreen {
  versionGroup: BattleRenderVersionGroup;
  gender: BagGender;
  pocket: BagPocket;
  items: BagScreenItem[];
  // índice na lista; com cancel, items.length = linha CANCEL (FRLG) / CLOSE BAG (Emerald)
  cursor: number;
  // primeira linha visível
  scroll: number;
  // mostra a caixa de dinheiro da venda (e, por padrão, o estado "item escolhido")
  money?: number;
  // item escolhido com A: cursor cinza e sem setas (BagDestroyPocketScrollArrowPair); padrão = money definido
  selected?: boolean;
  description?: string;
  // nomes em maiúsculas como no jogo (padrão true)
  gameCase?: boolean;
  // FRLG, mochila aberta pelo PC (ITEMMENULOCATION_ITEMPC): fundo gBagBg_ItemPC_Tilemap, a caixinha "GUARDAR ITEM"
  // no lugar do nome do bolso e sem as setas de trocar de bolso
  deposit?: { label: string; background: Record<BagGender, string> };
  // true = a linha CANCEL/CLOSE BAG do jogo no fim da lista (FECHAR no TM Case e na Berry Pouch); padrão sem ela,
  // porque no Discord não há botão de cancelar
  cancel?: boolean;
}

export interface RenderBagOptions {
  scale?: number;
  assets?: BagAssets;
}

let defaultAssets: Promise<BagAssets> | undefined;

export function loadDefaultBagAssets(): Promise<BagAssets> {
  defaultAssets ??= loadDefaultBattleAssets().then((battle) => BagAssets.load(undefined, battle));
  defaultAssets.catch(() => (defaultAssets = undefined));
  return defaultAssets;
}

interface BagContext {
  versionGroup: BattleRenderVersionGroup;
  set: BagAssetSetRef;
  layout: BagLayout;
  fonts: LoadedFonts;
  palette: Rgb[];
  assets: BagAssets;
}

function gameName(name: string, gameCase: boolean): string {
  return gameCase ? name.toUpperCase().replace(/POKÉ/g, "POKé") : name;
}

function textColors(ctx: BagContext, colors: BagTextColors) {
  return { fg: ctx.palette[colors.fg]!, shadow: ctx.palette[colors.shadow]!, bg: null };
}

function width(ctx: BagContext, font: string, text: string): number {
  return measureText(encodeText(text, ctx.fonts.charmap), ctx.fonts.faces, font);
}

function print(target: RgbaImage, ctx: BagContext, window: BagWindow, font: string, text: string, x: number, y: number, colors: BagTextColors, lineSpacing = 0): void {
  drawText(target, encodeText(text, ctx.fonts.charmap), {
    fonts: ctx.fonts.faces,
    font,
    x: window.x + x,
    y: window.y + y,
    lineSpacing,
    colors: textColors(ctx, colors),
    clip: window,
  });
}

function pad(value: number, digits: number): string {
  return String(value).padStart(digits, "0");
}

// GetItemNameFromPocket (Emerald): TMs "{NO}01{CLEAR 7}GOLPE", HMs "{CLEAR_TO 17}1{CLEAR 5}GOLPE", berries "{NO}01{CLEAR 7}NOME".
function itemLabel(ctx: BagContext, pocket: BagPocket, item: BagScreenItem, gameCase: boolean): string {
  const name = gameName(item.displayName, gameCase);
  if (ctx.versionGroup !== "emerald") return name;
  const number = ctx.set.numbers[item.name];
  if (number === undefined) return name;
  if (pocket === "berries") return `{NO}${pad(number, 2)}{CLEAR 7}${name}`;
  if (pocket !== "tm-hm") return name;
  const move = gameName(item.moveName ?? item.displayName, gameCase);
  return ctx.set.hms.includes(item.name) ? `{CLEAR_TO 17}${number}{CLEAR 5}${move}` : `{NO}${pad(number, 2)}{CLEAR 7}${move}`;
}

// BagListMenuItemPrintFunc (FRLG) / BagMenu_ItemPrintCallback (Emerald): ícone HM e "×quantidade".
async function drawItemExtras(target: RgbaImage, ctx: BagContext, screen: BagScreen, item: BagScreenItem, y: number): Promise<void> {
  const { layout, set } = ctx;
  if (layout.hmIcon && set.hmIcon && screen.pocket === "tm-hm" && set.hms.includes(item.name)) {
    blit(target, await ctx.assets.battle.image(set.hmIcon[screen.gender]), layout.list.x + layout.hmIcon.x, layout.list.y + y + layout.hmIcon.dy, { clip: layout.list });
  }
  const berries = screen.pocket === "berries" && layout.quantity.berryDigits !== undefined;
  if (!berries && (screen.pocket === "key-items" || ctx.assets.isImportant(ctx.versionGroup, item.name))) return;
  const digits = berries ? layout.quantity.berryDigits! : layout.quantity.digits;
  const text = "×" + rightAlign(item.quantity, digits, ctx.versionGroup);
  const x = "x" in layout.quantity ? layout.quantity.x : layout.quantity.rightAlign - width(ctx, layout.quantity.font, text);
  print(target, ctx, layout.list, layout.quantity.font, text, x, y, layout.quantity.colors);
}

function fitFont(ctx: BagContext, fonts: string[], text: string, available: number): string {
  return fonts.find((font) => font in ctx.fonts.faces && width(ctx, font, text) <= available) ?? fonts[fonts.length - 1]!;
}

// BagDrawDepositItemTextBox: janela 2 (1,1 8x2) com a moldura padrão e o texto em FONT_SMALL centrado em 64 pixels.
async function drawDepositBox(target: RgbaImage, ctx: BagContext, label: string): Promise<void> {
  const window = { x: 8, y: 8, width: 64, height: 16 };
  stdFrame(target, await ctx.assets.battle.image(ctx.set.moneyBox.frame), window);
  const palette = ctx.set.moneyBox.palette;
  fillRect(target, window.x, window.y, window.width, window.height, palette[1]!);
  const x = Math.max(0, Math.floor((window.width - width(ctx, "small", label)) / 2));
  drawText(target, encodeText(label, ctx.fonts.charmap), { fonts: ctx.fonts.faces, font: "small", x: window.x + x, y: window.y + 1, colors: { fg: palette[2]!, bg: palette[1]!, shadow: palette[3]! }, clip: window });
}

function stdFrame(target: RgbaImage, frame: RgbaImage, window: { x: number; y: number; width: number; height: number }): void {
  const tile = (index: number, x: number, y: number) => blit(target, frame, x, y, { sx: (index % 3) * 8, sy: Math.floor(index / 3) * 8, width: 8, height: 8 });
  const right = window.x + window.width;
  const bottom = window.y + window.height;
  tile(0, window.x - 8, window.y - 8);
  tile(2, right, window.y - 8);
  tile(6, window.x - 8, bottom);
  tile(8, right, bottom);
  for (let x = window.x; x < right; x += 8) {
    tile(1, x, window.y - 8);
    tile(7, x, bottom);
  }
  for (let y = window.y; y < bottom; y += 8) {
    tile(3, window.x - 8, y);
    tile(5, right, y);
  }
}

// DrawStdFrameWithCustomTileAndPalette: moldura de 1 tile em volta da janela, interior com a cor 1.
async function drawMoneyBox(target: RgbaImage, ctx: BagContext, amount: number): Promise<void> {
  const { money } = ctx.layout;
  const { window } = money;
  const palette = ctx.set.moneyBox.palette;
  stdFrame(target, await ctx.assets.battle.image(ctx.set.moneyBox.frame), window);
  fillRect(target, window.x, window.y, window.width, window.height, palette[1]!);
  const colors = { fg: palette[2]!, bg: palette[1]!, shadow: palette[3]! };
  const draw = (font: string, text: string, x: number, y: number) =>
    drawText(target, encodeText(text, ctx.fonts.charmap), { fonts: ctx.fonts.faces, font, x: window.x + x, y: window.y + y, colors, clip: window });
  const label = BAG_TEXT[ctx.versionGroup].money;
  if (money.label && label) draw(money.label.font, label, money.label.x, money.label.y);
  const digits = String(Math.min(999999, Math.max(0, Math.trunc(amount))));
  const text = money.amount.pad.repeat(6 - digits.length) + "¥" + digits;
  const x = "x" in money.amount ? money.amount.x : money.amount.rightAlign - width(ctx, money.amount.font, text);
  draw(money.amount.font, text, x, money.amount.y);
  if (money.labelSprite && ctx.set.moneyBox.label) {
    const sprite = money.labelSprite;
    blit(target, await ctx.assets.battle.image(ctx.set.moneyBox.label), sprite.x - sprite.width / 2, sprite.y - sprite.height / 2);
  }
}

export async function composeBagScreen(screen: BagScreen, options: RenderBagOptions = {}): Promise<RgbaImage> {
  const assets = options.assets ?? (await loadDefaultBagAssets());
  const set = assets.set(screen.versionGroup);
  const pocketIndex = set.pockets.indexOf(screen.pocket);
  if (pocketIndex < 0 && set.cases && (screen.pocket === "tm-hm" || screen.pocket === "berries")) return composeCaseScreen(screen, assets, set, set.cases);
  if (pocketIndex < 0) throw new Error(`O bolso ${screen.pocket} não existe em ${screen.versionGroup} (bolsos: ${set.pockets.join(", ")})`);
  const ctx: BagContext = {
    versionGroup: screen.versionGroup,
    set,
    layout: BAG_LAYOUT[screen.versionGroup],
    fonts: await assets.battle.fontSet(screen.versionGroup),
    palette: set.windowPalette[screen.gender],
    assets,
  };
  const { layout } = ctx;
  // no Emerald guardar um item no PC (ITEMMENULOCATION_ITEMPC) usa a mochila de sempre
  const deposit = screen.versionGroup === "emerald" ? undefined : screen.deposit;
  const gameCase = screen.gameCase ?? true;
  const target = cloneImage(await assets.battle.image((deposit?.background ?? set.background)[screen.gender]));

  if (layout.pocketIndicator && set.pocketIndicator) {
    const square = await assets.battle.image(set.pocketIndicator[screen.gender].current);
    blit(target, square, layout.pocketIndicator.x + layout.pocketIndicator.step * pocketIndex, layout.pocketIndicator.y);
  }

  // Nome do bolso centralizado (BagPrintTextOnWin1CenteredColor0 / PrintPocketNames).
  if (deposit) await drawDepositBox(target, ctx, deposit.label);
  const pocketName = deposit ? "" : BAG_POCKET_NAMES[screen.pocket];
  const nameFont = fitFont(ctx, [layout.pocketName.font, "narrow", "small"], pocketName, layout.pocketName.centerWidth);
  const nameX = Math.max(0, Math.floor((layout.pocketName.centerWidth - width(ctx, nameFont, pocketName)) / 2));
  print(target, ctx, layout.pocketName, nameFont, pocketName, nameX, layout.pocketName.textY, layout.pocketName.colors);

  // Lista (ListMenuPrintEntries + ListMenuDrawCursor).
  const view = bagListView(screen.items.length, screen.cursor, screen.scroll, layout.maxShowed, screen.cancel);
  const text = BAG_TEXT[screen.versionGroup];
  for (let row = 0; row < view.shown; row++) {
    const index = view.scroll + row;
    const y = row * layout.list.rowHeight + layout.list.upTextY;
    const item = screen.items[index];
    if (!item) {
      print(target, ctx, layout.list, layout.list.font, text.cancel, layout.list.itemX, y, layout.list.colors);
      continue;
    }
    await drawItemExtras(target, ctx, screen, item, y);
    const colors = layout.highlighted?.items.includes(item.name) ? layout.highlighted.colors : layout.list.colors;
    print(target, ctx, layout.list, layout.list.font, itemLabel(ctx, screen.pocket, item, gameCase), layout.list.itemX, y, colors);
  }
  const selectedItem = screen.selected ?? screen.money !== undefined;
  const cursorY = (view.cursor - view.scroll) * layout.list.rowHeight + layout.list.upTextY;
  if (view.rows > 0) print(target, ctx, layout.list, layout.list.font, "▶", layout.list.cursorX, cursorY, selectedItem ? layout.selectedCursor : layout.list.colors);

  // Descrição do item selecionado (a do CANCEL só com a linha dele).
  const selected = screen.items[view.cursor];
  const description = screen.description ?? (selected || !screen.cancel ? "" : text.cancelDescription);
  if (description) {
    const { description: box } = layout;
    const available = box.width - box.textX;
    const fits = (font: string, line: string) => width(ctx, font, line) <= available;
    const shown = ctx.versionGroup === "emerald" ? describe(description, [box.font, "narrow"], fits, box.maxLines) : { font: box.font, text: wrapBattleText(description, (line) => fits(box.font, line), box.maxLines) };
    print(target, ctx, box, shown.font, shown.text, box.textX, box.textY, box.colors);
  }

  // Sprites: bolsa, ícone do item e setas.
  const bagSheet = set.bag[screen.gender];
  const bagFrame = await sheetFrame(assets, bagSheet.file, set.bagFrames[screen.pocket] ?? 0, bagSheet.frameHeight);
  blit(target, bagFrame, layout.bag.x - layout.bag.oam / 2, layout.bag.y - layout.bag.oam / 2);

  const iconFile = selected ? (set.icons[selected.name] ?? set.icons.none) : screen.cancel ? set.returnIcon : undefined;
  if (iconFile) blit(target, await assets.battle.image(iconFile), layout.itemIcon.x - layout.itemIcon.oam / 2, layout.itemIcon.y - layout.itemIcon.oam / 2);

  if (screen.money !== undefined) await drawMoneyBox(target, ctx, screen.money);
  if (selectedItem) return target;

  const arrowSize = set.scrollArrow.frameHeight;
  const half = arrowSize / 2;
  const left = await sheetFrame(assets, set.scrollArrow.file, 0, arrowSize);
  const { pocketArrows } = layout;
  if (deposit) {
    await drawScrollArrows(target, assets, set, view, layout.scrollArrows);
    return target;
  }
  if (!pocketArrows.hideAtEnds || pocketIndex > 0) blit(target, left, pocketArrows.left.x - half, pocketArrows.left.y - half);
  if (!pocketArrows.hideAtEnds || pocketIndex < set.pockets.length - 1) blit(target, flip(left, true, false), pocketArrows.right.x - half, pocketArrows.right.y - half);
  await drawScrollArrows(target, assets, set, view, layout.scrollArrows);

  return target;
}

// PNG da Mochila (240x160 ampliado com vizinho mais próximo; escala padrão 3 = 720x480).
export async function renderBagScreen(screen: BagScreen, options: RenderBagOptions = {}): Promise<Buffer> {
  return encodePng(await composeBagScreen(screen, options), options.scale ?? 3);
}
