import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { encodePng } from "../battle/assetWriter.js";
import { crop, decodeIndexedPng, parseJascPalette, renderSprite, renderTilemap, sliceTiles, tilesToImage, type RgbaImage } from "../battle/gba.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { DecompSource } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";

/**
 * O mapa da região do Emerald (src/region_map.c, graphics/pokenav/region_map), em assets/hoenn/region-map:
 * - map.png: o BG2 (map.png em 8bpp com map.bin de 64x64 e a paleta map.pal na posição 7), sem zoom;
 * - frame.png: o BG1 do mapa do Fly (frame.png com frame.bin);
 * - cursor.png, player-male.png, player-female.png e fly-*.png (sFlyDestIcon_Anims: a cidade visitada e a não visitada em
 *   8x8, 16x8 e 8x16, e o contorno vermelho da Battle Frontier);
 * - window.png: a moldura das janelas (LoadUserWindowBorderGfx com a moldura 1 das opções).
 * E data/generated/hoenn/region-map.json: as seções (region_map_sections.json) e sRegionMap_MapSectionLayout.
 */
const DIR = "graphics/pokenav/region_map";
const OUT = path.join(paths.assets, "hoenn", "region-map");
const MAP_WIDTH = 28;
const MAP_HEIGHT = 15;
/** BG_PLTT_ID(7): onde o jogo carrega a map.pal. */
const MAP_PALETTE_START = 7 * 16;
const FLY_ICONS = [
  { name: "visited-8x8", start: 0, columns: 1, tiles: 1 },
  { name: "visited-16x8", start: 1, columns: 2, tiles: 2 },
  { name: "visited-8x16", start: 3, columns: 1, tiles: 2 },
  { name: "not-visited-8x8", start: 5, columns: 1, tiles: 1 },
  { name: "not-visited-16x8", start: 6, columns: 2, tiles: 2 },
  { name: "not-visited-8x16", start: 8, columns: 1, tiles: 2 },
  { name: "frontier", start: 10, columns: 2, tiles: 4 },
];

export async function scrapeHoennRegionMap(): Promise<number> {
  const source = await DecompSource.open("pokeemerald", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokeemerald);
  const png = async (file: string) => decodeIndexedPng(await source.readBinary(file));
  let written = 0;
  const write = async (name: string, rgba: RgbaImage) => {
    await writeFileAtomic(path.join(OUT, name), await encodePng(rgba));
    written++;
  };

  const colors = parseJascPalette(await source.read(DIR + "/map.pal")).flat();
  const mapSheet = await png(DIR + "/map.png");
  const tilemap = await source.readBinary(DIR + "/map.bin");
  const map: RgbaImage = { width: 240, height: 160, data: new Uint8Array(240 * 160 * 4) };
  for (let y = 0; y < 160; y++) {
    for (let x = 0; x < 240; x++) {
      const tile = tilemap[(y >> 3) * 64 + (x >> 3)]!;
      const columns = mapSheet.width / 8;
      const index = mapSheet.indices[(Math.floor(tile / columns) * 8 + (y & 7)) * mapSheet.width + (tile % columns) * 8 + (x & 7)]!;
      const color = index < MAP_PALETTE_START ? [0, 0, 0] : colors[index - MAP_PALETTE_START]!;
      map.data.set([color[0]!, color[1]!, color[2]!, 255], (y * 240 + x) * 4);
    }
  }
  await write("map.png", map);

  const frame = await png(DIR + "/frame.png");
  const frameMap = new Uint8Array(32 * 32 * 2);
  frameMap.set(await source.readBinary(DIR + "/frame.bin"));
  await write("frame.png", crop(renderTilemap({ tiles: sliceTiles(frame), tilemap: frameMap, widthTiles: 32, heightTiles: 32, palettes: () => frame.palette }), 0, 0, 240, 160));

  await write("cursor.png", renderSprite(await png(DIR + "/cursor_small.png"), parseJascPalette(await source.read(DIR + "/cursor.pal"))[0], { x: 0, y: 0, width: 16, height: 16 }));
  await write("player-male.png", renderSprite(await png(DIR + "/brendan_icon.png")));
  await write("player-female.png", renderSprite(await png(DIR + "/may_icon.png")));
  const icons = await png(DIR + "/fly_target_icons.png");
  const iconTiles = sliceTiles(icons);
  for (const icon of FLY_ICONS) await write("fly-" + icon.name + ".png", renderSprite(tilesToImage(iconTiles, Array.from({ length: icon.tiles }, (_, i) => icon.start + i), icon.columns), icons.palette));
  await write("window.png", renderSprite(await png("graphics/text_window/1.png")));

  const sections = (JSON.parse(await source.read("src/data/region_map/region_map_sections.json")) as { map_sections: { id: string; name?: string; x?: number; y?: number; width?: number; height?: number }[] }).map_sections;
  const ids = [...(await source.read("src/data/region_map/region_map_layout.h")).matchAll(/MAPSEC_\w+/g)].map((match) => match[0]);
  if (ids.length !== MAP_WIDTH * MAP_HEIGHT) throw new Error("region_map_layout.h: " + ids.length + " seções");
  await writeFileAtomic(
    path.join(paths.generatedData, "hoenn", "region-map.json"),
    JSON.stringify({
      sections: sections.map((entry, index) => ({ id: entry.id, value: index, name: (entry.name ?? "").replace(/[{}]/g, ""), x: entry.x ?? 0, y: entry.y ?? 0, width: entry.width ?? 1, height: entry.height ?? 1 })),
      layout: Array.from({ length: MAP_HEIGHT }, (_, y) => ids.slice(y * MAP_WIDTH, (y + 1) * MAP_WIDTH)),
    }) + "\n",
  );
  console.log("Mapa de Hoenn: " + written + " imagens -> assets/hoenn/region-map");
  return written;
}
