import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, renderTilemap, sliceTiles } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Moldura da tela de compra do FRLG (BuyMenuDecompressBgGraphics em src/shop.c): gBuyMenuFrame_Tilemap no BG1 com a
 * 1ª paleta do shop_menu (carregada na 11). O resto (mapa, janelas e textos) o renderizador desenha por cima.
 */
const DIR = "graphics/shop_menu";

export async function scrapeShopAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const image = decodeIndexedPng(await source.readBinary(`${DIR}/shop_menu.png`));
  const tiles = sliceTiles(image);
  const palette = image.palette.slice(0, 16);
  const frame = renderTilemap({ tiles, tilemap: await source.readBinary(`${DIR}/shop_tilemap.bin`), widthTiles: 32, heightTiles: 20, palettes: () => palette });
  await writeFileAtomic(path.join(paths.assets, "shop", "frame.png"), await encodePng(crop(frame, 0, 0, 240, 160)));
  console.log("Loja: moldura -> assets/shop/frame.png");
  return 1;
}
