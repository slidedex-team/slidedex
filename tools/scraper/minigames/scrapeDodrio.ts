import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, parseJascPalette, renderSprite, renderTilemap, sliceTiles, type Palette, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Dodrio Berry Picking (src/dodrio_berry_picking.c, LoadBgGfx): o céu e a grama no BG_SCENERY (bg.png + bg.bin) e as
 * bordas da árvore nos BG_TREE_LEFT e BG_TREE_RIGHT (tree_border.png com tree_border_left.bin e _right.bin), com a
 * paleta 0 do bg.pal e a 1 do tree_border.pal (sBg_Pal). Os sprites: o Dodrio nas 5 poses (normal e shiny), as
 * Berries (azul, verde, dourada, amassadas e comida), os quadrados da barra de status e a nuvem.
 */
const DIR = "graphics/dodrio_berry_picking/";
const OUT = path.join(paths.assets, "dodrio");

export async function scrapeDodrioAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  let written = 0;
  const write = async (name: string, image: RgbaImage) => {
    await writeFileAtomic(path.join(OUT, name), await encodePng(image));
    written++;
  };
  const palette = async (file: string) => parseJascPalette(await source.read(DIR + file));
  const banks = [...(await palette("bg.pal")).slice(0, 1), ...(await palette("tree_border.pal")).slice(0, 1)];
  const layer = async (png: string, bin: string) => {
    const tiles = sliceTiles(decodeIndexedPng(await source.readBinary(DIR + png)));
    const tilemap = new Uint8Array(await source.readBinary(DIR + bin));
    return renderTilemap({ tiles, tilemap, widthTiles: 32, heightTiles: tilemap.length / 64, palettes: (bank) => banks[bank] ?? banks[0]! });
  };
  // o céu do meio fica transparente: atrás dele vêm a cor 0 da paleta 0 (o fundo do GBA) e as nuvens
  await write("scenery.png", crop(await layer("bg.png", "bg.bin"), 0, 0, 240, 160));
  await write("tree-left.png", await layer("tree_border.png", "tree_border_left.bin"));
  await write("tree-right.png", await layer("tree_border.png", "tree_border_right.bin"));
  const dodrio = decodeIndexedPng(await source.readBinary(DIR + "dodrio.png"));
  await write("dodrio.png", renderSprite(dodrio));
  const [shiny] = await palette("shiny.pal");
  await write("dodrio-shiny.png", renderSprite(dodrio, shiny as Palette));
  for (const name of ["berries", "status", "cloud"]) await write(name + ".png", renderSprite(decodeIndexedPng(await source.readBinary(DIR + name + ".png"))));
  console.log("Dodrio Berry Picking: " + written + " imagens -> assets/dodrio");
  return written;
}
