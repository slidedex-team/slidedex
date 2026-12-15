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
  tile(level: number, x: number, y: number): Buffer | undefined;
}

/**
 * Corta o mapa em blocos (como o Google Maps): o navegador baixa e desenha só o que está na tela, no nível de
 * detalhe do zoom. Uma imagem única de Kanto passa de 29 megapixels, e o navegador do celular desiste e mostra preto.
 */
export async function cutTiles(canvas: RgbaImage): Promise<TileSet> {
  const { width, height } = canvas;
  const tiles = new Map<string, Buffer>();
  const levels: { w: number; h: number }[] = [];
  const limit = pLimit(2);
  let image = canvas;
  for (let level = 0; level < TILE_LEVELS; level++) {
    if (level > 0) image = half(image);
    const { width: w, height: h } = image;
    levels.push({ w, h });
    const jobs: Promise<void>[] = [];
    for (let ty = 0; ty * TILE_SIZE < h; ty++) {
      for (let tx = 0; tx * TILE_SIZE < w; tx++) {
        const left = tx * TILE_SIZE;
        const top = ty * TILE_SIZE;
        const tw = Math.min(TILE_SIZE, w - left);
        const th = Math.min(TILE_SIZE, h - top);
        const source = image;
        jobs.push(
          limit(async () => {
            const raw = crop(source, left, top, tw, th);
            const png = await sharp(raw, { raw: { width: tw, height: th, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
            tiles.set(level + "/" + tx + "_" + ty, png);
          }),
        );
      }
    }
    await Promise.all(jobs);
  }
  return { width, height, size: TILE_SIZE, levels, tile: (level, x, y) => tiles.get(level + "/" + x + "_" + y) };
}

/** "/t/2/3_4.png" -> nível 2, coluna 3, linha 4. */
export function parseTilePath(level: string | undefined, name: string | undefined): { level: number; x: number; y: number } | undefined {
  const match = name?.match(/^(\d+)_(\d+)\.png$/);
  if (!match || !level || !/^\d$/.test(level)) return undefined;
  return { level: Number(level), x: Number(match[1]), y: Number(match[2]) };
}
