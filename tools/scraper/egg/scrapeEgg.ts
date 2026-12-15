import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { composite, crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderTilemap, sliceTiles, type Palette, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Ovo (graphics/pokemon/egg): a foto (front.png com normal.pal), o ícone da equipe e do PC (icon.png, gMonIconPaletteIndices
 * [SPECIES_EGG] = 1) e as peças da cena de chocar (graphics/misc/egg_hatch.png e egg_shard.png, com a paleta do ovo).
 */
export async function scrapeEggAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const eggPalette = parseJascPalette(await source.read("graphics/pokemon/egg/normal.pal"))[0]!;
  const iconPalette = parseJascPalette(await source.read("graphics/pokemon/icon_palettes/icon_palette_1.pal"))[0]!;
  const files: [string, string, Palette][] = [
    ["graphics/pokemon/egg/front.png", "egg/front.png", eggPalette],
    ["graphics/pokemon/egg/icon.png", "egg/icon.png", iconPalette],
    ["graphics/misc/egg_hatch.png", "egg/hatch.png", eggPalette],
    ["graphics/misc/egg_shard.png", "egg/shard.png", eggPalette],
  ];
  for (const [from, to, palette] of files) {
    const image = decodeIndexedPng(await source.readBinary(from));
    const rgba: RgbaImage = { width: image.width, height: image.height, data: new Uint8Array(image.width * image.height * 4) };
    for (let i = 0; i < image.indices.length; i++) {
      const index = image.indices[i]! & 0xf;
      if (index === 0) continue;
      const color = palette[index]!;
      rgba.data.set([color[0], color[1], color[2], 255], i * 4);
    }
    await writeFileAtomic(path.join(paths.assets, to), await encodePng(rgba));
    console.log(to + ": " + image.width + "x" + image.height);
  }

  // CB2_EggHatch_0: BG1 = gTradeGba_Gfx com gTradeGba2_Pal nos bancos 1+ e gTradeOrHatchMonShadowTilemap (64x32);
  // BG0 = a caixa de texto da batalha (gBattleInterface_Textbox_*, só o banco 0 da paleta), por cima.
  const textboxPalette = parseJascPalette(await source.read("graphics/battle_interface/textbox1.pal"))[0]!;
  const tradePalettes = parseJascPalette(await source.read("graphics/trade/gba_pal2.pal"));
  const bg1 = renderTilemap({
    tiles: sliceTiles(decodeIndexedPng(await source.readBinary("graphics/trade/gba.png"))),
    tilemap: await source.readBinary("graphics/trade/shadow_map.bin"),
    widthTiles: 64,
    heightTiles: 32,
    palettes: (slot) => (slot === 0 ? textboxPalette : tradePalettes[slot - 1]),
  });
  const bg0 = renderTilemap({
    tiles: sliceTiles(decodeIndexedPng(await source.readBinary("graphics/battle_interface/textbox.png"))),
    tilemap: await source.readBinary("graphics/battle_interface/textbox.bin"),
    widthTiles: 32,
    heightTiles: 32,
    palettes: (slot) => (slot === 0 ? textboxPalette : tradePalettes[slot - 1]),
  });
  const screen = composite(fillBackdrop(crop(bg1, 0, 0, 240, 160), textboxPalette[0]!), crop(bg0, 0, 0, 240, 160));
  await writeFileAtomic(path.join(paths.assets, "egg/background.png"), await encodePng(screen));
  // EggHatchPrintMessage: janela preenchida com a cor 15, texto 5 e sombra 6 do banco 0
  const color = (index: number) => textboxPalette[index]!;
  await writeFileAtomic(path.join(paths.assets, "egg/hatch.json"), JSON.stringify({ text: { bg: color(15), fg: color(5), shadow: color(6) } }) + "\n");
  console.log("egg/background.png e egg/hatch.json");
  return files.length + 2;
}
