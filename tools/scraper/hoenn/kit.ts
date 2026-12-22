import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { AssetWriter } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { composite, crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderSprite, renderTilemap, sliceTiles, tilesToImage, type IndexedImage, type Palette, type Rgb, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";

/** Os gráficos do pokeemerald para uma área de assets/hoenn, com o manifesto em data/generated/hoenn/screens/<área>.json. */
export class HoennArea {
  readonly writer: AssetWriter;

  private constructor(
    readonly area: string,
    readonly source: DecompSource,
  ) {
    this.writer = new AssetWriter(path.join(paths.assets, "hoenn", area));
  }

  static async open(area: string): Promise<HoennArea> {
    return new HoennArea(area, await DecompSource.open("pokeemerald", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokeemerald));
  }

  text(file: string): Promise<string> {
    return this.source.read(file);
  }

  bin(file: string): Promise<Uint8Array> {
    return this.source.readBinary(file);
  }

  async png(file: string): Promise<IndexedImage> {
    return decodeIndexedPng(await this.source.readBinary(file));
  }

  async tiles(...files: string[]): Promise<Uint8Array[]> {
    return (await Promise.all(files.map((file) => this.png(file)))).flatMap(sliceTiles);
  }

  /** Os tiles de uma imagem de 8bpp (índices de 0 a 255). */
  async tiles8(file: string): Promise<Uint8Array[]> {
    const { width, height, indices } = await this.png(file);
    const columns = width / 8;
    return Array.from({ length: (columns * height) / 8 }, (_, tile) =>
      Uint8Array.from({ length: 64 }, (_, i) => indices[(Math.floor(tile / columns) * 8 + (i >> 3)) * width + (tile % columns) * 8 + (i & 7)]!),
    );
  }

  /** Os bancos de 16 cores de um .pal ou da paleta de um .png. */
  async pal(file: string): Promise<Palette[]> {
    return file.endsWith(".png") ? banks((await this.png(file)).palette) : parseJascPalette(await this.source.read(file));
  }

  write(name: string, image: RgbaImage): Promise<string> {
    return this.writer.write(name, image);
  }

  async manifest(data: object): Promise<void> {
    await writeFileAtomic(path.join(paths.generatedData, "hoenn", "screens", this.area + ".json"), JSON.stringify(data) + "\n");
    console.log("Hoenn/" + this.area + ": " + this.writer.files.length + " imagens -> assets/hoenn/" + this.area);
  }
}

export function banks(palette: Palette): Palette[] {
  const out: Palette[] = [];
  for (let i = 0; i < palette.length; i += 16) out.push(palette.slice(i, i + 16));
  return out;
}

/** RGB(r, g, b) do jogo (5 bits por canal). */
export const rgb = (r: number, g: number, b: number): Rgb => [(r << 3) | (r >> 2), (g << 3) | (g >> 2), (b << 3) | (b >> 2)];

/** Um retângulo de tilemap com linhas corridas (CopyToBgTilemapBufferRect) num mapa de 32x32. */
export function rectMap(tilemap: Uint8Array, width: number, height: number, left = 0, top = 0, base = new Uint8Array(32 * 32 * 2)): Uint8Array {
  for (let y = 0; y < height; y++) base.set(tilemap.subarray(y * width * 2, (y + 1) * width * 2), ((top + y) * 32 + left) * 2);
  return base;
}

export function put(map: Uint8Array, x: number, y: number, entry: number): void {
  map[(y * 32 + x) * 2] = entry & 0xff;
  map[(y * 32 + x) * 2 + 1] = entry >> 8;
}

export interface LayerOptions {
  widthTiles?: number;
  heightTiles?: number;
  tileOffset?: number;
  /** O pedaço que sai, em pixels (padrão: a tela de 240x160 a partir de 0,0). */
  view?: { x?: number; y?: number; width?: number; height?: number };
}

/** Um BG: os tiles pelo tilemap, com a cor 0 transparente. */
export function layer(tiles: Uint8Array[], tilemap: Uint8Array, palettes: Palette[] | ((slot: number) => Palette | undefined), options: LayerOptions = {}): RgbaImage {
  const widthTiles = options.widthTiles ?? 32;
  const heightTiles = options.heightTiles ?? Math.min(32, Math.floor(tilemap.length / 2 / widthTiles));
  const image = renderTilemap({ tiles, tilemap, widthTiles, heightTiles, palettes: typeof palettes === "function" ? palettes : (slot) => palettes[slot], tileOffset: options.tileOffset ?? 0 });
  const { x = 0, y = 0, width = Math.min(240, image.width - x), height = Math.min(160, image.height - y) } = options.view ?? {};
  return crop(image, x, y, width, height);
}

/** Um sprite em mapeamento 1D: count tiles a partir de first, com columns tiles por linha. */
export function sprite(tiles: Uint8Array[], palette: Palette, first: number, count: number, columns: number): RgbaImage {
  return renderSprite(tilesToImage(tiles, Array.from({ length: count }, (_, i) => first + i), columns), palette);
}

/** Quadros de sprite um embaixo do outro. */
export function sheet(tiles: Uint8Array[], palette: Palette, frames: number[], count: number, columns: number): RgbaImage {
  return renderSprite(tilesToImage(tiles, frames.flatMap((first) => Array.from({ length: count }, (_, i) => first + i)), columns), palette);
}

export { composite, crop, fillBackdrop, renderSprite, sliceTiles, tilesToImage, type IndexedImage, type Palette, type Rgb, type RgbaImage };
