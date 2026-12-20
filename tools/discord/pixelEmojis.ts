import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { emojisIn, needsPixelArt, pixelEmojiName } from "../../src/modules/emojis/pixel.js";
import { paths } from "../../src/shared/paths.js";
import type { Raw } from "./emojiImages.js";

/**
 * Os emojis em pixel (grupo pixel do npm run emojis:setup): cada emoji que o código usa vira um desenho de 16 px no
 * estilo do GBA, com cores chapadas e contorno escuro. O ponto de partida é o Twemoji (CC-BY 4.0, de jdecked/twemoji),
 * reduzido para 16 px pegando a cor que mais aparece em cada pedaço (sem as cores do meio que o encolhimento cria); o
 * ♂ e o ♀ são desenhados aqui, como os do jogo.
 */

const TWEMOJI = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/72x72/";
/** O maior lado do desenho, sem o contorno. */
export const PIXEL_SIZE = 16;
const OUTLINE = [40, 40, 48] as const;
const LIGHT_OUTLINE = [216, 216, 224] as const;

/** Os emojis do código (src, sem os testes), na ordem em que aparecem pela primeira vez. */
export async function sourceEmojis(dir = paths.resolve("src")): Promise<string[]> {
  const found = new Set<string>();
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !file.includes("generated")) for (const emoji of emojisIn(await readFile(file, "utf8"))) found.add(emoji);
    }
  };
  await walk(dir);
  return [...found];
}

const codepoints = (emoji: string) => [...emoji].map((char) => char.codePointAt(0)!.toString(16)).join("-");

/** O PNG do Twemoji (guardado em .cache/twemoji); sem ele, tenta sem a junção de gênero ("👩‍⚕️" vira "👩"). */
async function twemoji(emoji: string): Promise<Buffer | undefined> {
  const folder = paths.resolve(".cache/twemoji");
  await mkdir(folder, { recursive: true });
  for (const name of [codepoints(emoji), codepoints([...emoji][0]!)]) {
    const file = path.join(folder, name + ".png");
    if (existsSync(file)) return readFile(file);
    const response = await fetch(TWEMOJI + name + ".png").catch(() => undefined);
    if (response?.ok) {
      const png = Buffer.from(await response.arrayBuffer());
      await writeFile(file, png);
      return png;
    }
  }
  return undefined;
}

async function raw(png: Buffer): Promise<Raw> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
}

/**
 * Reduz para pixel art: cada pixel novo é a cor que mais aparece no pedaço da imagem que ele cobre (as cores parecidas
 * contam juntas), e fica transparente se o pedaço é quase todo vazio. Depois o contorno de 1 px em volta.
 */
export function pixelize(image: Raw, size = PIXEL_SIZE): Raw {
  let [left, top, right, bottom] = [image.width, image.height, -1, -1];
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++)
      if (image.data[(y * image.width + x) * 4 + 3]! >= 128) [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  if (right < 0) return { width: 1, height: 1, data: new Uint8Array(4) };
  const width = right - left + 1;
  const height = bottom - top + 1;
  // os símbolos pequenos (▪ ▫ 🔸) continuam pequenos: o desenho só cresce até o tamanho de um emoji cheio
  const scale = size / Math.max(width, height, image.width * 0.8);
  const tw = Math.max(1, Math.round(width * scale));
  const th = Math.max(1, Math.round(height * scale));
  const side = size + 2;
  const out: Raw = { width: side, height: side, data: new Uint8Array(side * side * 4) };
  const ox = Math.floor((side - tw) / 2);
  const oy = Math.floor((side - th) / 2);
  let lum = 0;
  let filled = 0;
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      const x0 = left + Math.floor(tx / scale);
      const x1 = Math.max(x0 + 1, left + Math.floor((tx + 1) / scale));
      const y0 = top + Math.floor(ty / scale);
      const y1 = Math.max(y0 + 1, top + Math.floor((ty + 1) / scale));
      const buckets = new Map<number, number[]>();
      let solid = 0;
      for (let y = y0; y < Math.min(y1, image.height); y++) {
        for (let x = x0; x < Math.min(x1, image.width); x++) {
          const i = (y * image.width + x) * 4;
          if (image.data[i + 3]! < 128) continue;
          solid++;
          const [r, g, b] = [image.data[i]!, image.data[i + 1]!, image.data[i + 2]!];
          const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
          const bucket = buckets.get(key) ?? [0, 0, 0, 0];
          bucket[0]! += r;
          bucket[1]! += g;
          bucket[2]! += b;
          bucket[3]!++;
          buckets.set(key, bucket);
        }
      }
      if (solid / ((x1 - x0) * (y1 - y0)) < 0.4) continue;
      const best = [...buckets.values()].sort((a, b) => b[3]! - a[3]!)[0]!;
      const o = ((oy + ty) * side + ox + tx) * 4;
      const color = [Math.round(best[0]! / best[3]!), Math.round(best[1]! / best[3]!), Math.round(best[2]! / best[3]!)];
      out.data.set([...color, 255], o);
      lum += 0.299 * color[0]! + 0.587 * color[1]! + 0.114 * color[2]!;
      filled++;
    }
  }
  return outline(out, filled && lum / filled < 70 ? LIGHT_OUTLINE : OUTLINE);
}

/** O contorno de 1 px em volta do desenho (como os sprites do jogo). */
export function outline(image: Raw, color: readonly [number, number, number] = OUTLINE): Raw {
  const data = new Uint8Array(image.data);
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < image.width && y < image.height && image.data[(y * image.width + x) * 4 + 3]! > 0;
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++)
      if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) data.set([...color, 255], (y * image.width + x) * 4);
  return { ...image, data };
}

/** Um desenho de 16 px a partir de uma forma (x, y -> preenchido), com o contorno, no quadro de 18 px de todos. */
function shape(fill: (x: number, y: number) => boolean, color: readonly [number, number, number]): Raw {
  const side = PIXEL_SIZE + 2;
  const data = new Uint8Array(side * side * 4);
  for (let y = 0; y < PIXEL_SIZE; y++) for (let x = 0; x < PIXEL_SIZE; x++) if (fill(x, y)) data.set([...color, 255], ((y + 1) * side + x + 1) * 4);
  return outline({ width: side, height: side, data });
}

const ring = (x: number, y: number, cx: number, cy: number) => {
  const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
  return distance >= 2.9 && distance <= 5.1;
};

/** O ♂ e o ♀ do jogo: azul e vermelho, como na tela de resumo do FireRed. */
const GENDER: Record<string, Raw> = {
  "♂": shape((x, y) => ring(x, y, 6, 10) || (x + y >= 13 && x + y <= 15 && x >= 8 && y <= 7) || (y >= 1 && y <= 2 && x >= 9 && x <= 14) || (x >= 13 && x <= 14 && y >= 1 && y <= 6), [72, 128, 240]),
  "♀": shape((x, y) => ring(x, y, 8, 6) || (x >= 7 && x <= 8 && y >= 11 && y <= 15) || (y >= 12 && y <= 13 && x >= 4 && x <= 11), [240, 72, 72]),
};

/** Os desenhos em pixel de todos os emojis do código que não têm um igual no jogo. */
export async function pixelEmojiImages(log: (line: string) => void = console.log): Promise<Map<string, Raw>> {
  const images = new Map<string, Raw>();
  for (const emoji of await sourceEmojis()) {
    if (!needsPixelArt(emoji)) continue;
    const name = pixelEmojiName(emoji);
    if (images.has(name)) continue;
    const art = GENDER[emoji];
    if (art) {
      images.set(name, art);
      continue;
    }
    const png = await twemoji(name.startsWith("e_") ? String.fromCodePoint(...name.slice(2).split("_").map((hex) => parseInt(hex, 16))) : emoji);
    if (!png) {
      log("Sem desenho para " + emoji + " (" + name + ")");
      continue;
    }
    images.set(name, pixelize(await raw(png)));
  }
  return images;
}
