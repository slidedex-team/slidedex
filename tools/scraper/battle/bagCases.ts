import type { DecompSource } from "../decomp/source.js";
import type { AssetWriter } from "./assetWriter.js";
import { crop, fillBackdrop, renderSprite, renderTilemap, sliceTiles, type IndexedImage, type Palette, type Rgb, type RgbaImage } from "./gba.js";

type BagGender = "male" | "female";

// TM Case (tm_case.c) do FRLG: BG2 = menu.bin (fundo), BG1 = tm_case.bin (estojo, por cima do disco e das janelas).
export interface TmCaseAssets {
  background: Record<BagGender, string>;
  case: Record<BagGender, string>;
  // tipo -> folha 32x64 (quadro 0 = TM, quadro 1 = HM) pintada com disc_types_*.pal (sTMSpritePaletteOffsetByType)
  disc: Record<string, string>;
  // gTMCaseHM_Gfx (16x12) na paleta da lista
  hmIcon: string;
  // BlitMenuInfoIcon TYPE/POWER/ACCURACY/PP empilhados (40x48) e ícones de tipo (32x12), paleta 12 = pokemon_types.pal
  moveInfoLabels: string;
  typeIcons: Record<string, string>;
  // InitWindowTemplatesAndPals: 15 = gStandardMenuPalette + sPal3Override nas cores 6-7, 10 = gStandardMenuPalette, 12 = pokemon_types
  listPalette: Rgb[];
  descriptionPalette: Rgb[];
  moveInfoPalette: Rgb[];
}

// Berry Pouch (berry_pouch.c): BG1 = background.bin, sprite da bolsa 64x64 e janelas na paleta 15 (gStandardMenuPalette).
export interface BerryPouchAssets {
  background: Record<BagGender, string>;
  pouch: string;
  windowPalette: Rgb[];
}

export interface FrlgCaseAssets {
  tmCase: TmCaseAssets;
  berryPouch: BerryPouchAssets;
}

interface Loaders {
  png(file: string): Promise<IndexedImage>;
  pal(file: string): Promise<Palette[]>;
}

const TM_CASE = {
  tiles: "graphics/tm_case/tm_case.png",
  menuTilemap: "graphics/tm_case/menu.bin",
  caseTilemap: "graphics/tm_case/tm_case.bin",
  palettes: { male: "graphics/tm_case/menu_male.pal", female: "graphics/tm_case/menu_female.pal" },
  disc: "graphics/tm_case/disc.png",
  discPalettes: ["graphics/tm_case/disc_types_1.pal", "graphics/tm_case/disc_types_2.pal"],
  hm: "graphics/tm_case/hm.png",
  source: "src/tm_case.c",
} as const;

const BERRY_POUCH = {
  tiles: "graphics/berry_pouch/background.png",
  tilemap: "graphics/berry_pouch/background.bin",
  femalePalette: "graphics/berry_pouch/background_female.pal",
  sprite: "graphics/berry_pouch/berry_pouch.png",
} as const;

const STD_MENU = "graphics/interface/std_menu.pal";
const MENU_INFO = { gfx: "graphics/interface/menu_info.png", palette: "graphics/interface/pokemon_types.pal", source: "src/list_menu.c" } as const;

function rgb5(color: [number, number, number]): Rgb {
  return color.map((value) => Math.floor((value * 255) / 31)) as Rgb;
}

function typeName(constant: string): string {
  return constant.replace(/^TYPE_/, "").toLowerCase();
}

// sTMSpritePaletteOffsetByType: [TYPE_X] = 0x0N0 (deslocamento em cores no buffer disc_types_1 + disc_types_2)
export function parseDiscPaletteOffsets(source: string): Map<string, number> {
  const body = /sTMSpritePaletteOffsetByType\[[^\]]*\]\s*=\s*\{([\s\S]*?)\};/.exec(source)?.[1];
  if (!body) throw new Error("sTMSpritePaletteOffsetByType não encontrado em tm_case.c");
  return new Map([...body.matchAll(/\[(TYPE_\w+)\]\s*=\s*(0x[0-9a-fA-F]+|\d+)/g)].map(([, type, offset]) => [typeName(type!), Number(offset)]));
}

export interface MenuInfoIcon {
  width: number;
  height: number;
  offset: number;
}

// sMenuInfoIcons: [TYPE_X + 1] = { w, h, offset } -> "x" e [MENU_INFO_ICON_X] = { w, h, offset } -> "icon:x" (offset em tiles 4bpp)
export function parseMenuInfoIcons(source: string): Map<string, MenuInfoIcon> {
  const body = /sMenuInfoIcons\[\]\s*=\s*\{([\s\S]*?)\n\};/.exec(source)?.[1];
  if (!body) throw new Error("sMenuInfoIcons não encontrado em list_menu.c");
  const icons = new Map<string, MenuInfoIcon>();
  for (const [, key, width, height, offset] of body.matchAll(/\[(TYPE_\w+)\s*\+\s*1\]\s*=\s*\{\s*(\d+),\s*(\d+),\s*(0x[0-9a-fA-F]+|\d+)\s*\}/g)) {
    icons.set(typeName(key!), { width: Number(width), height: Number(height), offset: Number(offset) });
  }
  for (const [, key, width, height, offset] of body.matchAll(/\[MENU_INFO_ICON_(\w+)\]\s*=\s*\{\s*(\d+),\s*(\d+),\s*(0x[0-9a-fA-F]+|\d+)\s*\}/g)) {
    icons.set(`icon:${key!.toLowerCase()}`, { width: Number(width), height: Number(height), offset: Number(offset) });
  }
  return icons;
}

// BlitBitmapRectToWindow lê a partir do tile `offset` com largura de origem 128 (16 tiles por linha).
function menuInfoIcon(image: IndexedImage, icon: MenuInfoIcon, palette: Palette): RgbaImage {
  const columns = image.width / 8;
  return renderSprite(image, palette, { x: (icon.offset % columns) * 8, y: Math.floor(icon.offset / columns) * 8, width: icon.width, height: icon.height });
}

function stack(images: RgbaImage[], width: number, step: number): RgbaImage {
  const height = step * images.length;
  const data = new Uint8Array(width * height * 4);
  images.forEach((image, n) => {
    for (let y = 0; y < image.height; y++) data.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), (n * step + y) * width * 4);
  });
  return { width, height, data };
}

export async function scrapeFrlgCases(source: DecompSource, out: AssetWriter, { png, pal }: Loaders): Promise<FrlgCaseAssets> {
  const stdMenu = (await pal(STD_MENU))[0]!;

  // --- TM Case: HandleLoadTMCaseGraphicsAndPalettes ---
  const tmSource = await source.read(TM_CASE.source);
  const tmTiles = sliceTiles(await png(TM_CASE.tiles));
  const menuTilemap = await source.readBinary(TM_CASE.menuTilemap);
  const caseTilemap = await source.readBinary(TM_CASE.caseTilemap);
  const tmBackground = {} as TmCaseAssets["background"];
  const tmCaseLayer = {} as TmCaseAssets["case"];
  for (const gender of ["male", "female"] as const) {
    const banks = await pal(TM_CASE.palettes[gender]);
    const render = (tilemap: Uint8Array) => crop(renderTilemap({ tiles: tmTiles, tilemap, widthTiles: 32, heightTiles: 32, palettes: (slot) => banks[slot] }), 0, 0, 240, 160);
    tmBackground[gender] = await out.write(`tm-case/background-${gender}.png`, fillBackdrop(render(menuTilemap), banks[0]![0]!));
    tmCaseLayer[gender] = await out.write(`tm-case/case-${gender}.png`, render(caseTilemap));
  }

  const discImage = await png(TM_CASE.disc);
  const discColors = (await Promise.all(TM_CASE.discPalettes.map((file) => pal(file)))).flat(2);
  const disc: Record<string, string> = {};
  for (const [type, offset] of parseDiscPaletteOffsets(tmSource)) {
    const palette = discColors.slice(offset, offset + 16);
    if (palette.length < 16) throw new Error(`disc_types_*.pal sem cores para ${type} (deslocamento ${offset})`);
    disc[type] = await out.write(`tm-case/disc-${type}.png`, renderSprite(discImage, palette));
  }

  const pal3Override = /sPal3Override\[\]\s*=\s*\{\s*RGB\((\d+),\s*(\d+),\s*(\d+)\),\s*RGB\((\d+),\s*(\d+),\s*(\d+)\)\s*\}/.exec(tmSource);
  if (!pal3Override) throw new Error("sPal3Override não encontrado em tm_case.c");
  const override = pal3Override.slice(1).map(Number) as [number, number, number, number, number, number];
  const listPalette = stdMenu.map((color) => [...color] as Rgb);
  listPalette[6] = rgb5([override[0], override[1], override[2]]);
  listPalette[7] = rgb5([override[3], override[4], override[5]]);
  const hmIcon = await out.write("tm-case/hm-icon.png", renderSprite(await png(TM_CASE.hm), listPalette, { x: 0, y: 0, width: 16, height: 12 }));

  const moveInfoPalette = (await pal(MENU_INFO.palette))[0]!;
  const menuInfo = await png(MENU_INFO.gfx);
  const icons = parseMenuInfoIcons(await source.read(MENU_INFO.source));
  const label = (key: string) => {
    const icon = icons.get(`icon:${key}`);
    if (!icon) throw new Error(`MENU_INFO_ICON_${key.toUpperCase()} ausente de sMenuInfoIcons`);
    return menuInfoIcon(menuInfo, icon, moveInfoPalette);
  };
  // DrawMoveInfoLabels: TYPE (0, 0), POWER (0, 12), ACCURACY (0, 24), PP (0, 36)
  const moveInfoLabels = await out.write("tm-case/move-info-labels.png", stack(["type", "power", "accuracy", "pp"].map(label), 40, 12));
  const typeIcons: Record<string, string> = {};
  for (const [key, icon] of icons) {
    if (key.startsWith("icon:")) continue;
    typeIcons[key] = await out.write(`tm-case/types/${key}.png`, menuInfoIcon(menuInfo, icon, moveInfoPalette));
  }

  // --- Berry Pouch: BerryPouchLoadGfx (3 bancos de background.png, background_female.pal sobre o banco 0) ---
  const pouchImage = await png(BERRY_POUCH.tiles);
  const pouchTiles = sliceTiles(pouchImage);
  const pouchTilemap = await source.readBinary(BERRY_POUCH.tilemap);
  const maleBanks: Palette[] = [0, 16, 32].map((start) => pouchImage.palette.slice(start, start + 16));
  const femaleBanks = [(await pal(BERRY_POUCH.femalePalette))[0]!, ...maleBanks.slice(1)];
  const pouchBackground = {} as BerryPouchAssets["background"];
  for (const [gender, banks] of [["male", maleBanks], ["female", femaleBanks]] as const) {
    const full = renderTilemap({ tiles: pouchTiles, tilemap: pouchTilemap, widthTiles: 32, heightTiles: 32, palettes: (slot) => banks[slot] });
    pouchBackground[gender] = await out.write(`berry-pouch/background-${gender}.png`, fillBackdrop(crop(full, 0, 0, 240, 160), banks[0]![0]!));
  }
  const pouchSprite = await png(BERRY_POUCH.sprite);
  const pouch = await out.write("berry-pouch/pouch.png", renderSprite(pouchSprite, pouchSprite.palette.slice(0, 16)));

  return {
    tmCase: {
      background: tmBackground,
      case: tmCaseLayer,
      disc: Object.fromEntries(Object.entries(disc).sort(([a], [b]) => a.localeCompare(b))),
      hmIcon,
      moveInfoLabels,
      typeIcons: Object.fromEntries(Object.entries(typeIcons).sort(([a], [b]) => a.localeCompare(b))),
      listPalette,
      descriptionPalette: stdMenu,
      moveInfoPalette,
    },
    berryPouch: { background: pouchBackground, pouch, windowPalette: stdMenu },
  };
}
