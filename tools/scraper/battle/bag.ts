import { readFile } from "node:fs/promises";
import path from "node:path";
import pLimit from "p-limit";
import { paths } from "../../../src/shared/paths.js";
import { parseDesignatedArray, parseStruct } from "../decomp/cparse.js";
import type { DecompRepo, DecompSource } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";
import { AssetWriter } from "./assetWriter.js";
import { scrapeFrlgCases, type FrlgCaseAssets } from "./bagCases.js";
import { crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderSprite, renderTilemap, sliceTiles, tilesToImage, type Palette, type Rgb } from "./gba.js";

export type BagPocketId = "items" | "key-items" | "poke-balls" | "tm-hm" | "berries";
export type BagGender = "male" | "female";

export interface BagSheet {
  file: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
}

export interface BagAssetSet {
  source: { repo: DecompRepo; commit: string };
  pockets: BagPocketId[];
  background: Record<BagGender, string>;
  bag: Record<BagGender, BagSheet>;
  // quadro da folha da bolsa (64x64) por bolso: sAnims_Bag (FRLG) / sBagSpriteAnimTable (Emerald)
  bagFrames: Record<string, number>;
  // red_arrow_other / scroll_indicator (16x32): quadro 0 = seta para a esquerda, quadro 1 = seta para cima
  scrollArrow: BagSheet;
  // paleta de BG usada pelas janelas de texto (FRLG banco 15 = bag_window_pal; Emerald banco 1 do menu_*.pal)
  windowPalette: Record<BagGender, Rgb[]>;
  pocketIndicator?: Record<BagGender, { current: string; other: string }>;
  hmIcon?: Record<BagGender, string>;
  icons: Record<string, string>;
  returnIcon: string;
  // itens com importance != 0 (a quantidade não é desenhada)
  important: string[];
  // GetItemNameFromPocket (Emerald): número do TM/HM (itemId - ITEM_TM01/ITEM_HM01 + 1) e da berry (itemId - FIRST_BERRY_INDEX + 1)
  numbers: Record<string, number>;
  hms: string[];
  // caixa de dinheiro da venda: moldura 3x3 tiles (canto, borda, canto / borda, -, borda / canto, borda, canto),
  // paleta do texto/preenchimento e, no Emerald, o rótulo "MONEY" (sprite 32x16)
  moneyBox: { frame: string; palette: Rgb[]; label?: string };
  // FRLG: TM Case e Berry Pouch são telas próprias (tm_case.c / berry_pouch.c)
  cases?: FrlgCaseAssets;
}

export interface BagAssetManifest {
  generatedAt: string;
  versionGroups: Record<"firered-leafgreen" | "emerald", BagAssetSet>;
}

interface BagGame {
  versionGroup: "firered-leafgreen" | "emerald";
  pockets: BagPocketId[];
  background: { tiles: string; tilemap: string; palette: { png: string } | { pal: string }; femalePalette: { override: string } | { pal: string }; backdrop?: Rgb };
  bag: { male: string; female: string; palette: string };
  bagFrames: Record<string, number>;
  scrollArrow: { png: string; palette: string };
  windowPalette?: string;
  windowPaletteBank: number;
  pocketIndicator?: { current: number; other: number; bank: number };
  hmIcon?: string;
  moneyBox: { frame: string; framePalette: { png: string } | { pal: string; bank: number }; textPalette: { pal: string; bank: number }; label?: { png: string; palette: string } };
  cases?: boolean;
}

const ICON_TABLE = "src/data/item_icon_table.h";
const ICON_GRAPHICS = "src/data/graphics/items.h";

const BAG_GAMES: Record<DecompRepo, BagGame> = {
  // item_menu.c DoLoadBagGraphics: gBagBg_Gfx/gBagBg_Tilemap no BG1, gBagBgPalette (3 bancos, de bg.png) e
  // gBagBgPalette_FemaleOverride por cima do banco 0. ShowBagOrBeginWin0OpenTask deixa o backdrop preto.
  // Janelas no banco 15 (bag.c: sBagWindowPalF).
  pokefirered: {
    versionGroup: "firered-leafgreen",
    pockets: ["items", "key-items", "poke-balls"],
    background: {
      tiles: "graphics/item_menu/bg.png",
      tilemap: "graphics/item_menu/bg.bin",
      palette: { png: "graphics/item_menu/bg.png" },
      femalePalette: { override: "graphics/item_menu/bg_female.pal" },
      backdrop: [0, 0, 0],
    },
    bag: { male: "graphics/interface/bag_male.png", female: "graphics/interface/bag_female.png", palette: "graphics/interface/bag.pal" },
    // item_menu_icons.c sAnims_Bag: Poké Balls = 0x40, Items = 0x80, Key Items = 0xC0 (64 tiles por quadro)
    bagFrames: { closed: 0, "poke-balls": 1, items: 2, "key-items": 3 },
    scrollArrow: { png: "graphics/interface/red_arrow_other.png", palette: "graphics/interface/red_arrow.pal" },
    windowPalette: "graphics/item_menu/bag_window_pal.pal",
    windowPaletteBank: 0,
    // bag.c BagPrintMoneyAmount -> PrintMoneyAmountInMoneyBoxWithBorder(tile 0x81, paleta 12) com
    // LoadStdWindowGfx: gStdTextWindow_Gfx (std.png) e GetTextWindowPalette(3) = stdpal_3
    moneyBox: { frame: "graphics/text_window/std.png", framePalette: { pal: "graphics/text_window/stdpal_3.pal", bank: 0 }, textPalette: { pal: "graphics/text_window/stdpal_3.pal", bank: 0 } },
    cases: true,
  },
  // item_menu.c LoadBagMenu_Graphics: gBagScreen_Gfx/gBagScreen_GfxTileMap no BG2 e gBagScreenMale_Pal/Female_Pal (2 bancos).
  pokeemerald: {
    versionGroup: "emerald",
    pockets: ["items", "poke-balls", "tm-hm", "berries", "key-items"],
    background: {
      tiles: "graphics/bag/menu.png",
      tilemap: "graphics/bag/menu.bin",
      palette: { pal: "graphics/bag/menu_male.pal" },
      femalePalette: { pal: "graphics/bag/menu_female.pal" },
    },
    bag: { male: "graphics/bag/bag_male.png", female: "graphics/bag/bag_female.png", palette: "graphics/bag/bag.pal" },
    // item_menu_icons.c sBagSpriteAnimTable: closed 0, items 64, key items 128, poké balls 192, TMs 256, berries 320
    bagFrames: { closed: 0, items: 1, "key-items": 2, "poke-balls": 3, "tm-hm": 4, berries: 5 },
    scrollArrow: { png: "graphics/interface/scroll_indicator.png", palette: "graphics/interface/red.pal" },
    windowPaletteBank: 1,
    // DrawPocketIndicatorSquare: tiles 0x102B (bolso atual) e 0x1017 (outros) = paleta 1
    pocketIndicator: { current: 0x2b, other: 0x17, bank: 1 },
    // BagMenu_ItemPrintCallback: BlitBitmapToWindow(gBagMenuHMIcon_Gfx) na janela da lista (paleta 1)
    hmIcon: "graphics/bag/hm.png",
    // DisplayCurrentMoneyWindow: moldura do usuário (LoadUserWindowBorderGfx, tipo 0 = text_window/1.png) na paleta 14,
    // texto na paleta 15 (gStandardMenuPalette) e AddMoneyLabelObject (gShopMenuMoney_Gfx + gShopMenu_Pal)
    moneyBox: {
      frame: "graphics/text_window/1.png",
      framePalette: { png: "graphics/text_window/1.png" },
      textPalette: { pal: "graphics/interface/std_menu.pal", bank: 0 },
      label: { png: "graphics/shop/money.png", palette: "graphics/shop/menu.png" },
    },
  },
};

function gfxPath(argument: string): string {
  return argument.replace(/\.4bpp(\.lz)?$/, ".png").replace(/\.gbapal(\.lz)?$/, ".pal");
}

// gItemIcon_X / gItemIconPalette_X -> caminho do PNG / .pal
export function parseItemIconGraphics(source: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const [, symbol, file] of source.matchAll(/(gItemIcon\w+)\[\]\s*=\s*INC(?:BIN|GFX)_U\d+\(\s*"([^"]+)"/g)) files.set(symbol!, gfxPath(file!));
  return files;
}

// [ITEM_X] = {gItemIcon_X, gItemIconPalette_X}
export function parseItemIconTable(source: string): { constant: string; icon: string; palette: string }[] {
  return [...source.matchAll(/\[(ITEM_\w+|ITEMS_COUNT)\]\s*=\s*\{\s*(gItemIcon\w+)\s*,\s*(gItemIcon\w+)\s*\}/g)].map(([, constant, icon, palette]) => ({ constant: constant!, icon: icon!, palette: palette! }));
}

// Constantes ITEM_X com importance != 0 (src/data/items.h no Emerald, src/data/items.json no FRLG).
export function parseImportantItems(source: string, format: "c" | "json"): Set<string> {
  const important = new Set<string>();
  if (format === "json") {
    for (const item of (JSON.parse(source) as { items: { itemId: string; importance: number }[] }).items) if (item.importance) important.add(item.itemId);
    return important;
  }
  for (const [constant, body] of parseDesignatedArray(source, "gItems")) {
    const value = parseStruct(body).importance;
    if (value && value !== "0" && value !== "FALSE") important.add(constant);
  }
  return important;
}

interface ItemRow {
  id: number;
  constant: string;
  name: string;
  pocket: string;
}

async function projectItems(): Promise<ItemRow[]> {
  return JSON.parse(await readFile(path.join(paths.gen3Data, "items.json"), "utf8")) as ItemRow[];
}

function chunk(colors: Palette): Palette[] {
  const banks: Palette[] = [];
  for (let i = 0; i < colors.length; i += 16) banks.push(colors.slice(i, i + 16));
  return banks;
}

export async function scrapeBagAssets(source: DecompSource, commit: string): Promise<{ set: BagAssetSet; files: string[] }> {
  const game = BAG_GAMES[source.repo];
  const out = new AssetWriter(path.join(paths.assets, "bag", game.versionGroup));
  const reads = new Map<string, Promise<string | Uint8Array>>();
  const once = <T extends string | Uint8Array>(file: string, read: () => Promise<T>): Promise<T> => {
    let pending = reads.get(file);
    if (!pending) reads.set(file, (pending = read()));
    return pending as Promise<T>;
  };
  const png = async (file: string) => decodeIndexedPng(await once(file, () => source.readBinary(file)));
  const pal = async (file: string) => parseJascPalette(await once(file, () => source.read(file)));

  const backgroundImage = await png(game.background.tiles);
  const tiles = sliceTiles(backgroundImage);
  const tilemap = await source.readBinary(game.background.tilemap);
  const maleBanks = "png" in game.background.palette ? chunk((await png(game.background.palette.png)).palette).slice(0, 3) : await pal(game.background.palette.pal);
  const femaleBanks = "override" in game.background.femalePalette ? [(await pal(game.background.femalePalette.override))[0]!, ...maleBanks.slice(1)] : await pal(game.background.femalePalette.pal);
  const windowPaletteFile = game.windowPalette ? (await pal(game.windowPalette))[game.windowPaletteBank]! : undefined;
  const hmImage = game.hmIcon ? await png(game.hmIcon) : undefined;

  const background = {} as BagAssetSet["background"];
  const windowPalette = {} as BagAssetSet["windowPalette"];
  const pocketIndicator = {} as NonNullable<BagAssetSet["pocketIndicator"]>;
  const hmIcon = {} as NonNullable<BagAssetSet["hmIcon"]>;
  for (const [gender, banks] of [["male", maleBanks], ["female", femaleBanks]] as const) {
    const full = renderTilemap({ tiles, tilemap, widthTiles: 32, heightTiles: 32, palettes: (slot) => banks[slot] });
    const backdrop = game.background.backdrop ?? banks[0]![0]!;
    background[gender] = await out.write(`background-${gender}.png`, fillBackdrop(crop(full, 0, 0, 240, 160), backdrop));
    windowPalette[gender] = windowPaletteFile ?? banks[game.windowPaletteBank]!;
    if (game.pocketIndicator) {
      const bank = banks[game.pocketIndicator.bank]!;
      const tile = (id: number, name: string) => out.write(`pocket-indicator-${name}-${gender}.png`, renderSprite(tilesToImage(tiles, [id], 1), bank));
      pocketIndicator[gender] = { current: await tile(game.pocketIndicator.current, "current"), other: await tile(game.pocketIndicator.other, "other") };
    }
    if (hmImage) hmIcon[gender] = await out.write(`hm-icon-${gender}.png`, renderSprite(hmImage, windowPalette[gender]));
  }

  const frameImage = await png(game.moneyBox.frame);
  const framePalette = "png" in game.moneyBox.framePalette ? frameImage.palette.slice(0, 16) : (await pal(game.moneyBox.framePalette.pal))[game.moneyBox.framePalette.bank]!;
  const moneyLabel = game.moneyBox.label;
  const moneyBox: BagAssetSet["moneyBox"] = {
    frame: await out.write("money-frame.png", renderSprite(tilesToImage(sliceTiles(frameImage), [0, 1, 2, 3, 4, 5, 6, 7, 8], 3), framePalette)),
    palette: (await pal(game.moneyBox.textPalette.pal))[game.moneyBox.textPalette.bank]!,
    ...(moneyLabel ? { label: await out.write("money-label.png", renderSprite(await png(moneyLabel.png), (await png(moneyLabel.palette)).palette.slice(0, 16))) } : {}),
  };

  const bagPalette = (await pal(game.bag.palette))[0]!;
  const bag = {} as BagAssetSet["bag"];
  for (const gender of ["male", "female"] as const) {
    const image = await png(game.bag[gender]);
    bag[gender] = { file: await out.write(`bag-${gender}.png`, renderSprite(image, bagPalette)), frameWidth: 64, frameHeight: 64, frames: image.height / 64 };
  }

  const arrowImage = await png(game.scrollArrow.png);
  const scrollArrow: BagSheet = {
    file: await out.write("scroll-arrow.png", renderSprite(arrowImage, (await pal(game.scrollArrow.palette))[0]!)),
    frameWidth: 16,
    frameHeight: 16,
    frames: arrowImage.height / 16,
  };

  const items = await projectItems();
  const nameByConstant = new Map(items.map((item) => [item.constant, item.name]));
  const idByConstant = new Map(items.map((item) => [item.constant, item.id]));
  const itemId = (constant: string) => {
    const id = idByConstant.get(constant);
    if (id === undefined) throw new Error(`${constant} ausente de data/generated/gen3/items.json`);
    return id;
  };
  const importantConstants = source.repo === "pokeemerald" ? parseImportantItems(await source.read("src/data/items.h"), "c") : parseImportantItems(await source.read("src/data/items.json"), "json");
  const [tm01, hm01, hm08, firstBerry] = ["ITEM_TM01", "ITEM_HM01", "ITEM_HM08", "ITEM_CHERI_BERRY"].map(itemId) as [number, number, number, number];
  const numbers: Record<string, number> = {};
  const hms: string[] = [];
  for (const item of items) {
    if (item.pocket === "berries") numbers[item.name] = item.id - firstBerry + 1;
    else if (item.id >= hm01 && item.id <= hm08) {
      numbers[item.name] = item.id - hm01 + 1;
      hms.push(item.name);
    } else if (item.id >= tm01 && item.id < hm01) numbers[item.name] = item.id - tm01 + 1;
  }
  const important = [...importantConstants].map((constant) => nameByConstant.get(constant)).filter((name): name is string => Boolean(name)).sort();

  const graphics = parseItemIconGraphics(await source.read(ICON_GRAPHICS));
  const icons: Record<string, string> = {};
  const written = new Map<string, Promise<string>>();
  let returnIcon = "";
  const limit = pLimit(12);
  const iconFile = (iconPng: string, palFile: string) => {
    const key = `${iconPng}|${palFile}`;
    let file = written.get(key);
    if (!file) {
      const base = path.posix.basename(iconPng, ".png");
      const palBase = path.posix.basename(palFile, ".pal");
      file = limit(async () => out.write(`icons/${palBase === base ? base : `${base}--${palBase}`}.png`, renderSprite(await png(iconPng), (await pal(palFile))[0]!)));
      written.set(key, file);
    }
    return file;
  };
  await Promise.all(
    parseItemIconTable(await source.read(ICON_TABLE)).map(async (entry) => {
      const iconPng = graphics.get(entry.icon);
      const palFile = graphics.get(entry.palette);
      if (!iconPng || !palFile) throw new Error(`${source.repo}: ícone sem gráfico para ${entry.constant}`);
      const file = await iconFile(iconPng, palFile);
      if (entry.constant === "ITEMS_COUNT") returnIcon = file;
      else if (entry.constant === "ITEM_NONE") icons.none = file;
      else {
        const name = nameByConstant.get(entry.constant);
        if (name) icons[name] = file;
      }
    }),
  );
  if (!returnIcon) throw new Error(`${source.repo}: ícone de retorno (ITEMS_COUNT) não encontrado`);
  const cases = game.cases ? await scrapeFrlgCases(source, out, { png, pal }) : undefined;

  return {
    set: {
      source: { repo: source.repo, commit },
      pockets: game.pockets,
      background,
      bag,
      bagFrames: game.bagFrames,
      scrollArrow,
      windowPalette,
      ...(game.pocketIndicator ? { pocketIndicator } : {}),
      ...(hmImage ? { hmIcon } : {}),
      icons: Object.fromEntries(Object.entries(icons).sort(([a], [b]) => a.localeCompare(b))),
      returnIcon,
      important,
      numbers,
      hms,
      moneyBox,
      ...(cases ? { cases } : {}),
    },
    files: out.files,
  };
}

export async function writeBagManifest(versionGroups: BagAssetManifest["versionGroups"]): Promise<void> {
  const manifest: BagAssetManifest = { generatedAt: new Date().toISOString(), versionGroups };
  await writeFileAtomic(path.join(paths.generatedData, "bag-assets.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}
