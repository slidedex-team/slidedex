import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, renderTilemap, sliceTiles, type Palette } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Diploma (src/diploma.c): graphics/diploma/diploma.png com o diploma.bin (64x32 tiles no BG1). A metade esquerda é o
 * diploma da Pokédex de Kanto e a direita (BG1HOFS 0x100, HasAllMons) o da Nacional.
 */
const DIR = "graphics/diploma";
const OUT = path.join(paths.assets, "diploma");

export async function scrapeDiplomaAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const image = decodeIndexedPng(await source.readBinary(`${DIR}/diploma.png`));
  const tiles = sliceTiles(image);
  const banks: Palette[] = [];
  for (let i = 0; i < image.palette.length; i += 16) banks.push(image.palette.slice(i, i + 16));
  const tilemap = await source.readBinary(`${DIR}/diploma.bin`);
  const full = renderTilemap({ tiles, tilemap, widthTiles: 64, heightTiles: 32, palettes: (slot) => banks[slot] });
  await writeFileAtomic(path.join(OUT, "kanto.png"), await encodePng(crop(full, 0, 0, 240, 160)));
  await writeFileAtomic(path.join(OUT, "national.png"), await encodePng(crop(full, 256, 0, 240, 160)));
  console.log(`Diploma: 2 imagens -> assets/diploma (${banks.length} paletas, ${tilemap.byteLength} bytes de tilemap)`);
  return 2;
}
