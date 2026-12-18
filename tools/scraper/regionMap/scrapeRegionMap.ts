import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderSprite, renderTilemap, sliceTiles, type Palette, type Rgb, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * O mapa da região do FireRed (src/region_map.c, graphics/region_map), em assets/region-map:
 * - kanto.png, sevii-123.png, sevii-45.png e sevii-67.png: o BG0 de cada mapa (region_map.png com kanto.bin etc., paleta
 *   region_map.pal), com a Navel Rock e a Birth Island tapadas pelo tile 0x003 como BufferRegionMapBg faz sem
 *   FLAG_WORLD_MAP_NAVEL_ROCK_EXTERIOR/BIRTH_ISLAND_EXTERIOR; sevii-45-navel.png e sevii-67-birth.png sem a tampa;
 *   O botão CANCEL do canto não é desenhado (vira o mar do tile 0x003).
 * - switch.png: o botão de trocar de mapa (WriteSequenceToBgTilemapBuffer 0x0F0/0x100/0x110 em 24,14, paleta 3);
 * - frame.png: o BG1 do Town Map depois da animação de abrir (map_edge.png com map_edge.bin e a barra de cima do passo 11
 *   de Task_MapOpenAnim), com a cor 0 das paletas 0 a 4 trocada pela cor 15 da top_bar.pal (o fundo azul);
 * - fly-bg.png: o BG1 do mapa do Fly (background.png com background.bin);
 * - cursor.png, player-male.png, player-female.png, dungeon-icon.png (2 quadros: não visitado e visitado) e fly-icon.png;
 * - keypad-a.png e keypad-dpad.png ({A_BUTTON} e {DPAD_ANY} na paleta da barra de cima) e colors.json (top_bar.pal).
 * E data/generated/region-map.json: as seções (region_map_sections.json, com o número de cada MAPSEC), os quatro mapas
 * (sRegionMapSections_* com as camadas do mapa e das cavernas), sSeviiMapsecs e o número de cada mapa no grupo
 * (map_groups.json), que GetPlayerPositionOnRegionMap_HandleOverrides compara.
 */
const DIR = "graphics/region_map";
const OUT = path.join(paths.assets, "region-map");
const REGIONS = [
  { key: "kanto", bin: "kanto.bin", layout: "region_map_layout_kanto.h" },
  { key: "sevii-123", bin: "sevii_123.bin", layout: "region_map_layout_sevii_123.h" },
  { key: "sevii-45", bin: "sevii_45.bin", layout: "region_map_layout_sevii_45.h" },
  { key: "sevii-67", bin: "sevii_67.bin", layout: "region_map_layout_sevii_67.h" },
];
const MAP_WIDTH = 22;
const MAP_HEIGHT = 15;

/** RegionMap_DarkenPalette: cada canal de 5 bits vira (((c << 8) / 100) * tint) >> 8. */
function darken(color: Rgb, tint: number): Rgb {
  const channel = (value: number) => ((Math.floor(((value >> 3) << 8) / 100) * tint) >> 8) << 3;
  return [channel(color[0]), channel(color[1]), channel(color[2])];
}

/** Tilemap de 30x20 (como o .bin) num buffer 32x32 do BG, igual a BufferRegionMapBg. */
function screen(bin: Uint8Array): Uint8Array {
  const map = new Uint8Array(32 * 32 * 2);
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 32; x++) {
      const from = x < 30 ? (y * 30 + x) * 2 : 0;
      map[(y * 32 + x) * 2] = bin[from]!;
      map[(y * 32 + x) * 2 + 1] = bin[from + 1]!;
    }
  }
  return map;
}

function put(map: Uint8Array, x: number, y: number, entry: number): void {
  map[(y * 32 + x) * 2] = entry & 0xff;
  map[(y * 32 + x) * 2 + 1] = entry >> 8;
}

export async function scrapeRegionMapAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const png = async (file: string) => decodeIndexedPng(await source.readBinary(file));
  const pal = async (file: string) => parseJascPalette(await source.read(file));
  let written = 0;
  const write = async (name: string, rgba: RgbaImage) => {
    await writeFileAtomic(path.join(OUT, name), await encodePng(rgba));
    written++;
  };

  const topBar = (await pal(`${DIR}/top_bar.pal`))[0]!;
  // LoadRegionMapGfx + TintMapEdgesPalette + Task_MapOpenAnim passo 10: a cor 0 das paletas 0 a 4 é a cor 15 da barra
  const banks: Palette[] = (await pal(`${DIR}/region_map.pal`)).map((bank) => bank.slice());
  banks[2] = banks[2]!.map((color, i) => (i === 15 ? color : darken(color, 95)));
  for (let i = 0; i < 5; i++) banks[i]![0] = topBar[15]!;
  const palettes = (slot: number) => banks[slot];
  const backdrop = topBar[15]!;

  const mapTiles = sliceTiles(await png(`${DIR}/region_map.png`));
  const bg = (tiles: Uint8Array[], map: Uint8Array) => crop(renderTilemap({ tiles, tilemap: map, widthTiles: 32, heightTiles: 32, palettes }), 0, 0, 240, 160);
  for (const region of REGIONS) {
    const map = screen(await source.readBinary(`${DIR}/${region.bin}`));
    // o botão CANCEL do canto (CANCEL_BUTTON_X/Y, tiles 24-26 x 16-18) vira mar: no bot a saída é um botão da mensagem
    for (let y = 16; y <= 18; y++) for (let x = 24; x <= 26; x++) put(map, x, y, 0x003);
    const hide = (x0: number, y0: number, w: number, h: number) => {
      const hidden = map.slice();
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(hidden, x, y, 0x003);
      return hidden;
    };
    if (region.key === "sevii-45") {
      await write("sevii-45-navel.png", bg(mapTiles, map));
      await write("sevii-45.png", bg(mapTiles, hide(13, 11, 3, 2)));
    } else if (region.key === "sevii-67") {
      await write("sevii-67-birth.png", bg(mapTiles, map));
      await write("sevii-67.png", bg(mapTiles, hide(21, 16, 3, 3)));
    } else await write(`${region.key}.png`, bg(mapTiles, map));
  }
  const switchMap = new Uint8Array(32 * 32 * 2);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 3; i++) put(switchMap, 24 + i, 14 + row, (0x0f0 + row * 0x10 + i) | (3 << 12));
  // o tile 0x110 traz embaixo o começo do botão CANCEL (linhas 21 a 23): ali fica o mar do tile 0x003
  const switchButton = crop(bg(mapTiles, switchMap), 24 * 8, 14 * 8, 24, 24);
  const seaMap = new Uint8Array(32 * 32 * 2);
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) put(seaMap, x, y, 0x003);
  const sea = crop(bg(mapTiles, seaMap), 0, 0, 24, 24);
  switchButton.data.set(sea.data.subarray(21 * 24 * 4), 21 * 24 * 4);
  await write("switch.png", switchButton);

  const edge = screen(await source.readBinary(`${DIR}/map_edge.bin`));
  // Task_MapOpenAnim passo 11: a barra de cima na linha 1 (paleta 2)
  put(edge, 0, 1, 0x002 | (2 << 12));
  put(edge, 1, 1, 0x003 | (2 << 12));
  put(edge, 28, 1, 0x03e | (2 << 12));
  put(edge, 29, 1, 0x03f | (2 << 12));
  for (let x = 2; x < 28; x++) put(edge, x, 1, 0x03d | (2 << 12));
  await write("frame.png", fillBackdrop(bg(sliceTiles(await png(`${DIR}/map_edge.png`)), edge), backdrop));
  await write("fly-bg.png", fillBackdrop(bg(sliceTiles(await png(`${DIR}/background.png`)), screen(await source.readBinary(`${DIR}/background.bin`))), backdrop));

  const sprite = async (file: string, palette: string, region?: { x: number; y: number; width: number; height: number }) => renderSprite(await png(`${DIR}/${file}`), (await pal(`${DIR}/${palette}`))[0], region);
  await write("cursor.png", await sprite("cursor.png", "cursor.pal", { x: 0, y: 0, width: 16, height: 16 }));
  await write("player-male.png", await sprite("player_icon_red.png", "player_icon_red.pal"));
  await write("player-female.png", await sprite("player_icon_leaf.png", "player_icon_leaf.pal"));
  await write("dungeon-icon.png", await sprite("dungeon_icon.png", "misc_icon.pal"));
  await write("fly-icon.png", await sprite("fly_icon.png", "misc_icon.pal", { x: 0, y: 0, width: 16, height: 16 }));
  // sKeypadIcons (text.c): {A_BUTTON} no tile 0x0 e {DPAD_ANY} (CHAR_DPAD_NONE) no 0x22, 8x12, na paleta 12 (top_bar)
  const keypad = await png("graphics/fonts/keypad_icons.png");
  const key = (tile: number) => renderSprite(keypad, topBar, { x: (tile % 16) * 8, y: Math.floor(tile / 16) * 8, width: 8, height: 12 });
  await write("keypad-a.png", key(0x0));
  await write("keypad-dpad.png", key(0x22));
  await writeFileAtomic(path.join(OUT, "colors.json"), JSON.stringify({ topBar }) + "\n");

  const sections = (JSON.parse(await source.read("src/data/region_map/region_map_sections.json")) as { map_sections: { id: string; name?: string; x?: number; y?: number; width?: number; height?: number }[] }).map_sections;
  const layouts: Record<string, { map: string[][]; dungeon: string[][] }> = {};
  for (const region of REGIONS) {
    const text = await source.read(`src/data/region_map/${region.layout}`);
    const ids = [...text.matchAll(/MAPSEC_\w+/g)].map((m) => m[0]);
    if (ids.length !== 2 * MAP_WIDTH * MAP_HEIGHT) throw new Error(`${region.layout}: ${ids.length} seções`);
    const rows = (start: number) => Array.from({ length: MAP_HEIGHT }, (_, y) => ids.slice(start + y * MAP_WIDTH, start + (y + 1) * MAP_WIDTH));
    layouts[region.key] = { map: rows(0), dungeon: rows(MAP_WIDTH * MAP_HEIGHT) };
  }
  const regionMapC = await source.read("src/region_map.c");
  const seviiBlock = regionMapC.slice(regionMapC.indexOf("sSeviiMapsecs[3][30]"));
  const sevii = [...seviiBlock.slice(0, seviiBlock.indexOf("};")).matchAll(/\[REGIONMAP_SEVII\w+ - 1\]\s*=\s*\{([^}]*)\}/g)].map((m) => [...m[1]!.matchAll(/MAPSEC_\w+/g)].map((s) => s[0]).filter((id) => id !== "MAPSEC_NONE"));
  const groups = JSON.parse(await source.read("data/maps/map_groups.json")) as Record<string, string[]> & { group_order: string[] };
  const overworld = JSON.parse(await readFile(path.join(paths.generatedData, "overworld.json"), "utf8")) as { maps: Record<string, { name: string }> };
  const idByName = new Map(Object.entries(overworld.maps).map(([id, map]) => [map.name, id]));
  const mapNums: Record<string, number> = {};
  for (const group of groups.group_order) groups[group]!.forEach((name, num) => {
    const id = idByName.get(name);
    if (id) mapNums[id] = num;
  });
  await writeFileAtomic(
    path.join(paths.generatedData, "region-map.json"),
    JSON.stringify({ sections: sections.map((entry, index) => ({ id: entry.id, value: index, name: entry.name ?? "", x: entry.x ?? 0, y: entry.y ?? 0, width: entry.width ?? 0, height: entry.height ?? 0 })), layouts, sevii, mapNums }) + "\n",
  );
  console.log(`Mapa da região: ${written} imagens -> assets/region-map`);
  return written;
}
