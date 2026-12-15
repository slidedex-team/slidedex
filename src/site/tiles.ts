import pLimit from "p-limit";
import sharp from "sharp";
import type { RgbaImage } from "../modules/battle-render/image.js";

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
  const full = Buffer.from(canvas.data.buffer, canvas.data.byteOffset, canvas.data.byteLength);
  const tiles = new Map<string, Buffer>();
  const levels: { w: number; h: number }[] = [];
  const limit = pLimit(4);
  for (let level = 0; level < TILE_LEVELS; level++) {
    const w = Math.ceil(width / 2 ** level);
    const h = Math.ceil(height / 2 ** level);
    levels.push({ w, h });
    const raw = level === 0 ? full : await sharp(full, { raw: { width, height, channels: 4 } }).resize(w, h, { kernel: "lanczos3" }).raw().toBuffer();
    const jobs: Promise<void>[] = [];
    for (let ty = 0; ty * TILE_SIZE < h; ty++) {
      for (let tx = 0; tx * TILE_SIZE < w; tx++) {
        const box = { left: tx * TILE_SIZE, top: ty * TILE_SIZE, width: Math.min(TILE_SIZE, w - tx * TILE_SIZE), height: Math.min(TILE_SIZE, h - ty * TILE_SIZE) };
        jobs.push(
          limit(async () => {
            const png = await sharp(raw, { raw: { width: w, height: h, channels: 4 } }).extract(box).png({ compressionLevel: 9, palette: false }).toBuffer();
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
