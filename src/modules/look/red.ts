import { readFileSync } from "node:fs";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { decodeRedLook, encodeRedLook, RED_COLORS, redColorOf, type RedLook, type RedPart } from "./catalog.js";
import { fromHsl, hslOf, relate } from "./color.js";

/**
 * O Red com as cores escolhidas: os desenhos do jogo (a foto de frente e as tiras do boneco do mapa) repintados parte
 * por parte. As cores do Red e da Leaf são as mesmas na paleta do jogo (o vermelho do boné é o da jaqueta), então cada
 * pixel ganha a parte pela cor e pelo lugar: o boné em cima, a jaqueta no meio, a calça nas pernas, o sapato embaixo.
 * A Poké Ball da mão, o branco do boné, a mochila, o contorno e a Bicycle ficam como estão. Cada pixel muda do mesmo
 * jeito que a cor do Red mudou para a escolhida (color.ts): com as cores do Red, o desenho sai idêntico ao do jogo.
 */

export const RED_FRONT = /(trainers\/front\/red|trainer-card\/firered-leafgreen\/trainer-male)\.png$/;
const MAP_SHEET = /overworld\/objects\/red_(normal|bike|surf)\.png$/;

const has = (list: readonly number[], color: number) => list.includes(color);

/** A foto de frente (64×64): as cores da paleta e onde cada parte fica. */
const PHOTO = {
  reds: [0xc54141, 0xff625a],
  skin: [0xffe6b4, 0xe6bd9c, 0xcd9473],
  eyes: [0x528bb4],
  hair: 0x7b5a52,
  jeans: [0x316a8b, 0x528bb4, 0x7bbdde],
} as const;

export function photoPart(x: number, y: number, color: number): RedPart | null {
  // a Poké Ball na mão direita: só a mão muda
  if (x >= 42 && y >= 29 && y <= 34) return has(PHOTO.skin, color) ? "pele" : null;
  if (y <= 16) return has(PHOTO.reds, color) ? "bone" : null;
  if (y <= 23 && x >= 24) {
    if (has(PHOTO.skin, color)) return "pele";
    if (has(PHOTO.eyes, color) && y >= 18 && y <= 20) return "olhos";
    // o cabelo aparece embaixo do boné (a franja e o lado direito); o resto do marrom é o contorno do rosto
    if (color === PHOTO.hair) return x >= 35 || y <= 18 ? "cabelo" : "pele";
    return null;
  }
  if (has(PHOTO.skin, color)) return "pele";
  if (color === PHOTO.hair && x < 24 && y <= 27) return "pele";
  // a listra vermelha da mochila fica
  if (y <= 39 && has(PHOTO.reds, color)) return x <= 27 && y >= 30 ? null : "jaqueta";
  if (y >= 40 && y <= 58 && has(PHOTO.jeans, color)) return "calca";
  if (y >= 58 && color === 0xc54141) return "sapato";
  return null;
}

/** O boneco do mapa (quadros de 32 de altura): a linha que separa o boné da jaqueta e onde começa a Bicycle. */
const MAP = {
  reds: [0xc53939, 0xff6a4a, 0x6a2929],
  skin: [0xde9473, 0xffc594],
  hair: [0x7b4141, 0xac7b41],
  jeans: 0x73a4c5,
  navy: 0x39397b,
} as const;

export function mapPart(kind: "normal" | "bike" | "surf", y: number, color: number): RedPart | null {
  const bike = kind === "bike";
  const capEnd = bike ? 18 : 20;
  if (has(MAP.skin, color)) return "pele";
  if (has(MAP.hair, color)) return y <= capEnd + (bike ? 2 : 1) ? "cabelo" : color === MAP.hair[0] ? "pele" : "cabelo";
  if (has(MAP.reds, color)) {
    if (y <= capEnd) return "bone";
    return bike && y >= 26 ? null : "jaqueta";
  }
  if (color === MAP.jeans) return "calca";
  if (color === MAP.navy && y >= 26) return bike ? null : "calca";
  return null;
}

let decoded = new Map<string, RgbaImage>();
function original(file: string): RgbaImage {
  let image = decoded.get(file);
  if (!image) {
    const buffer = readFileSync(paths.resolve(file));
    const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
    image = { width: png.width, height: png.height, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
    decoded.set(file, image);
  }
  return image;
}

/**
 * A cor do pixel acompanhando a cor escolhida. Para cores quase sem saturação (preto, branco, cinza), o brilho
 * saturado do vermelho do Red também perde a cor (senão o boné preto sai azul).
 */
export function follow(color: number, from: number, to: number): number {
  const next = relate(color, from, to);
  const [, ts] = hslOf(to);
  if (ts >= 0.2) return next;
  const [, fs] = hslOf(from);
  const [h, , l] = hslOf(next);
  return fromHsl([h, Math.min(1, (hslOf(color)[1] * ts) / Math.max(fs, 0.01)), l]);
}

/** Repinta o desenho: cada pixel de uma parte acompanha a cor escolhida (a partir da cor do Red). */
export function recolor(image: RgbaImage, look: RedLook, part: (x: number, y: number, color: number) => RedPart | null): RgbaImage {
  const data = new Uint8Array(image.data);
  const memo = new Map<string, number>();
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      if (!data[i + 3]) continue;
      const color = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
      const which = part(x, y, color);
      if (!which) continue;
      const from = RED_COLORS[which][0]!.cor;
      const to = redColorOf(which, look.cores[which])?.cor ?? from;
      if (from === to) continue;
      const key = which + ":" + color;
      let next = memo.get(key);
      if (next === undefined) memo.set(key, (next = follow(color, from, to)));
      data.set([(next >> 16) & 0xff, (next >> 8) & 0xff, next & 0xff], i);
    }
  return { width: image.width, height: image.height, data };
}

const cache = new Map<string, RgbaImage>();
function cached(key: string, build: () => RgbaImage): RgbaImage {
  let image = cache.get(key);
  if (!image) {
    image = build();
    cache.set(key, image);
    if (cache.size > 400) cache.delete(cache.keys().next().value!);
  }
  return image;
}

/** A foto de frente do Red com as cores. */
export function redPhoto(look: RedLook): RgbaImage {
  const file = "assets/battle/firered-leafgreen/trainers/front/red.png";
  return cached(file + "@" + encodeRedLook(look), () => recolor(original(file), look, photoPart));
}

/** A tira do boneco do mapa do Red (red_normal, red_bike ou red_surf) com as cores. */
export function redMapStrip(file: string, look: RedLook): RgbaImage | undefined {
  const kind = MAP_SHEET.exec(file.replace(/\\/g, "/"))?.[1] as "normal" | "bike" | "surf" | undefined;
  if (!kind) return undefined;
  return cached(file + "@" + encodeRedLook(look), () => recolor(original(file), look, (_x, y, color) => mapPart(kind, y, color)));
}

/** "red.png@código" ou "red_normal.png@código": o Red com as cores. Undefined se não é desenho do Red ou o código não vale. */
export function dressedRed(file: string): RgbaImage | undefined {
  const [base, code] = file.split("@") as [string, string | undefined];
  const look = decodeRedLook(code);
  if (!look) return undefined;
  if (RED_FRONT.test(base.replace(/\\/g, "/"))) return redPhoto(look);
  return redMapStrip(base, look);
}

export function resetRedCache(): void {
  cache.clear();
  decoded = new Map();
}
