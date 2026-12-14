import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { decodeIndexedPng, parseJascPalette, screenEntry, sliceTiles, type Rgb } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Tela de evolução do FRLG (src/evolution_scene.c e src/evolution_graphics.c do pokefirered):
 * - fundo animado (StartBgAnimation): bg.png com bg.bin no BG1 e bg2.bin no BG2, os dois na paleta 10, que passa
 *   pelas cores de transition.pal (sBgAnim_Pal) seguindo sBgAnim_PalIndexes;
 * - brilho (sparkle.png, 8x8, paleta do próprio PNG = sparkle.gbapal).
 * As camadas são gravadas como índices de cor (0 = transparente), já com os flips dos tilemaps aplicados. BG1 e BG2
 * usam o mesmo charbase (sBattleBgTemplates), então bg2.bin aponta para os mesmos tiles.
 */
export interface EvolutionSceneAssets {
  source: { repo: "pokefirered"; commit: string };
  /** 256x256 índices (base64) */
  bg1: string;
  bg2: string;
  /** cores de transition.pal (sBgAnim_Pal) */
  transition: Rgb[];
  sparkle: { size: number; indices: string; palette: Rgb[] };
}

const DIR = "graphics/evolution_scene";

function layer(tiles: Uint8Array[], tilemap: Uint8Array): Uint8Array {
  const out = new Uint8Array(256 * 256);
  for (let ty = 0; ty < 32; ty++) {
    for (let tx = 0; tx < 32; tx++) {
      const entry = screenEntry(tilemap, 32, tx, ty);
      const tile = tiles[entry & 0x3ff];
      if (!tile) continue;
      // linhas 20-31 (fora da tela): tile 0 vazio na paleta 0
      if (entry >> 12 !== 10) {
        if (tile.some((index) => index !== 0)) throw new Error("Tile do fundo da evolução fora da paleta 10");
        continue;
      }
      const hflip = (entry & 0x400) !== 0;
      const vflip = (entry & 0x800) !== 0;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out[(ty * 8 + y) * 256 + tx * 8 + x] = tile[(vflip ? 7 - y : y) * 8 + (hflip ? 7 - x : x)]!;
    }
  }
  return out;
}

export async function scrapeEvolutionAssets(): Promise<EvolutionSceneAssets> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const tiles = sliceTiles(decodeIndexedPng(await source.readBinary(`${DIR}/bg.png`)));
  const sparkle = decodeIndexedPng(await source.readBinary(`${DIR}/sparkle.png`));
  const assets: EvolutionSceneAssets = {
    source: { repo: "pokefirered", commit: source.commit },
    bg1: Buffer.from(layer(tiles, await source.readBinary(`${DIR}/bg.bin`))).toString("base64"),
    bg2: Buffer.from(layer(tiles, await source.readBinary(`${DIR}/bg2.bin`))).toString("base64"),
    transition: parseJascPalette(await source.read(`${DIR}/transition.pal`)).flat(),
    sparkle: { size: sparkle.width, indices: Buffer.from(sparkle.indices.map((i) => i & 0xf)).toString("base64"), palette: sparkle.palette.slice(0, 16) },
  };
  const target = path.join(paths.assets, "evolution", "scene.json");
  await writeFileAtomic(target, JSON.stringify(assets));
  console.log("Tela de evolução -> " + path.relative(paths.root, target));
  return assets;
}
