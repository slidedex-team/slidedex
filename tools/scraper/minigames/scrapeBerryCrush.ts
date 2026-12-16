import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, renderSprite, renderTilemap, sliceTiles, type Palette } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Berry Crush (src/berry_crush.c, ShowGameDisplay): os tiles e as 9 paletas de crusher.png valem para os três BGs — a
 * tampa do esmagador no BG1 (crusher_top.bin, desce com o depth), a boca do pote no BG2 (container_cap.bin) e o fundo no
 * BG3 (bg.bin), onde CopyPlayerNameWindowGfxToBg cola a moldura 10x2 de cada jogador (text_windows.bin, 20 tiles por
 * posição). Os sprites: o miolo do esmagador (crusher_base), os impactos dos apertos, o pó brilhando e os dígitos do
 * cronômetro, cada um com a paleta do próprio png.
 */
const DIR = "graphics/berry_crush/";
const OUT = path.join(paths.assets, "berry-crush");

export async function scrapeBerryCrushAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  let written = 0;
  const write = async (name: string, image: Parameters<typeof encodePng>[0]) => {
    await writeFileAtomic(path.join(OUT, name), await encodePng(image));
    written++;
  };
  const sheet = decodeIndexedPng(await source.readBinary(DIR + "crusher.png"));
  const tiles = sliceTiles(sheet);
  const banks: Palette[] = [];
  for (let i = 0; i < sheet.palette.length; i += 16) banks.push(sheet.palette.slice(i, i + 16));
  const layer = (tilemap: Uint8Array, widthTiles: number, heightTiles: number) =>
    renderTilemap({ tiles, tilemap, widthTiles, heightTiles, palettes: (bank) => banks[bank] ?? banks[0]! });
  const bin = async (name: string) => new Uint8Array(await source.readBinary(DIR + name + ".bin"));

  await write("bg.png", crop(layer(await bin("bg"), 32, 32), 0, 0, 240, 160));
  await write("container-cap.png", crop(layer(await bin("container_cap"), 32, 20), 0, 0, 240, 160));
  const top = await bin("crusher_top");
  await write("crusher-top.png", crop(layer(top, 32, top.length / 64), 0, 0, 240, (top.length / 64) * 8));
  const windows = await bin("text_windows");
  for (let id = 0; id < 5; id++) await write("name-window-" + id + ".png", layer(windows.subarray(id * 40, id * 40 + 40), 10, 2));
  for (const name of ["crusher_base", "impact", "sparkle", "timer_digits"]) {
    await write(name.replace("_", "-") + ".png", renderSprite(decodeIndexedPng(await source.readBinary(DIR + name + ".png"))));
  }
  console.log("Berry Crush: " + written + " imagens -> assets/berry-crush");
  return written;
}
