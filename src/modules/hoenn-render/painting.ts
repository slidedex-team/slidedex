import { blit, cloneImage, createImage, encodePng, type RgbaImage } from "../battle-render/image.js";
import { CONTEST_CATEGORIES, type ContestLook } from "../campaign/emerald/contestRules.js";
import { contestPic } from "./contest.js";
import { centerX, emeraldKit, fitFont, hoennImage, hoennManifest, print, textWidth, windowInk, wrap } from "./kit.js";

/** Os quadros de quem venceu um Contest (contest_painting.c e image_processing_effects.c). */

export interface ContestPainting {
  place: "hall" | "museum" | "artist";
  winner: { species: number; category: number; look?: ContestLook | undefined };
  /** O quadro que o artista mostra não tem legenda. */
  caption?: string | undefined;
}

const SIZE = 64;
/** RGB_ALPHA: o pixel transparente. */
const ALPHA = 0x8000;
const BLACK = 0;
const WHITE = 0x7fff;
/** maxIndex de QUANTIZE_EFFECT_STANDARD_LIMITED_COLORS: daí em diante a cor vira cinza. */
const MAX_COLORS = 0xdf;

type Color = readonly [number, number, number];
const split = (color: number): Color => [color & 31, (color >> 5) & 31, (color >> 10) & 31];
const join = (r: number, g: number, b: number): number => r | (g << 5) | (b << 10);
const gray = (value: number): number => join(value, value, value);

function toCanvas(image: RgbaImage): Uint16Array {
  return Uint16Array.from({ length: SIZE * SIZE }, (_, i) => (image.data[i * 4 + 3] ? join(image.data[i * 4]! >> 3, image.data[i * 4 + 1]! >> 3, image.data[i * 4 + 2]! >> 3) : ALPHA));
}

function toImage(canvas: Uint16Array): RgbaImage {
  const image = createImage(SIZE, SIZE);
  canvas.forEach((color, i) => color !== ALPHA && image.data.set([...split(color).map((value) => (value << 3) | (value >> 2)), 255], i * 4));
  return image;
}

/** O mesmo cálculo em cada pixel que não é transparente. */
function each(canvas: Uint16Array, change: (color: number) => number): void {
  canvas.forEach((color, i) => color !== ALPHA && (canvas[i] = change(color)));
}

const invert = (color: number): number => ~color & WHITE;
const isDark = (color: number): boolean => split(color).every((value) => value < 17);
const blackAndWhite = (color: number): number => (isDark(color) ? BLACK : WHITE);

/** ApplyImageEffect_BlackOutline: o pixel vizinho de um transparente fica preto, primeiro nas linhas e depois nas colunas. */
function outline(canvas: Uint16Array): void {
  const touch = (at: number, other: number) => {
    if (canvas[at] !== BLACK && canvas[at] !== ALPHA && canvas[other] === ALPHA) canvas[at] = BLACK;
  };
  for (const [line, step] of [[SIZE, 1], [1, SIZE]] as const) {
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const at = j * line + i * step;
        if (i < SIZE - 1) touch(at, at + step);
        if (i > 0) touch(at, at - step);
      }
    }
  }
}

/** QuantizePixel_Blur e QuantizePixel_BlurHard: escurece pela maior diferença de brilho com o pixel de cima e o de baixo. */
function blurPixel(previous: number, color: number, next: number, soft: number): number {
  if (previous === color && next === color) return color;
  const average = (value: number) => Math.floor(split(value).reduce((sum, part) => sum + part, 0) / 3);
  const own = average(color);
  const factor = 31 - Math.floor(Math.max(Math.abs(average(previous) - own), Math.abs(average(next) - own)) / soft);
  const [r, g, b] = split(color).map((value) => Math.floor((value * factor) / 31));
  return join(r!, g!, b!);
}

/** Uma passada de cima para baixo em cada coluna, com o pixel anterior já mudado. */
function blurColumns(canvas: Uint16Array, soft: number, clearEdges = false): void {
  for (let x = 0; x < SIZE; x++) {
    let previous = canvas[x]!;
    if (clearEdges) canvas[x] = ALPHA;
    for (let y = 1; y < SIZE - 1; y++) {
      const at = y * SIZE + x;
      if (canvas[at] === ALPHA) continue;
      previous = canvas[at] = blurPixel(previous, canvas[at]!, canvas[at + SIZE]!, soft);
    }
    if (clearEdges) canvas[(SIZE - 1) * SIZE + x] = ALPHA;
  }
}

/** QuantizePixel_MotionBlur, para a direita (step 1) ou para baixo (step 64). */
function motionBlur(canvas: Uint16Array, step: 1 | 64): void {
  for (let j = 0; j < SIZE; j++) {
    const start = j * (SIZE / step);
    let previous = canvas[start]!;
    for (let i = 1; i < SIZE - 1; i++) {
      const at = start + i * step;
      const color = canvas[at]!;
      if (color === ALPHA) continue;
      const [from, to] = [split(previous), split(color)];
      if (previous !== color && ![from, to].some((parts) => parts.every((value) => value > 25))) {
        const factor = 31 - Math.floor(Math.max(...to.map((value, c) => Math.abs(value - from[c]!))) / 2);
        const [r, g, b] = to.map((value) => Math.floor((value * factor) / 31));
        canvas[at] = join(r!, g!, b!);
      }
      previous = canvas[at]!;
    }
  }
}

/** GetColorFromPersonality: a cor do contorno do quadro de Estilo. */
function personalityColor(personality: number): number {
  const strength = Math.floor(personality / 6) % 3;
  const [soft, strong] = [21 - strength, 23 - strength];
  return [join(0, soft, soft), join(soft, soft, 0), join(soft, 0, soft), join(strong, 0, 0), join(0, 0, strong), join(0, strong, 0)][personality % 6]!;
}

/** AddPointillismPoints: uma pincelada de até seis pixels, que tira de uma cor ou clareia as três. */
function pointillism(canvas: Uint16Array): void {
  for (const [column, row, delta, type, left] of hoennManifest<{ points: [number, number, number, number, 0 | 1][] }>("contest").points) {
    const points = [{ column, row, delta }];
    for (let i = 1; i < points[0]!.delta; i++) {
      const point = left ? { column: column + 1, row: row - 1 } : { column: column - i, row: row + i };
      if (point.column < 0 || point.row < 0 || point.column >= SIZE || point.row >= SIZE) {
        points[0]!.delta = i - 1;
        break;
      }
      points.push({ ...point, delta: points[0]!.delta - i });
    }
    for (const point of points.slice(0, points[0]!.delta)) {
      const at = point.row * SIZE + point.column;
      if (canvas[at] === ALPHA) continue;
      const parts = split(canvas[at]!).map((value, c) => (type >= 2 ? Math.min(31, value + point.delta) : c === delta % 3 ? Math.max(0, value - point.delta) : value));
      canvas[at] = join(parts[0]!, parts[1]!, parts[2]!);
    }
  }
}

/** QuantizePalette_Standard: cada cor em múltiplos de 4, de 6 a 30, até acabar a paleta. */
function limitColors(canvas: Uint16Array): void {
  const known = new Set<number>();
  each(canvas, (color) => {
    const [r, g, b] = split(color).map((value) => Math.max(6, Math.min(30, value & 3 ? (value & 0x1c) + 4 : value)));
    const limited = join(r!, g!, b!);
    if (!known.has(limited) && known.size === MAX_COLORS - 1) return gray(15);
    known.add(limited);
    return limited;
  });
}

/** O estilo do pintor para cada categoria (GetImageEffectForContestWinner e ApplyImageProcessingEffects). */
const EFFECTS: ((canvas: Uint16Array, personality: number) => void)[] = [
  // IMAGE_EFFECT_OUTLINE_COLORED
  (canvas, personality) => {
    outline(canvas);
    each(canvas, (color) => (isDark(color) ? personalityColor(personality) : WHITE));
    limitColors(canvas);
  },
  // IMAGE_EFFECT_SHIMMER
  (canvas) => {
    each(canvas, invert);
    blurColumns(canvas, 1, true);
    blurColumns(canvas, 1, true);
    each(canvas, invert);
    limitColors(canvas);
  },
  // IMAGE_EFFECT_POINTILLISM
  (canvas) => {
    pointillism(canvas);
    limitColors(canvas);
  },
  // IMAGE_EFFECT_CHARCOAL
  (canvas) => {
    outline(canvas);
    motionBlur(canvas, 1);
    motionBlur(canvas, 64);
    each(canvas, blackAndWhite);
    blurColumns(canvas, 2);
    blurColumns(canvas, 2);
    each(canvas, (color) => gray(Math.min(31, (color & 31) + 2)));
    each(canvas, (color) => gray((color & 31) > 31 - 4 ? 31 - 2 : color & 31));
  },
  // IMAGE_EFFECT_GRAYSCALE_LIGHT
  (canvas) =>
    each(canvas, (color) => {
      const [r, g, b] = split(color);
      // Q_8_8(0.3), Q_8_8(0.59) e Q_8_8(0.1133)
      return gray(Math.min(31, ((r * 76 + g * 151 + b * 29) >> 8) + 3));
    }),
];

/** DoContestPaintingImageProcessing: a figura do Pokémon pintada no estilo da categoria. */
export function paintMon(pic: RgbaImage, category: number, personality: number): RgbaImage {
  const canvas = toCanvas(pic);
  EFFECTS[category]!(canvas, personality % 256);
  return toImage(canvas);
}

/** ShowContestPainting */
export async function composePainting({ place, winner, caption }: ContestPainting): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const frame = place === "hall" ? "frame-hall" : (place === "artist" ? "artist-" : "frame-") + CONTEST_CATEGORIES[winner.category]!;
  const target = cloneImage(await hoennImage("contest/" + frame + ".png"));
  blit(target, paintMon(await contestPic(kit, winner, "front"), winner.category, winner.look?.personality ?? 0), 88, 24);
  if (caption) {
    // o que cabe dentro da placa
    const inside = place === "hall" ? 176 : 196;
    const lines = caption.replace(/\\n/g, "\n");
    const font = fitFont(kit, lines, inside, ["normal", "narrow"]);
    const text = textWidth(kit, font, lines) <= inside ? lines : wrap(kit, font, lines.replace(/\n/g, " "), inside, 2);
    print(target, kit, font, text, 16 + centerX(kit, font, text, 208), 113, windowInk(kit));
  }
  return target;
}

export const renderPainting = async (painting: ContestPainting, scale = 3): Promise<Buffer> => encodePng(await composePainting(painting), scale);
