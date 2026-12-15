import pLimit from "p-limit";
import sharp from "sharp";
import type { RgbaImage } from "../modules/battle-render/image.js";

/** Metade do tamanho, cada pixel a média de 2×2 (o servidor tem pouca memória, então nada de cópias grandes). */
function half(image: RgbaImage): RgbaImage {
  const w = Math.ceil(image.width / 2);
  const h = Math.ceil(image.height / 2);
  const data = new Uint8Array(w * h * 4);
  const { width, height, data: src } = image;
  for (let y = 0; y < h; y++) {
    const y0 = y * 2;
    const y1 = Math.min(y0 + 1, height - 1);
    for (let x = 0; x < w; x++) {
      const x0 = x * 2;
      const x1 = Math.min(x0 + 1, width - 1);
      const a = (y0 * width + x0) * 4, b = (y0 * width + x1) * 4, c = (y1 * width + x0) * 4, d = (y1 * width + x1) * 4;
      const o = (y * w + x) * 4;
      for (let k = 0; k < 4; k++) data[o + k] = (src[a + k]! + src[b + k]! + src[c + k]! + src[d + k]! + 2) >> 2;
    }
  }
  return { width: w, height: h, data };
}

/** Copia só o pedaço do bloco para um buffer pequeno (o sharp não recebe a imagem inteira). */
function crop(image: RgbaImage, left: number, top: number, w: number, h: number): Buffer {
  const out = Buffer.allocUnsafe(w * h * 4);
  for (let row = 0; row < h; row++) {
    const start = ((top + row) * image.width + left) * 4;
    out.set(image.data.subarray(start, start + w * 4), row * w * 4);
  }
  return out;
}

/** Lado de cada bloco do mapa, em pixels do nível. */
export const TILE_SIZE = 256;
/** Níveis de detalhe: o 0 é o tamanho real e cada um depois tem metade do anterior. */
export const TILE_LEVELS = 4;

export interface TileSet {
  width: number;
  height: number;
  size: number;
  levels: { w: number; h: number }[];
  tile(level: number, x: number, y: number): Promise<Buffer | undefined>;
}

/** Um bloco desenhado por vez no servidor inteiro: cada um usa até 16 MB enquanto é pintado (nível 3 = 2048 px). */
const painting = pLimit(1);

/**
 * Blocos do mapa (como o Google Maps), desenhados só quando alguém pede: o navegador baixa e desenha só o que está na
 * tela, no nível de detalhe do zoom. Kanto inteiro passa de 40 megapixels (170 MB crus), então o servidor nunca monta
 * a imagem inteira: pinta a janela do bloco em tamanho real e reduz até o nível pedido.
 */
export function lazyTiles(width: number, height: number, paint: (left: number, top: number, w: number, h: number) => Promise<RgbaImage>, keep = 600): TileSet {
  const levels: { w: number; h: number }[] = [];
  for (let level = 0, w = width, h = height; level < TILE_LEVELS; level++, w = Math.ceil(w / 2), h = Math.ceil(h / 2)) levels.push({ w, h });
  const tiles = new Map<string, Promise<Buffer | undefined>>();
  const tile = (level: number, x: number, y: number): Promise<Buffer | undefined> => {
    const size = levels[level];
    if (!size || x < 0 || y < 0 || x * TILE_SIZE >= size.w || y * TILE_SIZE >= size.h) return Promise.resolve(undefined);
    const key = level + "/" + x + "_" + y;
    const cached = tiles.get(key);
    if (cached) {
      tiles.delete(key);
      tiles.set(key, cached);
      return cached;
    }
    const scale = 2 ** level;
    const left = x * TILE_SIZE * scale;
    const top = y * TILE_SIZE * scale;
    const job = painting(async () => {
      let image = await paint(left, top, Math.min(TILE_SIZE * scale, width - left), Math.min(TILE_SIZE * scale, height - top));
      for (let step = 0; step < level; step++) image = half(image);
      const tw = Math.min(TILE_SIZE, size.w - x * TILE_SIZE);
      const th = Math.min(TILE_SIZE, size.h - y * TILE_SIZE);
      return sharp(crop(image, 0, 0, Math.min(tw, image.width), Math.min(th, image.height)), { raw: { width: Math.min(tw, image.width), height: Math.min(th, image.height), channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
    });
    tiles.set(key, job);
    job.catch(() => tiles.delete(key));
    if (tiles.size > keep) tiles.delete(tiles.keys().next().value!);
    return job;
  };
  return { width, height, size: TILE_SIZE, levels, tile };
}

/** "/t/2/3_4.png" -> nível 2, coluna 3, linha 4. */
export function parseTilePath(level: string | undefined, name: string | undefined): { level: number; x: number; y: number } | undefined {
  const match = name?.match(/^(\d+)_(\d+)\.png$/);
  if (!match || !level || !/^\d$/.test(level)) return undefined;
  return { level: Number(level), x: Number(match[1]), y: Number(match[2]) };
}
