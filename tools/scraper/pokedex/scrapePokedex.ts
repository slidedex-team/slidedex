import { readFile } from "node:fs/promises";
import pLimit from "p-limit";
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
 * A página ÁREA (DexScreen_DrawMonAreaPage):
 * - area-bg.png: o fundo da lista com a moldura 28x14 em 0,2 (tiles 4, 5, 6 e 1, sem a divisória);
 * - size-frame.png: a caixa do tamanho no BG0 (tiles 29, 30 e 31, 10x6 em 1,9), por cima das silhuetas;
 * - area-map-*.png: map_kanto.png e as ilhas (map_one_island.png...) na paleta 0;
 * - area-unknown.png: a elipse larga (blit_wide_ellipse.png) do "AREA UNKNOWN";
 * - area-marker-0..6.png: as formas dos marcadores (area_markers/marker_*.png, o desenho da janela de objeto) e
 *   area-fill.png: o tile 0x00F que o BG1 mostra dentro deles (CreatePokedexAreaMarkers).
 * - cries/NNN.wav: o grito de cada espécie (gCryTable de sound/cry_tables.inc -> sound/direct_sound_samples/cries/*.wav).
 * E em data/generated/pokedex.json (número nacional): gPokedexOrder_Type (pokedex_orders.h), as páginas de cada
 * habitat (gDexCategories de pokedex_categories.h, até 4 por página), o pokemonScale/pokemonOffset/trainerScale/
 * trainerOffset de gPokedexEntries, sAreaMarkers (pokedex_area_markers.c) e as tabelas MAPSEC -> DEX_AREA de
 * wild_pokemon_area.c (sDexAreas_Kanto e sDexAreas_Sevii1..7).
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

  // a página ÁREA: moldura no BG3 (sem divisória), caixa do tamanho no BG0, mapas, elipse e marcadores
  await write(
    "area-bg.png",
    screen(
      tilemap((x, y) => {
        const [right, bottom] = [29, 17];
        if (y < 2 || y > bottom || x > right) return 0x00e;
        const flip = (x === right ? H : 0) | (y === bottom ? 0x800 : 0);
        if (y === 2 || y === bottom) return (x === 0 || x === right ? 4 : 5) | flip;
        return x === 0 || x === right ? 6 | flip : 1;
      }),
    ),
  );
  await write(
    "size-frame.png",
    crop(
      render(
        tilemap((x, y) => {
          const [left, top, right, bottom] = [1, 9, 12, 16];
          if (x < left || x > right || y < top || y > bottom) return undefined;
          const flip = (x === right ? H : 0) | (y === bottom ? 0x800 : 0);
          if (y === top || y === bottom) return (x === left || x === right ? 29 : 30) | flip;
          return x === left || x === right ? 31 | flip : undefined;
        }),
        (slot) => banks[slot],
      ),
      0,
      0,
      240,
      160,
    ),
  );
  for (const island of ["kanto", "one_island", "two_island", "three_island", "four_island", "five_island", "six_island", "seven_island"]) {
    await write(`area-map-${island.replace(/_/g, "-")}.png`, renderSprite(await png(`${DIR}/map_${island}.png`), banks[0]));
  }
  await write("area-unknown.png", renderSprite(await png(`${DIR}/blit_wide_ellipse.png`), banks[0]));
  const markerPal = (await pal(`${DIR}/area_markers/marker.pal`))[0]!;
  for (let i = 0; i <= 6; i++) await write(`area-marker-${i}.png`, renderSprite(await png(`${DIR}/area_markers/marker_${i}.png`), markerPal));
  await write("area-fill.png", crop(render(tilemap((x, y) => (x === 0 && y === 0 ? 0x00f : undefined)), (slot) => banks[slot]), 0, 0, 8, 8));
  const silhouette = (await pal(`${DIR}/silhouette_sprite_pal.pal`))[0]![1]!;

  await writeFileAtomic(path.join(OUT, "colors.json"), JSON.stringify({ window: banks[0], bar: banks[15], silhouette }) + "\n");

  const orders = await source.read("src/data/pokemon/pokedex_orders.h");
  const typeBlock = orders.slice(orders.indexOf("gPokedexOrder_Type[]"));
  const typeOrder = [...typeBlock.slice(0, typeBlock.indexOf("};")).matchAll(/SPECIES_(\w+)/g)].map((m) => toDex(m[1]!)).filter((dex): dex is number => dex !== undefined);
  // gPokedexOrder_Weight e gPokedexOrder_Height: os empates ficam na ordem da tabela do jogo, não na do número
  const dexOrder = (name: string) => {
    const block = orders.slice(orders.indexOf(`${name}[]`));
    const list = [...block.slice(0, block.indexOf("};")).matchAll(/NATIONAL_DEX_(\w+)/g)].map((m) => toDex(m[1]!)).filter((dex): dex is number => dex !== undefined && dex <= NATIONAL_DEX_COUNT);
    if (new Set(list).size !== NATIONAL_DEX_COUNT) throw new Error(`${name}: ${list.length} de ${NATIONAL_DEX_COUNT}`);
    return list;
  };
  const weightOrder = dexOrder("gPokedexOrder_Weight");
  const heightOrder = dexOrder("gPokedexOrder_Height");
  const categories = await source.read("src/data/pokemon/pokedex_categories.h");
  const pageSpecies = new Map([...categories.matchAll(/sDexCategory_(\w+?)_Page(\d+)\[\]\s*=\s*\{([^}]*)\}/g)].map((m) => [`${m[1]}_Page${m[2]}`, [...m[3]!.matchAll(/SPECIES_(\w+)/g)].map((s) => toDex(s[1]!) ?? 0)]));
  const list = categories.slice(categories.indexOf("gDexCategories[]"));
  const habitats = [...list.matchAll(/DEX_CATEGORY\((\w+)\)/g)].map((m) => {
    const block = categories.slice(categories.indexOf(`sDexCategory_${m[1]}[]`));
    const pages = [...block.slice(0, block.indexOf("};")).matchAll(/DEX_CATEGORY\((\w+)\)/g)].map((p) => pageSpecies.get(p[1]!) ?? []);
    return { key: m[1]!.replace(/Pkmn$/, "").replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase(), pages };
  });
  // gPokedexEntries: [pokemonScale, pokemonOffset, trainerScale, trainerOffset] pelo número nacional
  const entries = await source.read("src/data/pokemon/pokedex_entries.h");
  const sizes: Record<number, [number, number, number, number]> = {};
  for (const m of entries.matchAll(/\[NATIONAL_DEX_(\w+)\]\s*=\s*\{([^}]*)\}/g)) {
    const dex = toDex(m[1]!);
    const field = (name: string) => Number(new RegExp(`\\.${name}\\s*=\\s*(-?\\d+)`).exec(m[2]!)?.[1] ?? 0);
    if (dex) sizes[dex] = [field("pokemonScale"), field("pokemonOffset"), field("trainerScale"), field("trainerOffset")];
  }
  if (Object.keys(sizes).length !== NATIONAL_DEX_COUNT) throw new Error(`Tamanhos: ${Object.keys(sizes).length} de ${NATIONAL_DEX_COUNT}`);
  // sAreaMarkers: [forma (MARKER_*), x, y] e as tabelas MAPSEC -> DEX_AREA de wild_pokemon_area.c
  const shapes = ["MARKER_CIRCULAR", "MARKER_SMALL_H", "MARKER_SMALL_V", "MARKER_MED_H", "MARKER_MED_V", "MARKER_LARGE_H", "MARKER_LARGE_V"];
  const markersC = await source.read("src/pokedex_area_markers.c");
  const areaMarkers: Record<string, [number, number, number]> = {};
  for (const m of markersC.matchAll(/\[(DEX_AREA_\w+)\]\s*=\s*\{\s*(MARKER_\w+),\s*(-?\d+),\s*(-?\d+)\s*\}/g)) areaMarkers[m[1]!] = [shapes.indexOf(m[2]!), Number(m[3]), Number(m[4])];
  const wildArea = await source.read("src/wild_pokemon_area.c");
  const areaTable = (name: string) => {
    const block = wildArea.slice(wildArea.indexOf(`${name}[][2]`));
    return [...block.slice(0, block.indexOf("};")).matchAll(/\{\s*(MAPSEC_\w+),\s*(DEX_AREA_\w+)\s*\}/g)].map((m) => [m[1]!, m[2]!] as [string, string]);
  };
  const dexAreas = { kanto: areaTable("sDexAreas_Kanto"), sevii: [1, 2, 3, 4, 5, 6, 7].map((n) => areaTable(`sDexAreas_Sevii${n}`)) };
  if (Object.keys(areaMarkers).length < 70 || dexAreas.kanto.length < 50) throw new Error("Marcadores de área incompletos");
  await writeFileAtomic(path.join(paths.generatedData, "pokedex.json"), JSON.stringify({ typeOrder, weightOrder, heightOrder, habitats, sizes, areaMarkers, dexAreas }) + "\n");

  // gCryTable (cry_tables.inc, pela ordem de SpeciesToCryId) -> Cry_X (direct_sound_data.inc) -> o .wav do decomp,
  // cuja espécie é o nome do arquivo (cries/mr_mime.bin = Mr. Mime)
  const cryTable = await source.read("sound/cry_tables.inc");
  const forward = cryTable.slice(0, cryTable.indexOf("gCryTable_Reverse"));
  const labels = [...forward.matchAll(/cry\s+(Cry_\w+)/g)].map((m) => m[1]!);
  const soundData = await source.read("sound/direct_sound_data.inc");
  const cryFiles = new Map([...soundData.matchAll(/(Cry_\w+)::\s*\.incbin\s+"([^"]+)\.bin"/g)].map((m) => [m[1]!, m[2]! + ".wav"]));
  const cries = [
    ...new Map(
      labels.flatMap((label) => {
        const file = cryFiles.get(label);
        const dex = file ? toDex(path.posix.basename(file, ".wav")) : undefined;
        return dex && file && dex <= NATIONAL_DEX_COUNT ? [[dex, { dex, file }] as const] : [];
      }),
    ).values(),
  ];
  if (new Set(cries.map((cry) => cry.dex)).size !== NATIONAL_DEX_COUNT) throw new Error(`Gritos: ${cries.length} de ${NATIONAL_DEX_COUNT}`);
  const limit = pLimit(8);
  await Promise.all(cries.map((cry) => limit(async () => writeFileAtomic(path.join(OUT, "cries", String(cry.dex).padStart(3, "0") + ".wav"), await source.readBinary(cry.file)))));
  written += cries.length;
  console.log(`Pokédex: ${written} imagens -> assets/pokedex`);
  return written;
}
