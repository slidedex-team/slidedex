import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { decodeIndexedPng, fillBackdrop, parseJascPalette, renderSprite, renderTilemap, sliceTiles, type Palette, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Mystery Gift (mystery_gift_show_card.c e mystery_gift_show_news.c): os 8 fundos do WONDER CARD (sCardGraphics: o bg2
 * serve aos fundos 2 a 5, cada um com a sua paleta bg2..bg5) e os 8 da WONDER NEWS (sNewsGraphics: as notícias 1 a 5 usam
 * as paletas do cartão). O tilemap (bgN.bin, 30 tiles por linha) vai para o BG com a paleta 1 e tileOffset 8
 * (CopyRectToBgTilemapBufferRect(..., 1, 0x008, 0)); o que fica transparente mostra a cor 0 da paleta 0, que o menu do
 * Mystery Gift carrega com mystery_gift_textbox_border. As setas de rolar da notícia (AddScrollIndicatorArrowPair) são
 * as red_arrow_other com a red_arrow.pal. O fundo do menu do Mystery Gift (menu.png) é o xadrez de
 * MG_DrawCheckerboardPattern com os tiles de mystery_gift_textbox_border.
 */
const OUT = path.join(paths.assets, "mystery-gift");
const CARD = "graphics/wonder_card";
const NEWS = "graphics/wonder_news";
const NUM_WONDER_BGS = 8;

const GFX = [0, 1, 2, 2, 2, 2, 6, 7];
const NEWS_PAL = [NEWS + "/bg0", CARD + "/bg1", CARD + "/bg2", CARD + "/bg3", CARD + "/bg4", CARD + "/bg5", NEWS + "/bg6", NEWS + "/bg7"];

/** Os .bin do cartão e da notícia têm 30 tiles por linha; o renderTilemap lê telas de 32. */
function widen(tilemap: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(32 * 32 * 2);
  for (let y = 0; y < Math.min(height, 32); y++) out.set(tilemap.subarray(y * width * 2, (y + 1) * width * 2), y * 32 * 2);
  return out;
}

export async function scrapeMysteryGiftAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const pal = async (file: string): Promise<Palette> => parseJascPalette(await source.read(file))[0]!;
  const backdrop = decodeIndexedPng(await source.readBinary("graphics/interface/mystery_gift_textbox_border.png")).palette[0]!;
  let written = 0;
  const write = async (name: string, rgba: RgbaImage) => {
    await writeFileAtomic(path.join(OUT, name), await encodePng(rgba));
    written++;
  };
  const screen = async (dir: string, gfx: number, palette: Palette, heightTiles: number) => {
    const tiles = sliceTiles(decodeIndexedPng(await source.readBinary(`${dir}/bg${gfx}.png`)));
    const tilemap = widen(await source.readBinary(`${dir}/bg${gfx}.bin`), 30, heightTiles);
    return fillBackdrop(renderTilemap({ tiles, tilemap, widthTiles: 30, heightTiles, palettes: () => palette }), backdrop);
  };
  for (let bg = 0; bg < NUM_WONDER_BGS; bg++) {
    await write(`card-${bg}.png`, await screen(CARD, GFX[bg]!, await pal(`${CARD}/bg${bg}.pal`), 20));
    await write(`news-${bg}.png`, await screen(NEWS, GFX[bg]!, await pal(NEWS_PAL[bg]! + ".pal"), 24));
  }
  // MG_DrawCheckerboardPattern: BG3 com o tile 3 nas 2 primeiras linhas e os tiles 1 e 2 alternados no resto
  const border = decodeIndexedPng(await source.readBinary("graphics/interface/mystery_gift_textbox_border.png"));
  const borderTiles = sliceTiles(border);
  const menu = { width: 240, height: 160, data: new Uint8Array(240 * 160 * 4) };
  for (let ty = 0; ty < 20; ty++) {
    for (let tx = 0; tx < 30; tx++) {
      const tile = borderTiles[ty < 2 ? 3 : ((ty - 2) & 1) !== (tx & 1) ? 1 : 2]!;
      for (let i = 0; i < 64; i++) {
        const color = border.palette[tile[i]!]!;
        menu.data.set([color[0], color[1], color[2], 255], ((ty * 8 + Math.floor(i / 8)) * 240 + tx * 8 + (i % 8)) * 4);
      }
    }
  }
  await write("menu.png", menu);
  const arrow = decodeIndexedPng(await source.readBinary("graphics/interface/red_arrow_other.png"));
  await write("scroll-arrow.png", renderSprite(arrow, await pal("graphics/interface/red_arrow.pal")));
  console.log(`Mystery Gift: ${written} imagens -> assets/mystery-gift`);
  return written;
}
