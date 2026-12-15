import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, renderTilemap, sliceTiles, type Palette, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Teachy TV (src/teachy_tv.c): o aparelho (gTeachyTvScreen_Tilemap no BG1), o logo do programa (gTeachyTvTitle_Tilemap
 * no BG2 com a paleta 1), o tile do chiado (0x1F na paleta 3, espelhado ao acaso por TeachyTvBg2AnimController) e o
 * "FIM" (sBg1EndGraphic: tiles 0xD1..0xD8 e 0xE1..0xE8 na paleta 1). Tudo de graphics/teachy_tv/tiles.png com as 4
 * paletas de gTeachyTv_Pal (a cor 0 da paleta 0 vira preto, LoadPalette(&RGB_BLACK)).
 */
const DIR = "graphics/teachy_tv";
const OUT = path.join(paths.assets, "teachy-tv");

export async function scrapeTeachyTvAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const image = decodeIndexedPng(await source.readBinary(`${DIR}/tiles.png`));
  const tiles = sliceTiles(image);
  const banks: Palette[] = [];
  for (let i = 0; i < image.palette.length; i += 16) banks.push(image.palette.slice(i, i + 16));
  let written = 0;
  const write = async (name: string, rgba: RgbaImage) => {
    await writeFileAtomic(path.join(OUT, name), await encodePng(rgba));
    written++;
  };
  const screen = await source.readBinary(`${DIR}/screen.bin`);
  await write("screen.png", crop(renderTilemap({ tiles, tilemap: screen, widthTiles: 32, heightTiles: 32, palettes: (slot) => banks[slot] }), 0, 0, 240, 160));
  const title = new Uint8Array(await source.readBinary(`${DIR}/title.bin`));
  for (let i = 0; i < title.length; i += 2) title[i + 1] = (title[i + 1]! & 0x0f) | 0x10;
  await write("title.png", crop(renderTilemap({ tiles, tilemap: title, widthTiles: 32, heightTiles: 32, palettes: (slot) => banks[slot] }), 0, 0, 240, 160));
  const single = (entries: number[], width: number, palette: number) => {
    const map = new Uint8Array(32 * 32 * 2);
    entries.forEach((tile, i) => {
      const at = ((Math.floor(i / width) * 32) + (i % width)) * 2;
      const entry = tile | (palette << 12);
      map[at] = entry & 0xff;
      map[at + 1] = entry >> 8;
    });
    return crop(renderTilemap({ tiles, tilemap: map, widthTiles: 32, heightTiles: 32, palettes: (slot) => banks[slot] }), 0, 0, width * 8, Math.ceil(entries.length / width) * 8);
  };
  await write("noise.png", single([0x1f], 1, 3));
  await write("end.png", single([0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8], 8, 1));
  // as cores da janela de texto e da lista (paleta 3): fundo 12, letra 1, sombra 3 (texto) e 2 (lista)
  await writeFileAtomic(path.join(OUT, "colors.json"), JSON.stringify({ window: banks[3], black: [0, 0, 0] }) + "\n");
  console.log(`Teachy TV: ${written} imagens -> assets/teachy-tv`);
  return written;
}
