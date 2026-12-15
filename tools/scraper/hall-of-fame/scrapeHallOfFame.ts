import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, renderTilemap, sliceTiles, type Palette } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Hall of Fame (hall_of_fame.c DrawHofBackground): o BG1 com o tile 1 nas linhas 0-1 e 14-19 (as faixas) e o BG3 todo
 * com o tile 2, de graphics/hall_of_fame/hall_of_fame.png. Créditos (credits.c): o "THE END"
 * (sCopyrightOrTheEndGfxHeaders[CREDITSCLOSING_THEEND], tilemap 32x32).
 */
const OUT_HOF = path.join(paths.assets, "hall-of-fame");
const OUT_CREDITS = path.join(paths.assets, "credits");

export async function scrapeHallOfFameAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const banksOf = (palette: Palette) => {
    const banks: Palette[] = [];
    for (let i = 0; i < palette.length; i += 16) banks.push(palette.slice(i, i + 16));
    return banks;
  };
  const hof = decodeIndexedPng(await source.readBinary("graphics/hall_of_fame/hall_of_fame.png"));
  const map = new Uint8Array(32 * 32 * 2);
  for (let y = 0; y < 20; y++) for (let x = 0; x < 30; x++) map[(y * 32 + x) * 2] = y < 2 || y >= 14 ? 1 : 2;
  const hofBanks = banksOf(hof.palette);
  await writeFileAtomic(path.join(OUT_HOF, "bg.png"), await encodePng(crop(renderTilemap({ tiles: sliceTiles(hof), tilemap: map, widthTiles: 32, heightTiles: 32, palettes: (slot) => hofBanks[slot] }), 0, 0, 240, 160)));
  let written = 1;
  for (const [name, file] of [["the-end", "the_end"]] as const) {
    const image = decodeIndexedPng(await source.readBinary(`graphics/credits/${file}.png`));
    const banks = banksOf(image.palette);
    const tilemap = await source.readBinary(`graphics/credits/${file}.bin`);
    const width = tilemap.byteLength >= 32 * 32 * 2 ? 32 : 30;
    await writeFileAtomic(path.join(OUT_CREDITS, name + ".png"), await encodePng(crop(renderTilemap({ tiles: sliceTiles(image), tilemap, widthTiles: width, heightTiles: Math.floor(tilemap.byteLength / 2 / width), palettes: (slot) => banks[slot] }), 0, 0, 240, 160)));
    written++;
  }
  console.log(`Hall of Fame e créditos: ${written} imagens -> assets/hall-of-fame, assets/credits`);
  return written;
}
