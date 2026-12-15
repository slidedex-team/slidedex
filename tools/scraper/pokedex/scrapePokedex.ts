import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderSprite, renderTilemap, sliceTiles, type Palette, type Rgb, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Pokédex (src/pokedex_screen.c) com kanto_dex_bgtiles.png e as 16 paletas de kanto_dex_bgpals.pal:
 * - list-bg.png: o fundo do índice e das listas (BG3 cheio do tile 0x00E);
 * - page-bg.png: a moldura da página da espécie (DexScreen_DexPageZoomEffectFrame(3, 6): 28x14 em 0,2, divisória na linha 11);
 * - circle.png / circle-selected.png: a janela redonda dos habitats (page_icon_tilemap.bin na paleta 5; a escolhida
 *   troca as cores 2 e 8 por sDexScreen_CategoryCursorPals);
 * - mini-page.png (mini_page.png, a plaquinha 8x5 com número e nome), caught-marker.png (a Poké Ball 8x8 dos habitats) e
 *   caught-ball.png (MENU_INFO_ICON_CAUGHT do menu_info.png com dex_caught_pokeball.pal, 12x12 na lista);
 * - cat-*.png: os ícones 64x48 do índice (sTopMenuSelectionIconGfxPtrs) cada um com a sua paleta;
 * - arrows.png: as setas vermelhas de rolagem (red_arrow_other.png, quadro 0 = esquerda e 4 = cima);
 * - outline.png: os 8 tiles do cursor vermelho em volta da plaquinha (selector_outline.png);
 * - keypad-*.png: os botões da barra de baixo (keypad_icons.png na paleta 15 da janela);
 * - footprints.png: as pegadas 16x16 (gMonFootprintTable, 1bpp na cor 1) uma embaixo da outra pelo número nacional (1 a 386);
 * - colors.json: as paletas 0 (texto das janelas) e 15 (barras de cima e de baixo).
 * E em data/generated/pokedex.json (número nacional): gPokedexOrder_Type (pokedex_orders.h) e as páginas de cada
 * habitat (gDexCategories de pokedex_categories.h, até 4 por página).
 */
const DIR = "graphics/pokedex";
const OUT = path.join(paths.assets, "pokedex");
const CAT_ICONS = ["grassland", "forest", "waters_edge", "sea", "cave", "mountain", "rough_terrain", "urban", "rare", "numerical", "abc", "type", "lightest", "smallest", "cancel"];
// sKeypadIcons (text.c): tileOffset e largura (altura 12) no keypad_icons.png de 128 px
const KEYPAD: Record<string, { tile: number; width: number }> = {
  a: { tile: 0x0, width: 8 },
  b: { tile: 0x1, width: 8 },
  start: { tile: 0x6, width: 24 },
  updown: { tile: 0x20, width: 8 },
  leftright: { tile: 0x21, width: 8 },
};
const NATIONAL_DEX_COUNT = 386;
const rgb5 = (r: number, g: number, b: number): Rgb => [r << 3, g << 3, b << 3];

export async function scrapePokedexAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const png = async (file: string) => decodeIndexedPng(await source.readBinary(file));
  const pal = async (file: string) => parseJascPalette(await source.read(file));
  const banks = await pal(`${DIR}/kanto_dex_bgpals.pal`);
  const tiles = sliceTiles(await png(`${DIR}/kanto_dex_bgtiles.png`));
  let written = 0;
  const write = async (name: string, rgba: RgbaImage) => {
    await writeFileAtomic(path.join(OUT, name), await encodePng(rgba));
    written++;
  };
  const render = (map: Uint8Array, palettes: (slot: number) => Palette | undefined, widthTiles = 32, heightTiles = 32) => renderTilemap({ tiles, tilemap: map, widthTiles, heightTiles, palettes });
  const tilemap = (cells: (x: number, y: number) => number | undefined) => {
    const map = new Uint8Array(32 * 32 * 2);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const entry = cells(x, y);
        if (entry === undefined) continue;
        map[(y * 32 + x) * 2] = entry & 0xff;
        map[(y * 32 + x) * 2 + 1] = entry >> 8;
      }
    }
    return map;
  };
  const screen = (map: Uint8Array) => fillBackdrop(crop(render(map, (slot) => banks[slot]), 0, 0, 240, 160), banks[0]![0]!);

  await write("list-bg.png", screen(tilemap(() => 0x00e)));
  // DexScreen_DexPageZoomEffectFrame(3, 6) com numMonsOnPage = 1: largura 28, altura 14, left 0, top 2, divY 11
  const H = 0x400;
  const [left, top, width, height] = [0, 2, 28, 14];
  const divY = top + 1 + (Math.floor(height / 2) + 1);
  await write(
    "page-bg.png",
    screen(
      tilemap((x, y) => {
        const right = left + 1 + width;
        const bottom = top + 1 + height;
        if (y < top || y > bottom || x < left || x > right) return 0x00e;
        if (y === top) return x === left ? 4 : x === right ? 4 | H : 5;
        if (y === bottom) return x === left ? 10 : x === right ? 10 | H : 11;
        const edge = y < divY ? 6 : y === divY ? 7 : 9;
        if (x === left) return edge;
        if (x === right) return edge | H;
        return y < divY ? 1 : y === divY ? 8 : 2;
      }),
    ),
  );

  // a janela redonda dos habitats: page_icon_tilemap.bin (8x8) na paleta 5
  const icon = await source.readBinary(`${DIR}/page_icon_tilemap.bin`);
  const iconMap = tilemap((x, y) => (x < 8 && y < 8 ? ((icon[(y * 8 + x) * 2]! | (icon[(y * 8 + x) * 2 + 1]! << 8)) & 0x0fff) | (5 << 12) : undefined));
  await write("circle.png", crop(render(iconMap, (slot) => banks[slot]), 0, 0, 64, 64));
  const selected = banks[5]!.slice();
  selected[2] = rgb5(30, 16, 13);
  selected[8] = rgb5(29, 21, 18);
  await write("circle-selected.png", crop(render(iconMap, (slot) => (slot === 5 ? selected : banks[slot])), 0, 0, 64, 64));

  await write("mini-page.png", renderSprite(await png(`${DIR}/mini_page.png`), banks[0]));
  await write("caught-marker.png", renderSprite(await png(`${DIR}/caught_marker.png`), banks[0]));
  const caughtPal = (await pal("graphics/interface/dex_caught_pokeball.pal"))[0]!;
  await write("caught-ball.png", renderSprite(await png("graphics/interface/menu_info.png"), caughtPal, { x: 0, y: 0, width: 12, height: 12 }));
  for (const name of CAT_ICONS) {
    const image = await png(`${DIR}/cat_icon_${name}.png`);
    const palette = (await pal(`${DIR}/cat_icon_${name}.pal`).catch(() => [image.palette]))[0]!;
    await write(`cat-${name.replace(/_/g, "-")}.png`, renderSprite(image, palette));
  }

  const arrowPal = (await pal("graphics/interface/red_arrow.pal"))[0]!;
  const arrows = await png("graphics/interface/red_arrow_other.png");
  await write("arrows.png", renderSprite(arrows, arrowPal));
  await write("outline.png", renderSprite(await png("graphics/interface/selector_outline.png"), arrowPal));

  const keypad = await png("graphics/fonts/keypad_icons.png");
  for (const [name, key] of Object.entries(KEYPAD)) {
    await write(`keypad-${name}.png`, renderSprite(keypad, banks[15], { x: (key.tile % 16) * 8, y: Math.floor(key.tile / 16) * 8, width: key.width, height: 12 }));
  }

  const species = JSON.parse(await readFile(path.join(paths.gen3Data, "species.json"), "utf8")) as { dex: number; name: string }[];
  const dexOf = new Map(species.map((entry) => [entry.name, entry.dex]));
  const toDex = (constant: string) => dexOf.get(constant.toLowerCase().replace(/_/g, "-"));

  // pegadas: [SPECIES_X] = gMonFootprint_X (footprint_table.h) -> INCBIN do footprint.1bpp (data/graphics/pokemon.h);
  // a ordem interna de Hoenn não é a nacional, então cada uma vai para a linha do seu número nacional
  const table = await source.read("src/data/pokemon_graphics/footprint_table.h");
  const incbins = await source.read("src/data/graphics/pokemon.h");
  const files = new Map([...incbins.matchAll(/(gMonFootprint_\w+)\[\]\s*=\s*INCBIN_U8\("([^"]+)\.1bpp"\)/g)].map((m) => [m[1]!, m[2]! + ".png"]));
  const order = [...table.matchAll(/\[SPECIES_(\w+)\]\s*=\s*(gMonFootprint_\w+)/g)].flatMap((m) => {
    const dex = toDex(m[1]!);
    return dex && dex <= NATIONAL_DEX_COUNT ? [{ dex, footprint: m[2]! }] : [];
  });
  if (new Set(order.map((entry) => entry.dex)).size !== NATIONAL_DEX_COUNT) throw new Error(`Pegadas: ${order.length} de ${NATIONAL_DEX_COUNT}`);
  const sheet = new Uint8Array(16 * 16 * NATIONAL_DEX_COUNT * 4);
  for (const { dex, footprint } of order) {
    const i = dex - 1;
    const file = files.get(footprint);
    if (!file) throw new Error(`Pegada sem arquivo: ${footprint}`);
    const foot = await png(file);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (foot.indices[y * foot.width + x]) sheet.set([...banks[0]![1]!, 255], ((i * 16 + y) * 16 + x) * 4);
  }
  await write("footprints.png", { width: 16, height: 16 * NATIONAL_DEX_COUNT, data: sheet });

  await writeFileAtomic(path.join(OUT, "colors.json"), JSON.stringify({ window: banks[0], bar: banks[15] }) + "\n");

  const orders = await source.read("src/data/pokemon/pokedex_orders.h");
  const typeBlock = orders.slice(orders.indexOf("gPokedexOrder_Type[]"));
  const typeOrder = [...typeBlock.slice(0, typeBlock.indexOf("};")).matchAll(/SPECIES_(\w+)/g)].map((m) => toDex(m[1]!)).filter((dex): dex is number => dex !== undefined);
  const categories = await source.read("src/data/pokemon/pokedex_categories.h");
  const pageSpecies = new Map([...categories.matchAll(/sDexCategory_(\w+?)_Page(\d+)\[\]\s*=\s*\{([^}]*)\}/g)].map((m) => [`${m[1]}_Page${m[2]}`, [...m[3]!.matchAll(/SPECIES_(\w+)/g)].map((s) => toDex(s[1]!) ?? 0)]));
  const list = categories.slice(categories.indexOf("gDexCategories[]"));
  const habitats = [...list.matchAll(/DEX_CATEGORY\((\w+)\)/g)].map((m) => {
    const block = categories.slice(categories.indexOf(`sDexCategory_${m[1]}[]`));
    const pages = [...block.slice(0, block.indexOf("};")).matchAll(/DEX_CATEGORY\((\w+)\)/g)].map((p) => pageSpecies.get(p[1]!) ?? []);
    return { key: m[1]!.replace(/Pkmn$/, "").replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase(), pages };
  });
  await writeFileAtomic(path.join(paths.generatedData, "pokedex.json"), JSON.stringify({ typeOrder, habitats }) + "\n");
  console.log(`Pokédex: ${written} imagens -> assets/pokedex`);
  return written;
}
