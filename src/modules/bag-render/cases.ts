import type { LoadedFonts } from "../battle-render/assets.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { rightAlign } from "../battle-render/healthbox.js";
import { blit, cloneImage, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { wrapBattleText } from "../battle-render/scene.js";
import type { BagAssets, BagAssetSetRef, BerryPouchAssetsRef, TmCaseAssetsRef } from "./assets.js";
import { drawScrollArrows, sheetFrame } from "./draw.js";
import { CASE_TEXT } from "./labels.js";
import { BERRY_POUCH_LAYOUT, TM_CASE_LAYOUT, bagListView, discPosition, type BagTextColors, type BagWindow, type CaseLayout, type ListView } from "./layout.js";
import type { BagScreen, BagScreenItem } from "./screen.js";

interface CaseContext {
  fonts: LoadedFonts;
  target: RgbaImage;
}

function gameName(name: string, gameCase: boolean): string {
  return gameCase ? name.toUpperCase().replace(/POKÉ/g, "POKé") : name;
}

function print(ctx: CaseContext, window: BagWindow, palette: Rgb[], font: string, text: string, x: number, y: number, colors: BagTextColors): void {
  drawText(ctx.target, encodeText(text, ctx.fonts.charmap), {
    fonts: ctx.fonts.faces,
    font,
    x: window.x + x,
    y: window.y + y,
    colors: { fg: palette[colors.fg]!, shadow: palette[colors.shadow]!, bg: null },
    clip: window,
  });
}

function width(ctx: CaseContext, font: string, text: string): number {
  return measureText(encodeText(text, ctx.fonts.charmap), ctx.fonts.faces, font);
}

function pad(value: number, digits: number): string {
  return String(value).padStart(digits, "0");
}

// PrintTitle / PrintBerryPouchHeaderCentered: FONT_NORMAL_COPY_1 centralizado em 72 px.
function drawTitle(ctx: CaseContext, layout: CaseLayout, palette: Rgb[], title: string): void {
  const x = Math.max(0, Math.floor((layout.title.centerWidth - width(ctx, "normal-copy-1", title)) / 2));
  print(ctx, layout.title, palette, "normal-copy-1", title, x, layout.title.textY, layout.title.colors);
}

function drawDescription(ctx: CaseContext, layout: CaseLayout, palette: Rgb[], text: string): void {
  const box = layout.description;
  const wrapped = wrapBattleText(text, (line) => width(ctx, "normal", line) <= box.width - box.textX, box.maxLines);
  print(ctx, box, palette, "normal", wrapped, box.textX, box.textY, box.colors);
}

// ListMenuPrintEntries + itemPrintFunc + ListMenuDrawCursor ("▶" nas cores do template ou do item escolhido).
async function drawList(
  ctx: CaseContext,
  layout: CaseLayout,
  palette: Rgb[],
  view: ListView,
  screen: BagScreen,
  cancel: string,
  row: (item: BagScreenItem, y: number) => Promise<string>,
  cursorColors: BagTextColors,
): Promise<void> {
  const { list } = layout;
  for (let n = 0; n < view.shown; n++) {
    const y = n * list.rowHeight + list.upTextY;
    const item = screen.items[view.scroll + n];
    print(ctx, list, palette, "normal", item ? await row(item, y) : cancel, list.itemX, y, list.colors);
  }
  if (view.rows > 0) print(ctx, list, palette, "normal", "▶", list.cursorX, (view.cursor - view.scroll) * list.rowHeight + list.upTextY, cursorColors);
}

function quantity(ctx: CaseContext, layout: CaseLayout, palette: Rgb[], value: number, y: number): void {
  print(ctx, layout.list, palette, "small", "×" + rightAlign(value, layout.quantity.digits, "firered-leafgreen"), layout.quantity.x, y, layout.quantity.colors);
}

// tm_case.c: fundo (BG2), disco (OBJ prioridade 2), janelas (BG0) e o estojo (BG1, prioridade 0) por cima.
async function composeTmCase(screen: BagScreen, assets: BagAssets, set: BagAssetSetRef, tm: TmCaseAssetsRef): Promise<RgbaImage> {
  const layout = TM_CASE_LAYOUT;
  const ctx: CaseContext = { fonts: await assets.battle.fontSet("firered-leafgreen"), target: cloneImage(await assets.battle.image(tm.background[screen.gender])) };
  const gameCase = screen.gameCase ?? true;
  const view = bagListView(screen.items.length, screen.cursor, screen.scroll, layout.maxShowed, screen.cancel);
  const selected = screen.items[view.cursor];
  const isHm = (item: BagScreenItem) => set.hms.includes(item.name);

  const number = selected ? set.numbers[selected.name] : undefined;
  if (selected && number !== undefined) {
    const sheet = tm.disc[selected.move?.type ?? "normal"] ?? tm.disc.normal!;
    const position = discPosition(isHm(selected) ? { hm: number } : { tm: number });
    const half = layout.disc.oam / 2;
    blit(ctx.target, await sheetFrame(assets, sheet, isHm(selected) ? 1 : 0, layout.disc.oam), position.x - half, position.y - half);
  }

  drawTitle(ctx, layout, tm.listPalette, CASE_TEXT["tm-hm"].title);
  const hmIcon = await assets.battle.image(tm.hmIcon);
  // GetTMNumberAndMoveString: "{FONT_SMALL}No01 {FONT_NORMAL}GOLPE"; HMs com {CLEAR_TO 18} para caber o ícone HM
  await drawList(ctx, layout, tm.listPalette, view, screen, CASE_TEXT["tm-hm"].cancel, async (item, y) => {
    const value = set.numbers[item.name];
    const move = gameName(item.moveName ?? item.displayName, gameCase);
    if (value === undefined) return move;
    if (isHm(item)) {
      blit(ctx.target, hmIcon, layout.list.x + layout.hmIcon.x, layout.list.y + y, { clip: layout.list });
      return `{FONT small}{CLEAR_TO 18}{NO}{CLEAR 1}${value} {FONT normal}${move}`;
    }
    quantity(ctx, layout, tm.listPalette, item.quantity, y);
    return `{FONT small}{NO}{CLEAR 1}${pad(value, 2)} {FONT normal}${move}`;
  }, screen.selected ? layout.selectedCursor : layout.list.colors);

  drawDescription(ctx, layout, tm.descriptionPalette, screen.description ?? (selected || !screen.cancel ? "" : CASE_TEXT["tm-hm"].cancelDescription));

  // DrawMoveInfoLabels + PrintMoveInfo
  blit(ctx.target, await assets.battle.image(tm.moveInfoLabels), layout.moveInfoLabels.x, layout.moveInfoLabels.y);
  const info = layout.moveInfo;
  const move = selected?.move;
  const typeIcon = move ? tm.typeIcons[move.type] : undefined;
  const values = move
    ? [undefined, move.power < 2 ? "---" : rightAlign(move.power, 3, "firered-leafgreen"), move.accuracy === 0 ? "---" : rightAlign(move.accuracy, 3, "firered-leafgreen"), rightAlign(move.pp, 3, "firered-leafgreen")]
    : ["---", "---", "---", "---"];
  if (typeIcon) blit(ctx.target, await assets.battle.image(typeIcon), info.window.x, info.window.y);
  else if (move) values[0] = "---";
  values.forEach((text, i) => {
    if (text !== undefined) print(ctx, info.window, tm.moveInfoPalette, "normal", text, info.valueX, i * info.rowHeight, info.colors);
  });

  if (!screen.selected) await drawScrollArrows(ctx.target, assets, set, view, layout.scrollArrows);
  blit(ctx.target, await assets.battle.image(tm.case[screen.gender]), 0, 0);
  return ctx.target;
}

// berry_pouch.c: fundo (BG1), janelas (BG0/BG2), sprite da Berry Pouch e ícone do item.
async function composeBerryPouch(screen: BagScreen, assets: BagAssets, set: BagAssetSetRef, pouch: BerryPouchAssetsRef): Promise<RgbaImage> {
  const layout = BERRY_POUCH_LAYOUT;
  const ctx: CaseContext = { fonts: await assets.battle.fontSet("firered-leafgreen"), target: cloneImage(await assets.battle.image(pouch.background[screen.gender])) };
  const gameCase = screen.gameCase ?? true;
  const palette = pouch.windowPalette;
  const view = bagListView(screen.items.length, screen.cursor, screen.scroll, layout.maxShowed, screen.cancel);
  const selected = screen.items[view.cursor];

  drawTitle(ctx, layout, palette, CASE_TEXT.berries.title);
  // GetBerryNameAndIndexForMenu: "{FONT_SMALL}No01 {FONT_NORMAL}NOME"
  await drawList(ctx, layout, palette, view, screen, CASE_TEXT.berries.cancel, async (item, y) => {
    quantity(ctx, layout, palette, item.quantity, y);
    const value = set.numbers[item.name];
    const name = gameName(item.displayName, gameCase);
    return value === undefined ? name : `{FONT small}{NO}{CLEAR 1}${pad(value, 2)} {FONT normal}${name}`;
  }, screen.selected ? layout.selectedCursor : layout.list.colors);
  drawDescription(ctx, layout, palette, screen.description ?? (selected || !screen.cancel ? "" : CASE_TEXT.berries.cancelDescription));

  const sprite = await assets.battle.image(pouch.pouch);
  blit(ctx.target, sprite, layout.pouch.x - layout.pouch.oam / 2, layout.pouch.y - layout.pouch.oam / 2);
  const iconFile = selected ? (set.icons[selected.name] ?? set.icons.none) : screen.cancel ? set.returnIcon : undefined;
  if (iconFile) blit(ctx.target, await assets.battle.image(iconFile), layout.itemIcon.x - layout.itemIcon.oam / 2, layout.itemIcon.y - layout.itemIcon.oam / 2);
  if (!screen.selected) await drawScrollArrows(ctx.target, assets, set, view, layout.scrollArrows);
  return ctx.target;
}

export function composeCaseScreen(screen: BagScreen, assets: BagAssets, set: BagAssetSetRef, cases: NonNullable<BagAssetSetRef["cases"]>): Promise<RgbaImage> {
  return screen.pocket === "tm-hm" ? composeTmCase(screen, assets, set, cases.tmCase) : composeBerryPouch(screen, assets, set, cases.berryPouch);
}
