import UPNG from "upng-js";

export type Rgb = [number, number, number];
export type Palette = Rgb[];

export interface IndexedImage {
  width: number;
  height: number;
  indices: Uint8Array;
  palette: Palette;
}

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export function parseJascPalette(text: string): Palette[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines[0] !== "JASC-PAL") throw new Error("Paleta JASC inválida");
  const count = Number(lines[2]);
  const colors = lines.slice(3, 3 + count).map((line) => line.split(/\s+/).map(Number) as Rgb);
  const banks: Palette[] = [];
  for (let i = 0; i < colors.length; i += 16) banks.push(colors.slice(i, i + 16));
  return banks;
}

// PNG indexado (ou em tons de cinza) -> índices de paleta como o gbagfx gera os .4bpp.
export function decodeIndexedPng(buffer: Uint8Array): IndexedImage {
  const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
  // ctype 0 (tons de cinza, ex.: tm_case/disc.png): gbagfx inverte o valor (branco = índice 0)
  const grayscale = png.ctype === 0 && png.depth <= 8;
  if (png.ctype !== 3 && !grayscale) throw new Error(`PNG não indexado (ctype ${png.ctype})`);
  const raw = new Uint8Array(png.data);
  const { width, height, depth } = png;
  const stride = Math.ceil((width * depth) / 8);
  const indices = new Uint8Array(width * height);
  const perByte = 8 / depth;
  const mask = (1 << depth) - 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const byte = raw[y * stride + Math.floor(x / perByte)]!;
      const shift = 8 - depth * ((x % perByte) + 1);
      const value = (byte >> shift) & mask;
      indices[y * width + x] = grayscale ? mask - value : value;
    }
  }
  const plte = new Uint8Array((png.tabs.PLTE as number[] | undefined) ?? []);
  const palette: Palette = [];
  for (let i = 0; i + 2 < plte.length; i += 3) palette.push([plte[i]!, plte[i + 1]!, plte[i + 2]!]);
  return { width, height, indices, palette };
}

export function sliceTiles(image: IndexedImage): Uint8Array[] {
  const tiles: Uint8Array[] = [];
  for (let ty = 0; ty < image.height / 8; ty++) {
    for (let tx = 0; tx < image.width / 8; tx++) {
      const tile = new Uint8Array(64);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) tile[y * 8 + x] = image.indices[(ty * 8 + y) * image.width + tx * 8 + x]! & 0xf;
      tiles.push(tile);
    }
  }
  return tiles;
}

export interface TilemapRender {
  tiles: Uint8Array[];
  tilemap: Uint8Array;
  widthTiles: number;
  heightTiles: number;
  palettes: (slot: number) => Palette | undefined;
  tileOffset?: number;
}

export function screenEntry(tilemap: Uint8Array, widthTiles: number, x: number, y: number): number {
  const blocksPerRow = Math.max(1, widthTiles / 32);
  const block = Math.floor(y / 32) * blocksPerRow + Math.floor(x / 32);
  const offset = (block * 1024 + (y % 32) * 32 + (x % 32)) * 2;
  return tilemap[offset]! | (tilemap[offset + 1]! << 8);
}

export function renderTilemap(options: TilemapRender): RgbaImage {
  const { tiles, tilemap, widthTiles, heightTiles, palettes } = options;
  const width = widthTiles * 8;
  const height = heightTiles * 8;
  const data = new Uint8Array(width * height * 4);
  for (let ty = 0; ty < heightTiles; ty++) {
    for (let tx = 0; tx < widthTiles; tx++) {
      const entry = screenEntry(tilemap, widthTiles, tx, ty);
      const tile = tiles[(entry & 0x3ff) - (options.tileOffset ?? 0)];
      const palette = palettes(entry >> 12);
      if (!tile || !palette) continue;
      const hflip = (entry & 0x400) !== 0;
      const vflip = (entry & 0x800) !== 0;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const index = tile[(vflip ? 7 - y : y) * 8 + (hflip ? 7 - x : x)]!;
          if (index === 0) continue;
          const color = palette[index]!;
          const out = ((ty * 8 + y) * width + tx * 8 + x) * 4;
          data.set([color[0], color[1], color[2], 255], out);
        }
      }
    }
  }
  return { width, height, data };
}

export function fillBackdrop(image: RgbaImage, color: Rgb): RgbaImage {
  const data = new Uint8Array(image.data);
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 0) data.set([color[0], color[1], color[2], 255], i);
  return { ...image, data };
}

export function renderSprite(image: IndexedImage, palette: Palette = image.palette, region?: { x: number; y: number; width: number; height: number }): RgbaImage {
  const { x: ox, y: oy, width, height } = region ?? { x: 0, y: 0, width: image.width, height: image.height };
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = image.indices[(oy + y) * image.width + ox + x]! & 0xf;
      if (index === 0) continue;
      const color = palette[index]!;
      data.set([color[0], color[1], color[2], 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

export function crop(image: RgbaImage, x: number, y: number, width: number, height: number): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) data.set(image.data.subarray(((y + row) * image.width + x) * 4, ((y + row) * image.width + x + width) * 4), row * width * 4);
  return { width, height, data };
}

export function composite(base: RgbaImage, layer: RgbaImage, dx = 0, dy = 0): RgbaImage {
  const data = new Uint8Array(base.data);
  for (let y = 0; y < layer.height; y++) {
    for (let x = 0; x < layer.width; x++) {
      const tx = dx + x;
      const ty = dy + y;
      if (tx < 0 || ty < 0 || tx >= base.width || ty >= base.height) continue;
      const src = (y * layer.width + x) * 4;
      if (layer.data[src + 3] === 0) continue;
      data.set(layer.data.subarray(src, src + 4), (ty * base.width + tx) * 4);
    }
  }
  return { ...base, data };
}

export function tilesToImage(tiles: Uint8Array[], indices: number[], columns: number): IndexedImage {
  const rows = Math.ceil(indices.length / columns);
  const width = columns * 8;
  const out = new Uint8Array(width * rows * 8);
  indices.forEach((tileIndex, n) => {
    const tile = tiles[tileIndex];
    if (!tile) throw new Error(`Tile ${tileIndex} inexistente`);
    const ox = (n % columns) * 8;
    const oy = Math.floor(n / columns) * 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out[(oy + y) * width + ox + x] = tile[y * 8 + x]!;
  });
  return { width, height: rows * 8, indices: out, palette: [] };
}
