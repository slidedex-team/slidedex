import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { composite, crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderTilemap, sliceTiles, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Tela de troca do FRLG (src/trade.c do pokefirered), em camadas para o renderizador montar:
 * - base.png: BG3 e BG2 (as listras, sTradeStripesBG3Tilemap/BG2Tilemap) com a cor de fundo;
 * - bottom.png: as 3 últimas linhas do BG1 (gTradeMenu_Tilemap), com o botão CANCEL;
 * - party-box.png e moves-box.png: as caixas de cada lado (sTradePartyBoxTilemap e sTradeMovesBoxTilemap, 15x17 tiles);
 * - mon-box.png: a caixinha de nível e gênero (gTradeMenuMonBox_Tilemap, 6x3 tiles);
 * - digits.png: tiles 0x60-0x6A (dezena, o 0x6A é o "10" do nível 100) na linha 0 e 0x70-0x79 (unidade) na linha 1
 *   (PrintLevelAndGender);
 * - gender.png: tiles 0x84 (macho) e 0x85 (fêmea).
 */
const DIR = "graphics/trade";

/** As camadas da tela, iguais nos dois jogos (o Emerald usa em tools/scraper/hoenn/trade.ts). */
export async function tradeImages(source: DecompSource): Promise<Record<string, RgbaImage>> {
  const tiles = sliceTiles(decodeIndexedPng(await source.readBinary(`${DIR}/menu.png`)));
  const palettes = parseJascPalette(await source.read(`${DIR}/menu.pal`));
  const layer = (tilemap: Uint8Array, widthTiles: number, heightTiles: number) => renderTilemap({ tiles, tilemap, widthTiles, heightTiles, palettes: (slot) => palettes[slot] });
  // tilemaps de retângulo (CopyToBgTilemapBufferRect): linhas corridas, sem os blocos de 32x32
  const rect = (tilemap: Uint8Array, widthTiles: number, heightTiles: number) => {
    const full = new Uint8Array(32 * 32 * 2);
    for (let y = 0; y < heightTiles; y++) full.set(tilemap.subarray(y * widthTiles * 2, (y + 1) * widthTiles * 2), y * 64);
    return crop(layer(full, 32, 32), 0, 0, widthTiles * 8, heightTiles * 8);
  };
  const tileStrip = (indices: number[]) => {
    const map = new Uint8Array(32 * 32 * 2);
    indices.forEach((tile, n) => {
      map[n * 2] = tile & 0xff;
      map[n * 2 + 1] = tile >> 8;
    });
    return crop(layer(map, 32, 32), 0, 0, indices.length * 8, 8);
  };
  const stripes = composite(layer(await source.readBinary(`${DIR}/stripes_bg3_map.bin`), 32, 20), layer(await source.readBinary(`${DIR}/stripes_bg2_map.bin`), 32, 20));
  const backdrop = palettes[0]![0]!;
  const menu = layer(await source.readBinary(`${DIR}/menu.bin`), 32, 20);
  const digits = composite(composite({ width: 88, height: 16, data: new Uint8Array(88 * 16 * 4) }, tileStrip([...Array(11).keys()].map((d) => 0x60 + d))), tileStrip([...Array(10).keys()].map((d) => 0x70 + d)), 0, 8);
  return {
    "base.png": crop(fillBackdrop(stripes, [backdrop[0], backdrop[1], backdrop[2]]), 0, 0, 240, 160),
    "bottom.png": crop(menu, 0, 136, 240, 24),
    "party-box.png": rect(await source.readBinary(`${DIR}/party_box_map.bin`), 15, 17),
    "moves-box.png": rect(await source.readBinary(`${DIR}/moves_box_map.bin`), 15, 17),
    "mon-box.png": rect(await source.readBinary(`${DIR}/menu_mon_box.bin`), 6, 3),
    "digits.png": digits,
    "gender.png": tileStrip([0x84, 0x85]),
  };
}

export async function scrapeTradeAssets(): Promise<number> {
  const files = await tradeImages(await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered));
  for (const [name, image] of Object.entries(files)) await writeFileAtomic(path.join(paths.assets, "trade", name), await encodePng(image));
  console.log("Tela de troca: " + Object.keys(files).length + " imagens -> assets/trade");
  return Object.keys(files).length;
}
