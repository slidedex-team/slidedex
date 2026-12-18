import { existsSync, readFileSync } from "node:fs";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { applyLookSheet, COLOR_PARTS, keepEdges, LOOK_HATS, lookMask, styleGfx, SWATCHES, UNCOLORED, type Look, type LookSheet } from "./look.js";
import { dressBack, sleeves } from "./lookBack.js";
import { bareBack, LONG_HAIR, styleRamps } from "./lookStyles.js";

/**
 * O chapéu na foto de frente (64×64: o cartão de treinador, o ranking, o Hall of Fame). A foto é outro desenho, então o
 * chapéu vem da foto do próprio treinador no FireRed: as cores dele ligadas a um ponto do chapéu (seed), dentro de uma
 * caixa, com o contorno em volta; ele entra pela aba (a linha de baixo) e pelo meio do rosto no lugar do boné do Red ou
 * do chapéu da Leaf. Onde o chapéu de antes saiu e o novo não cobre, entra o cabelo. Os chapéus sem foto de frente
 * parecida usam a forma de outro, nas cores do boneco do mapa deles, ou são desenhados (o gorro do Chef).
 */
interface PhotoHat {
  pic: string;
  /** linhas [de, até) e colunas [de, até) onde procurar o chapéu */
  box: [number, number, number, number];
  /** um pixel do chapéu */
  seed: [number, number];
  /** o tecido, do claro ao escuro (a cor escolhida pinta só ele) */
  fabric: number[];
  /** o tom de cada cor do tecido na cor escolhida (0 claro, 1 médio, 2 escuro); sem isso, do claro ao escuro em ordem */
  tones?: number[];
  /** as outras cores do chapéu (aba, emblema, faixa) */
  keep: number[];
  /** as cores de keep que a cor escolhida também pinta, com o tom de cada uma (a aba azul do chapéu da Leaf) */
  keepTones?: Record<number, number>;
  /** o contorno */
  outline: number[];
  /** o meio do rosto (onde o chapéu fica centrado) */
  center: number;
  /** a partir desta linha, só estas cores contam (o chapéu de palha divide cores com o rosto) */
  low?: { from: number; colors: number[] };
  /** o chapéu é simétrico e um lado está coberto (a mão do Sailor): o lado de x ≥ mirror/2 é espelhado (x → mirror - x) */
  mirror?: number;
  /**
   * Os chapéus sem foto de frente no FireRed (Gentleman, Chef, Capitão, Policial) são o chapéu de outra foto com outra
   * forma e outras cores, tiradas do boneco do mapa deles: cada cor trocada por outra, a copa esticada (as linhas acima
   * de `row` sobem `by` e a linha `row` se repete) e os enfeites desenhados por cima.
   */
  recolor?: Record<number, number>;
  stretch?: { row: number; by: number };
  add?: [number, number, number][];
  /** um chapéu desenhado à mão: o = contorno, W/L/S = o tecido do claro ao escuro */
  drawn?: string[];
}

const PHOTO_HATS: Record<string, PhotoHat> = {
  RED_NORMAL: { pic: "red", box: [7, 18, 23, 43], seed: [30, 10], fabric: [0xff625a, 0xc54141], keep: [0xffffff, 0xd5d5de, 0xe6bd9c, 0xcd9473, 0x528bb4], outline: [0x7b5a52, 0x000000], center: 31 },
  // a sombra marrom nas pontas da faixa vermelha e do lado esquerdo é do chapéu (é o tom do cabelo, que fica de fora da busca)
  GREEN_NORMAL: {
    pic: "leaf", box: [7, 19, 22, 46], seed: [30, 10], fabric: [0xffffff, 0xd5d5de], keep: [0x528bb4, 0x7bbdde, 0x316a8b, 0xc54141, 0x182952, 0xff625a], outline: [0x000000], center: 30,
    keepTones: { 0x7bbdde: 1, 0x528bb4: 2, 0x316a8b: 2 },
    add: [[28, 13, 0xcd9473], [27, 14, 0xcd9473], [34, 14, 0xcd9473], [37, 14, 0xcd9473], [35, 15, 0xcd9473], [25, 13, 0x7b5a52], [25, 14, 0x7b5a52]],
  },
  YOUNGSTER: { pic: "youngster", box: [14, 23, 26, 46], seed: [35, 18], fabric: [0xf6cd7b, 0xcdac52, 0xb4945a], keep: [0xd5d5de], outline: [0x7b5a52, 0x000000], center: 33, recolor: { 0xf6cd7b: 0xffde4a, 0xcdac52: 0xd5ac20, 0xb4945a: 0xac8318 } },
  CAMPER: { pic: "camper", box: [12, 21, 25, 44], seed: [33, 16], fabric: [0x8bcd6a, 0x6aa441], keep: [0xffffff, 0xcdcdd5], outline: [0x205220, 0x000000], center: 33 },
  PICNICKER: { pic: "picnicker", box: [9, 19, 26, 45], seed: [36, 12], fabric: [0x8bcd6a, 0x6aa441], keep: [0xffffff, 0xcdcdd5], outline: [0x205220, 0x000000], center: 34 },
  SWIMMER_M_LAND: { pic: "swimmer-m", box: [14, 22, 17, 33], seed: [25, 18], fabric: [0xeeeef6, 0xdedee6, 0xb4cdff], keep: [0x8b9cac, 0x62a4de], outline: [0x3173ac, 0x000000], center: 25, recolor: { 0xeeeef6: 0xffffff, 0xdedee6: 0xe6e6ee, 0xb4cdff: 0xc5c5d5, 0x3173ac: 0x8b8b94 } },
  ROCKET_M: { pic: "rocket-grunt-m", box: [3, 14, 19, 37], seed: [26, 7], fabric: [0x7b7b94, 0x52526a, 0x39394a], keep: [], outline: [0x000000], center: 28 },
  ROCKET_F: { pic: "rocket-grunt-f", box: [3, 14, 25, 43], seed: [32, 7], fabric: [0x7b7b94, 0x52526a, 0x39394a], keep: [], outline: [0x000000], center: 34 },
  // o chapéu de palha do Bug Catcher nas cores do boneco do mapa dele (o mesmo de costas): cor de pêssego com a faixa verde
  BUG_CATCHER: {
    pic: "bug-catcher", box: [14, 27, 21, 47], seed: [33, 16], fabric: [0xffdecd, 0xeede94, 0xbdac73, 0xc58b6a], tones: [0, 0, 1, 2], keep: [0x317b9c, 0x62a4de], outline: [0x6a4a4a, 0x000000], center: 33, low: { from: 22, colors: [0xeede94, 0xbdac73] },
    recolor: { 0xffdecd: 0xffd5b4, 0xeede94: 0xf6bd94, 0xbdac73: 0xde9473, 0xc58b6a: 0xa4624a, 0x62a4de: 0x398b00, 0x317b9c: 0x204110, 0x6a4a4a: 0x525220 },
  },
  HIKER: { pic: "hiker", box: [0, 10, 24, 46], seed: [32, 4], fabric: [0xcdbd7b, 0xaca473, 0x837b52], keep: [], outline: [0x000018], center: 35 },
  // o chapéu de marinheiro, desenhado na largura da cabeça do jogador (o da foto do Sailor é estreito e com a mão na frente):
  // a copa branca redonda e a aba enrolada embaixo, mais larga que a copa
  SAILOR: {
    pic: "", box: [0, 0, 0, 0], seed: [0, 0], fabric: [0xf6f6ff, 0xe6e6ff, 0xc5c5e6], keep: [], outline: [0x000000], center: 8,
    drawn: [
      "....oooooooo....",
      "..ooWWWWWWWWoo..",
      ".oWWWWWWWWWWWLo.",
      ".oWWWWWWWWWWWLo.",
      ".oLWWWWWWWWWLSo.",
      "oooLLLLLLLLLSooo",
      "oWWWWWWWWWWWWWLo",
      "oLLWWWWWWWWWWLSo",
      "oSSLLLLLLLLLLSSo",
      ".oooooooooooooo.",
    ],
  },
  // o chapéu do Gentleman no mapa: cáqui com a faixa vermelha (o de palha do Bug Catcher, nessas cores)
  GENTLEMAN: {
    pic: "bug-catcher", box: [14, 27, 21, 47], seed: [33, 16], fabric: [0xffdecd, 0xeede94, 0xbdac73, 0xc58b6a], tones: [0, 0, 1, 2], keep: [0x317b9c, 0x62a4de], outline: [0x6a4a4a, 0x000000], center: 33, low: { from: 22, colors: [0xeede94, 0xbdac73] },
    recolor: { 0xeede94: 0xbdac6a, 0xbdac73: 0x8b7b41, 0xffdecd: 0xd5c583, 0xc58b6a: 0x6a5a31, 0x317b9c: 0x9c2929, 0x62a4de: 0xde5a41, 0x6a4a4a: 0x413118 },
  },
  // o gorro branco do Chef, desenhado (nenhuma foto do FireRed tem um parecido): a copa fofa mais larga que a faixa, e a
  // faixa na largura da cabeça (como a aba do Sailor), para o cabelo não aparecer dos lados
  CHEF: {
    pic: "", box: [0, 0, 0, 0], seed: [0, 0], fabric: [0xf6f6ff, 0xe6e6ff, 0xc5c5e6], keep: [], outline: [0x6a6a7b], center: 9,
    drawn: [
      ".....oooooooo.....",
      "...ooWWWWWWWWoo...",
      "..oWWWWWWWWLWWSo..",
      ".oWWWWWLWWWWWWLSo.",
      "oWWWLWWWWWWWWWWWSo",
      "oWWWWWWWWWWWWWLSSo",
      "oSWWWWWWWWWWWWWSSo",
      ".oSSWWWWWWWWWWSSo.",
      ".oWWWWWWWWWWWWWSo.",
      ".oLLLLLLLLLLLLLSo.",
      ".oSSSSSSSSSSSSSSo.",
      ".oooooooooooooooo.",
    ],
  },
  // o quepe do Capitão: branco com a aba escura e o emblema dourado (o boné da Team Rocket, nessas cores)
  CAPTAIN: {
    pic: "rocket-grunt-m", box: [3, 14, 19, 37], seed: [26, 7], fabric: [0x7b7b94, 0x52526a, 0x39394a], keep: [], outline: [0x000000], center: 28,
    recolor: { 0x7b7b94: 0xf6f6ff, 0x52526a: 0xcdcdde, 0x39394a: 0x293141 },
    add: [[26, 9, 0xf6d55a], [27, 9, 0xc59c31], [26, 10, 0xc59c31], [27, 10, 0x8b7318]],
  },
  // o quepe do Policial: azul-escuro com o distintivo dourado
  POLICEMAN: {
    pic: "rocket-grunt-m", box: [3, 14, 19, 37], seed: [26, 7], fabric: [0x7b7b94, 0x52526a, 0x39394a], keep: [], outline: [0x000000], center: 28,
    recolor: { 0x7b7b94: 0x7b6ade, 0x52526a: 0x5241ac, 0x39394a: 0x20184a },
    add: [[26, 9, 0xf6d55a], [27, 9, 0xc59c31], [26, 10, 0xc59c31], [27, 10, 0x8b7318]],
  },
  // o boné do Fisherman: a frente branca e os lados vermelhos, como no boneco do mapa dele (na foto os lados são laranja)
  FISHER: { pic: "fisherman", box: [3, 14, 26, 48], seed: [36, 7], fabric: [0xeeeeff, 0xcdcdde, 0xa4a4bd], keep: [0xf67b31, 0xbd6a31, 0xeeb494], outline: [0x000018, 0x626283, 0x6a4a4a], center: 37, recolor: { 0xf67b31: 0xff9473, 0xbd6a31: 0xe66a4a, 0xeeb494: 0xffb49c } },
};

/**
 * O cabelo de outro personagem na foto de frente: as cores do cabelo ligadas ao seed, com o contorno, encaixadas pelos
 * olhos (a linha dos olhos e o meio entre eles). As fotos sem cabelo de frente parecido ficam só com as cores.
 */
interface PhotoHair extends PhotoHat {
  /** a linha dos olhos */
  eye: number;
  /** o cabelo sobe dos lados do chapéu (o rabo de cavalo da Cooltrainer ♀) */
  free?: boolean;
}

const PHOTO_HAIR: Record<string, PhotoHair> = {
  BLUE: { pic: "rival-early", box: [5, 20, 22, 46], seed: [30, 12], fabric: [0xdea44a, 0xc57b08], keep: [], outline: [0x6a4a4a, 0x000000], center: 32, eye: 18 },
  COOLTRAINER_M: { pic: "cool-trainer-m", box: [2, 18, 18, 38], seed: [24, 6], fabric: [0xcda4ff, 0x9c73cd, 0x734aa4], keep: [], outline: [0x000000], center: 30, eye: 12 },
  BEAUTY: { pic: "beauty", box: [1, 30, 21, 47], seed: [34, 5], fabric: [0xe6de94, 0xc5b462, 0x8b7b39], keep: [], outline: [0x000000, 0x6a4a4a], center: 32, eye: 13 },
  ROCKER: { pic: "rocker", box: [6, 18, 22, 42], seed: [28, 10], fabric: [0x7ba4bd, 0x527b94, 0x41525a], keep: [], outline: [0x000000], center: 31, eye: 18 },
  // a faixa do Black Belt fica branca, como no boneco do mapa (na foto ela é vermelha)
  BLACK_BELT: {
    pic: "black-belt", box: [2, 19, 18, 50], seed: [27, 12], fabric: [0x525a73, 0x313952], keep: [0xc54141, 0xff625a, 0x6a5a52], outline: [0x000000], center: 28, eye: 20,
    recolor: { 0xff625a: 0xf6f6ff, 0xc54141: 0xc5c5d5, 0x6a5a52: 0x6a6a7b },
  },
  COOLTRAINER_F: { pic: "cool-trainer-f", box: [2, 21, 22, 50], seed: [34, 9], fabric: [0xcda4ff, 0x9c73cd, 0x734aa4], keep: [], outline: [0x000000], center: 29, eye: 14, free: true },
  // o Red sem o boné: o cabelo curto e repicado, rente à cabeça, com a franja até os olhos
  RED_BARE: {
    pic: "", box: [0, 0, 0, 0], seed: [0, 0], fabric: [0x31416a, 0x182952, 0x081020], keep: [], outline: [0x000000], center: 9, eye: 11,
    drawn: [
      ".......o..o..o.....",
      "......oLooWooLo....",
      "....ooLWWWWWLLLo...",
      "...oLWWWWWWLLLSo...",
      "..oLWWWLLLLLLLLSo..",
      "..oLWWLLLLSLLLLSo..",
      ".oLLWLLLSLLLLSLLSo.",
      ".oLLLLLSLLLLSLLLSo.",
      ".oSLLLSoLLLSoLLLSo.",
      "..oSLSoLLSSoLLSoSo.",
      "..o.SoSLSo.SLSo.o..",
    ],
  },
  // o cabelo comprido no Red: o mesmo alto da cabeça, com as mechas caindo dos dois lados até os ombros
  RED_LONG: {
    pic: "", box: [0, 0, 0, 0], seed: [0, 0], fabric: [0x31416a, 0x182952, 0x081020], keep: [], outline: [0x000000], center: 9, eye: 11,
    drawn: [
      ".......o..o..o.....",
      "......oLooWooLo....",
      "....ooLWWWWWLLLo...",
      "...oLWWWWWWLLLSo...",
      "..oLWWWLLLLLLLLSo..",
      "..oLWWLLLLSLLLLSo..",
      ".oLLWLLLSLLLLSLLSo.",
      ".oLLLLLSLLLLSLLLSo.",
      ".oSLLLSoLLLSoLLLSo.",
      ".oLSLSoLLSSoLLSoLSo",
      "oLLSoSLSo.SLSo.oLSo",
      "oLSo...........oLSo",
      "oLSo...........oLSo",
      "oLLSo..........oLSo",
      "oLSSo..........oSLo",
      "oLSo...........oSo.",
      ".oSo...........oSo.",
      ".oo.............o..",
    ],
  },
  // a Leaf sem o chapéu: o alto da cabeça rente ao crânio, com a franja até os olhos (as mechas compridas dos lados são as dela)
  LEAF_BARE: {
    pic: "", box: [0, 0, 0, 0], seed: [0, 0], fabric: [0xcd9473, 0x7b5a52, 0x5a3929], keep: [], outline: [0x000000], center: 8, eye: 9,
    drawn: [
      "......ooooooo......",
      "....ooLWWWWWLoo....",
      "...oLWWWWWWLLLSo...",
      "..oLWWWLLLLSLLLSo..",
      ".oLLWLLLSLLLLSLLSo.",
      ".oLLLLLSLLLLSLLLSo.",
      ".oSLLLSoLLLSoLLSSo.",
      ".oSLSSoLLSSoLLSoSo.",
      "..oSSoSLSSoSLSoSo..",
    ],
  },
};

/** Os cabelos sem foto de frente que usam a forma de outro parecido (o Bill tem o cabelo espetado como o do Blue). */
const HAIR_LIKE: Record<string, string> = { BILL: "BLUE", PROF_OAK: "BLUE" };

/**
 * Os enfeites do cabelo, na cor deles (como no boneco do mapa): a tiara verde da Daisy no alto da cabeça, a faixa branca
 * da Channeler na testa (2 linhas acima de `from` linhas antes do rosto) e o coque com laço vermelho da Crush Girl.
 */
const HAIR_BAND: Record<string, { colors: [number, number]; from: number }> = {
  DAISY: { colors: [0x8bcd6a, 0x4a8b31], from: 6 },
  CHANNELER: { colors: [0xf6f6ff, 0xc5c5d5], from: 3 },
};
const HAIR_BUN: Record<string, [number, number]> = { CRUSH_GIRL: [0xff6a5a, 0xc53939] };
const BUN = [".oooo.", "oRRRRo", "oRrrRo", ".oooo."];

/** O chapéu do próprio jogador em cada foto (o que sai) e o cabelo dele (o que entra onde o novo não cobre). */
const PLAYER: Partial<Record<LookSheet, { hat: string; hair: number[]; eye: number; center: number; bare: string; long: string }>> = {
  red_front: { hat: "RED_NORMAL", hair: [0x31416a, 0x182952, 0x081020], eye: 19, center: 31, bare: "RED_BARE", long: "RED_LONG" },
  leaf_front: { hat: "GREEN_NORMAL", hair: [0xcd9473, 0x7b5a52, 0x5a3929], eye: 19, center: 30, bare: "LEAF_BARE", long: "LEAF_BARE" },
};

const pictures = new Map<string, RgbaImage | null>();
function picture(name: string): RgbaImage | undefined {
  if (!pictures.has(name)) {
    const file = paths.resolve("assets/battle/firered-leafgreen/trainers/front/" + name + ".png");
    let image: RgbaImage | null = null;
    if (existsSync(file)) {
      const buffer = readFileSync(file);
      const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
      image = { width: png.width, height: png.height, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
    }
    pictures.set(name, image);
  }
  return pictures.get(name) ?? undefined;
}

const colorAt = (image: RgbaImage, x: number, y: number) => {
  const i = (y * image.width + x) * 4;
  return x < 0 || y < 0 || x >= image.width || y >= image.height || !image.data[i + 3] ? -1 : (image.data[i]! << 16) | (image.data[i + 1]! << 8) | image.data[i + 2]!;
};

const brightness = (color: number) => ((color >> 16) & 0xff) + ((color >> 8) & 0xff) + (color & 0xff);
const mix = (color: number, other: number, amount: number) =>
  [16, 8, 0].reduce((sum, shift) => sum | (Math.round(((color >> shift) & 0xff) * (1 - amount) + ((other >> shift) & 0xff) * amount) << shift), 0);
/** um contorno colorido (o verde-escuro do Camper), não preto nem cinza ou marrom neutro */
const colorful = (color: number) => {
  const channels = [color >> 16, color >> 8, color].map((value) => value & 0xff);
  const max = Math.max(...channels);
  return max >= 0x40 && (max - Math.min(...channels)) / max >= 0.5;
};

type HatPixel = { x: number; y: number; color: number; tone?: number };
type Extracted = { pixels: HatPixel[]; bottom: number; under?: [number, number][] };
const extracted = new Map<string, Extracted | null>();

/** Os pixels do chapéu numa foto: as cores dele ligadas ao seed dentro da caixa, mais o contorno encostado nelas. */
function extractHat(key: string): Extracted | undefined {
  if (!extracted.has(key)) {
    const hat = key.startsWith("hair:") ? PHOTO_HAIR[key.slice(5)] : PHOTO_HATS[key];
    const image = hat ? picture(hat.pic) : undefined;
    let result: Extracted | null = null;
    if (hat?.drawn) {
      const tone: Record<string, number> = { W: 0, L: 1, S: 2 };
      const pixels = hat.drawn.flatMap((row, y) =>
        [...row].flatMap((letter, x) =>
          letter === "." ? [] : [{ x, y, color: letter === "o" ? hat.outline[0]! : hat.fabric[tone[letter]!]!, tone: letter === "o" ? undefined : tone[letter] }],
        ),
      );
      result = { pixels, bottom: hat.drawn.length - 1 };
    }
    if (hat && image && !hat.drawn) {
      const [y0, y1, x0, x1] = hat.box;
      const inside = (x: number, y: number) => x >= x0 && x < x1 && y >= y0 && y < y1;
      const body = new Set([...hat.fabric, ...hat.keep]);
      const allowed = (x: number, y: number) => hat.low && y >= hat.low.from ? hat.low.colors.includes(colorAt(image, x, y)) : body.has(colorAt(image, x, y));
      const seen = new Set<string>();
      const stack: [number, number][] = [hat.seed];
      const found: HatPixel[] = [];
      while (stack.length) {
        const [x, y] = stack.pop()!;
        const key = x + "," + y;
        if (seen.has(key) || !inside(x, y) || !allowed(x, y)) continue;
        seen.add(key);
        found.push({ x, y, color: colorAt(image, x, y) });
        stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
      }
      const outline = new Set(hat.outline);
      for (const pixel of [...found])
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
          const x = pixel.x + dx, y = pixel.y + dy;
          if (seen.has(x + "," + y) || !inside(x, y) || !outline.has(colorAt(image, x, y))) continue;
          seen.add(x + "," + y);
          found.push({ x, y, color: colorAt(image, x, y) });
        }
      if (hat.mirror !== undefined) {
        const mirror = hat.mirror;
        const half = found.filter((pixel) => pixel.x * 2 >= mirror);
        found.length = 0;
        found.push(...half, ...half.filter((pixel) => pixel.x * 2 > mirror).map((pixel) => ({ ...pixel, x: mirror - pixel.x })));
      }
      if (hat.stretch) {
        const { row, by } = hat.stretch;
        const band = found.filter((pixel) => pixel.y === row);
        for (const pixel of found) if (pixel.y < row) pixel.y -= by;
        for (let k = 1; k <= by; k++) found.push(...band.map((pixel) => ({ ...pixel, y: row - k })));
      }
      // 1 cor: o tom médio; num chapéu de 2 cores, o claro e o médio (o escuro é o contorno); senão, do claro ao escuro
      const pair = hat.fabric.length === 2 && !key.startsWith("hair:");
      const tones = new Map(hat.fabric.map((color, index) => [color, hat.tones?.[index] ?? (hat.fabric.length === 1 ? 1 : pair ? index : Math.round((index * 2) / (hat.fabric.length - 1)))]));
      for (const [color, tone] of Object.entries(hat.keepTones ?? {})) tones.set(Number(color), tone);
      for (const pixel of found) if (tones.has(pixel.color)) pixel.tone = tones.get(pixel.color);
      const bottom = Math.max(...found.filter((pixel) => body.has(pixel.color)).map((pixel) => pixel.y));
      // onde o tecido encostava em outra coisa da foto (o cabelo debaixo da aba), sem contorno: se ali ficar vazio, entra contorno
      const taken = new Set(found.map((pixel) => pixel.x + "," + pixel.y));
      const under = hat.mirror === undefined && !hat.stretch
        ? found.filter((pixel) => body.has(pixel.color)).flatMap((pixel) =>
            ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
              .map(([dx, dy]) => [pixel.x + dx, pixel.y + dy] as [number, number])
              .filter(([x, y]) => !taken.has(x + "," + y) && x >= 0 && y >= 0 && x < image.width && y < 64 && image.data[(y * image.width + x) * 4 + 3]! > 0),
          )
        : [];
      for (const pixel of found) pixel.color = hat.recolor?.[pixel.color] ?? pixel.color;
      for (const [x, y, color] of hat.add ?? []) {
        const at = found.findIndex((pixel) => pixel.x === x && pixel.y === y);
        if (at >= 0) found.splice(at, 1);
        found.push({ x, y, color });
      }
      const added = new Set((hat.add ?? []).map(([x, y]) => x + "," + y));
      result = { pixels: found, bottom, under: under.filter(([x, y]) => !added.has(x + "," + y)) };
    }
    extracted.set(key, result);
  }
  return extracted.get(key) ?? undefined;
}

/** Troca o cabelo e o boné (ou o chapéu) da foto de frente pelos escolhidos, nas cores escolhidas. */
function dressPhotoHead(image: RgbaImage, sheet: LookSheet, look: Look, hatRamp: readonly number[] | undefined, hairRamp: readonly number[] | undefined): RgbaImage {
  const player = PLAYER[sheet];
  const hatKey = look.cap >= 2 ? LOOK_HATS[look.cap]?.gfx?.replace("OBJ_EVENT_GFX_", "") : undefined;
  const ownStyle = styleGfx(look, "head")?.replace("OBJ_EVENT_GFX_", "");
  const styleKey = ownStyle && (HAIR_LIKE[ownStyle] ?? ownStyle);
  const newHat = hatKey && hatKey !== player?.hat && PHOTO_HATS[hatKey] ? hatKey : undefined;
  // sem chapéu (Nenhum ou outro chapéu), o cabelo aparece: o escolhido ou, no Original, um parecido com o do jogador
  // os cabelos sem foto de frente parecida: um comprido (o da Beauty) ou um curto (o do Cooltrainer ♂) nas cores dele
  const generic = styleKey && styleKey !== player?.hat && LONG_HAIR.has("OBJ_EVENT_GFX_" + styleKey) ? player?.long : player?.bare;
  const hairKey = styleKey && PHOTO_HAIR[styleKey] ? styleKey : styleKey || look.cap === 1 || newHat ? generic : undefined;
  if (!player || image.width !== 64 || image.height < 64 || (!newHat && look.cap !== 1 && !styleKey)) return image;
  const own = extractHat(player.hat);
  const next = newHat ? extractHat(newHat) : undefined;
  const hair = hairKey ? extractHat("hair:" + hairKey) : undefined;
  if (!own) return image;
  const keepOwnHat = !newHat && look.cap !== 1;
  const data = new Uint8Array(image.data);
  const at = (x: number, y: number) => (y * image.width + x) * 4;
  const alpha = (x: number, y: number) => x >= 0 && y >= 0 && x < image.width && y < 64 && data[at(x, y) + 3]! > 0;
  const put = (x: number, y: number, color: number) => {
    if (x < 0 || y < 0 || x >= image.width || y >= 64) return;
    data.set([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff, 255], at(x, y));
  };
  const ownHat = new Set(own.pixels.map((pixel) => pixel.x + "," + pixel.y));
  // sai o chapéu do jogador
  if (!keepOwnHat) for (const pixel of own.pixels) data[at(pixel.x, pixel.y) + 3] = 0;
  const covered = new Set<string>();
  const hatCovered = new Set<string>();
  const drawnOutline = new Set<string>();
  const toned = new Set<string>();
  if (keepOwnHat) for (const key of ownHat) hatCovered.add(key);
  const hatTop = new Map<number, number>();
  const hatBottom = new Map<number, number>();
  // a linha de cima do chapéu; fora dele, desce em diagonal a partir do alto da copa (o cabelo cai dos lados do chapéu)
  const limit = (x: number) => {
    if (!hatTop.size) return -1;
    const columns = [...hatTop.keys()];
    const first = Math.min(...columns), last = Math.max(...columns);
    const top = Math.min(...hatTop.values());
    // dos lados do chapéu, o cabelo só começa perto da beira de baixo dele (não sobe como um chifre do lado de um boné pequeno)
    const away = x < first ? first - x : x - last;
    // o cabelo comprido sobe rente ao chapéu, em diagonal (não fica como duas asas cortadas retas)
    const side = (hatBottom.get(x < first ? first : last) ?? top) + (shortHair ? 1 : Math.min(away, 3) - 2);
    const free = hairKey !== undefined && PHOTO_HAIR[hairKey]?.free;
    // o rabo de cavalo sai de trás do chapéu: em cima da aba (fina) que passa do lado da cabeça, ele continua preso nela
    if (free && x > player.center && hatTop.has(x) && hatBottom.get(x)! - hatTop.get(x)! <= 2) return -1;
    return hatTop.get(x) ?? (free ? -1 : Math.max(top + (x < first ? first - x : x - last), side));
  };
  // cabelo curto debaixo de um chapéu novo fica rente a ele: nada mais que um pixel para fora dos lados do chapéu e
  // nada abaixo dos olhos (sem mecha solta do lado do rosto, no ombro ou no meio da bochecha)
  const shortHair = newHat !== undefined && hairKey !== undefined && hairKey !== "BEAUTY" && !PHOTO_HAIR[hairKey]?.free && !(styleKey && LONG_HAIR.has("OBJ_EVENT_GFX_" + styleKey));
  const tooLow = (x: number, y: number) => {
    if (!shortHair || !hatTop.size) return false;
    const columns = [...hatTop.keys()];
    const first = Math.min(...columns), last = Math.max(...columns);
    // o gorro do Chef (desenhado) já tem a largura da cabeça: do lado da faixa e debaixo da copa, nada de cabelo (não vira fone)
    if (newHat && PHOTO_HATS[newHat]!.drawn && y <= Math.max(...hatBottom.values()) && (x < first || x > last || y > hatBottom.get(x)!)) return true;
    return y > player.eye || x < first - 1 || x > last + 1;
  };
  // o cabelo, pelos olhos: na testa e em volta da cabeça (o rosto do jogador fica)
  if (hair && hairKey) {
    const source = PHOTO_HAIR[hairKey]!;
    const dx = player.center - source.center;
    const dy = player.eye - source.eye;
    // o cabelo do jogador (no Original) fica na cor dele; o de outro personagem, na cor do estilo ou na escolhida
    const hairColors = hairRamp ?? (styleKey ? undefined : player.hair);
    for (const pixel of hair.pixels) {
      const x = pixel.x + dx, y = pixel.y + dy;
      if (y >= player.eye - 1 && alpha(x, y) && !ownHat.has(x + "," + y)) continue;
      if (keepOwnHat && ownHat.has(x + "," + y)) continue;
      if (source.drawn && pixel.tone === undefined && alpha(x, y) && !ownHat.has(x + "," + y)) continue;
      put(x, y, pixel.tone !== undefined && hairColors ? hairColors[pixel.tone] ?? hairColors[hairColors.length - 1]! : pixel.color);
      covered.add(x + "," + y);
      if (pixel.tone !== undefined) toned.add(x + "," + y);
    }
    // a faixa (sem chapéu): 2 linhas no alto da cabeça, acima da franja, na largura da cabeça
    const bare = ownStyle && !newHat && !keepOwnHat;
    const band = bare ? HAIR_BAND[ownStyle] : undefined;
    if (band) {
      let face = 0;
      while (face < player.eye && (!alpha(player.center, face) || covered.has(player.center + "," + face))) face++;
      // na largura da cabeça: do rosto, 3 pixels para cada lado
      const skin = [...Array(image.width).keys()].filter((x) => alpha(x, player.eye + 1) && !covered.has(x + "," + (player.eye + 1)) && Math.abs(x - player.center) < 12);
      const [left, right] = [Math.min(...skin) - 3, Math.max(...skin) + 3];
      for (const [row, color] of [[face - band.from, band.colors[0]], [face - band.from + 1, band.colors[1]]] as const)
        for (let x = left; x <= right; x++) if (toned.has(x + "," + row)) put(x, row, color);
    }
    // o coque: em cima do cabelo, no meio da cabeça
    const bun = bare ? HAIR_BUN[ownStyle] : undefined;
    if (bun) {
      let top = 0;
      while (top < player.eye && !covered.has(player.center + "," + top)) top++;
      BUN.forEach((row, y) =>
        [...row].forEach((letter, x) => {
          if (letter === ".") return;
          const px = player.center - 3 + x, py = top - BUN.length + 1 + y;
          put(px, py, letter === "o" ? 0x000000 : letter === "R" ? bun[0] : bun[1]);
          covered.add(px + "," + py);
        }),
      );
    }
  }
  // o chapéu novo, pela aba e pelo meio do rosto; o cabelo que passava acima dele (e acima da diagonal dos lados) some
  const dx = next && newHat ? PHOTO_HATS[player.hat]!.center - PHOTO_HATS[newHat]!.center : 0;
  const dy = next && newHat ? own.bottom - next.bottom : 0;
  const onHead = next && newHat ? next.pixels : keepOwnHat && hair ? own.pixels : [];
  if (onHead.length) {
    for (const pixel of onHead) {
      hatTop.set(pixel.x + dx, Math.min(hatTop.get(pixel.x + dx) ?? 99, pixel.y + dy));
      hatBottom.set(pixel.x + dx, Math.max(hatBottom.get(pixel.x + dx) ?? -1, pixel.y + dy));
    }
    const cleared = new Set<string>();
    for (const key of [...covered]) {
      const [x, y] = key.split(",").map(Number) as [number, number];
      if (y < limit(x) || tooLow(x, y)) {
        cleared.add(key);
        // volta o que a foto tinha ali (o cabelo do próprio jogador), ou vazio onde era o chapéu dele
        if (ownHat.has(key)) data[at(x, y) + 3] = 0;
        else data.set(image.data.subarray(at(x, y), at(x, y) + 4), at(x, y));
        covered.delete(key);
      }
    }
    // o cabelo cortado ganha contorno onde ficou exposto
    const exposed = [...covered].filter((key) => {
      const [x, y] = key.split(",").map(Number) as [number, number];
      return [[0, -1], [-1, 0], [1, 0]].some(([ox, oy]) => cleared.has(x + ox! + "," + (y + oy!)) && !alpha(x + ox!, y + oy!));
    });
    for (const key of exposed) {
      const [x, y] = key.split(",").map(Number) as [number, number];
      put(x, y, 0x000000);
      drawnOutline.add(key);
    }
    // e o cabelo curto que parou na altura dos olhos fecha por baixo
    const below = [...covered].map((key) => key.split(",").map(Number) as [number, number]).filter(([x, y]) => tooLow(x, y + 1) && cleared.has(x + "," + (y + 1)) && !alpha(x, y + 1) && !(y >= hatTop.get(x)! && y <= hatBottom.get(x)!));
    for (const [x, y] of below) {
      put(x, y + 1, 0x000000);
      drawnOutline.add(x + "," + (y + 1));
      covered.add(x + "," + (y + 1));
    }
  }
  // com a cor escolhida, o contorno colorido do chapéu escurece junto com ela (o verde do Camper não fica em volta do vermelho)
  const newOutline = newHat ? new Set(PHOTO_HATS[newHat]!.outline.map((color) => PHOTO_HATS[newHat]!.recolor?.[color] ?? color)) : new Set<number>();
  const outlineColor = (color: number) => (hatRamp && newOutline.has(color) && colorful(color) ? mix(hatRamp[2]!, 0x000000, 0.4) : color);
  if (next && newHat) {
    for (const pixel of next.pixels) {
      put(pixel.x + dx, pixel.y + dy, pixel.tone !== undefined && hatRamp ? hatRamp[pixel.tone]! : outlineColor(pixel.color));
      covered.add(pixel.x + dx + "," + (pixel.y + dy));
      hatCovered.add(pixel.x + dx + "," + (pixel.y + dy));
    }
  }
  // onde o chapéu de antes estava e nada novo cobre: dentro da cabeça, cabelo; na beira, contorno
  if (!keepOwnHat) {
    const fill = hairRamp ?? player.hair;
    // com chapéu novo, o que sobra do antigo acima da aba e fora dele fica vazio (não vira um calombo de cabelo)
    const above = (pixel: HatPixel) => newHat !== undefined && pixel.y < limit(pixel.x);
    const left = own.pixels.filter((pixel) => !covered.has(pixel.x + "," + pixel.y));
    const inHead = (x: number, y: number) =>
      [...Array(8).keys()].some((k) => alpha(x, y + 1 + k)) && [...Array(x).keys()].some((k) => alpha(k, y)) && [...Array(image.width - x - 1).keys()].some((k) => alpha(x + 1 + k, y));
    for (const pixel of [...left].sort((a, b) => b.y - a.y)) if (!above(pixel) && !alpha(pixel.x, pixel.y) && inHead(pixel.x, pixel.y)) put(pixel.x, pixel.y, pixel.y > player.eye ? fill[fill.length - 1]! : fill[1]!);
    const solid = (x: number, y: number) => {
      if (!alpha(x, y) || hatCovered.has(x + "," + y)) return false;
      const i = at(x, y);
      return data[i]! + data[i + 1]! + data[i + 2]! > 120;
    };
    const edge = left.filter((pixel) => !alpha(pixel.x, pixel.y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => solid(pixel.x + dx!, pixel.y + dy!)));
    for (const pixel of edge) {
      put(pixel.x, pixel.y, 0x000000);
      drawnOutline.add(pixel.x + "," + pixel.y);
    }
  }
  // a mecha comprida da Leaf, que saía debaixo da aba dela, não sobe atrás de um chapéu menor (não vira um chifre do lado
  // dele): à direita do chapéu, ela começa na linha do cabelo em volta, e o alto dela fecha com contorno
  if (sheet === "leaf_front" && newHat && hatTop.size) {
    const last = Math.max(...hatTop.keys());
    const lock = (x: number, y: number) => x > last && y < player.eye && y < limit(x) && alpha(x, y) && !hatCovered.has(x + "," + y) && !covered.has(x + "," + y);
    const cut: [number, number][] = [];
    for (let y = 0; y < player.eye; y++) for (let x = last + 1; x < image.width; x++) if (lock(x, y)) cut.push([x, y]);
    for (const [x, y] of cut) data[at(x, y) + 3] = 0;
    const light = (x: number, y: number) => alpha(x, y) && !hatCovered.has(x + "," + y) && brightness(colorAt({ width: image.width, height: 64, data }, x, y)) >= 90;
    const cutSet = new Set(cut.map(([x, y]) => x + "," + y));
    const rim = [...cutSet].flatMap((key) => {
      const [x, y] = key.split(",").map(Number) as [number, number];
      return ([[0, 1], [1, 0], [-1, 0]] as const).map(([ox, oy]) => [x + ox, y + oy] as [number, number]).filter(([nx, ny]) => light(nx, ny));
    });
    for (const [x, y] of rim) {
      put(x, y, 0x000000);
      drawnOutline.add(x + "," + y);
    }
  }
  // sem chapéu, o cabelo novo é a silhueta da cabeça: o que sobrou da foto (o chapéu ou o cabelo de antes) fora dele,
  // linha por linha, sai
  if (hair && !newHat && !keepOwnHat) {
    const cut: [number, number][] = [];
    for (let y = 0; y < player.eye - 1; y++) {
      const xs = [...Array(image.width).keys()].filter((x) => covered.has(x + "," + y));
      const [from, to] = xs.length ? [Math.min(...xs), Math.max(...xs)] : [player.center, player.center - 1];
      for (let x = player.center - 14; x <= player.center + 14; x++)
        if ((x < from || x > to) && alpha(x, y)) {
          data[at(x, y) + 3] = 0;
          cut.push([x, y]);
        }
    }
    // o que ficou embaixo do corte (a mecha da foto) fecha por cima com contorno
    for (const [x, y] of cut)
      if (!alpha(x, y) && alpha(x, y + 1) && brightness(colorAt({ width: image.width, height: 64, data }, x, y + 1)) >= 90) {
        put(x, y, 0x000000);
        drawnOutline.add(x + "," + y);
      }
  }
  if (hair) {
    // o cabelo novo sempre fecha com contorno preto onde encosta no fundo (algumas fotos usam um tom do cabelo na beira)
    const rim: string[] = [];
    for (const key of covered) {
      if (hatCovered.has(key)) continue;
      const [x, y] = key.split(",").map(Number) as [number, number];
      if (brightness(colorAt({ width: image.width, height: 64, data }, x, y)) < 90) continue;
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
        if (y + oy < player.eye && !alpha(x + ox, y + oy) && x + ox >= 0 && x + ox < image.width && y + oy >= 0) rim.push(x + ox + "," + (y + oy));
    }
    for (const key of rim) {
      const [x, y] = key.split(",").map(Number) as [number, number];
      put(x, y, 0x000000);
      covered.add(key);
    }
  }
  // a aba que na foto do treinador ficava sobre o cabelo dele e aqui ficou na beira fecha com o contorno do chapéu
  if (next && newHat)
    for (const [ux, uy] of next.under ?? []) {
      const x = ux + dx, y = uy + dy;
      if (alpha(x, y) || x < 0 || y < 0 || x >= image.width) continue;
      const hat = PHOTO_HATS[newHat]!;
      put(x, y, outlineColor(hat.recolor?.[hat.outline[0]!] ?? hat.outline[0]!));
      hatCovered.add(x + "," + y);
    }
  // acabamento em volta do chapéu: os buracos de um pixel no cabelo viram cabelo, e o contorno que ficou por dentro
  // (cercado dos 4 lados) também
  const hairFill = (hairRamp ?? player.hair)[1]!;
  for (let pass = 0; pass < 2; pass++)
    for (let y = 0; y < player.eye - 1; y++)
      for (let x = 1; x < image.width - 1; x++) {
        const key = x + "," + y;
        if (hatCovered.has(key)) continue;
        if (!alpha(x, y) && alpha(x - 1, y) && alpha(x + 1, y) && alpha(x, y + 1) && (ownHat.has(key) || covered.has(key))) {
          // aberto por cima, é a beira da cabeça: fecha com contorno
          if (alpha(x, y - 1)) put(x, y, hairFill);
          else {
            put(x, y, 0x000000);
            drawnOutline.add(key);
          }
          continue;
        }
        if (drawnOutline.has(key) && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([ox, oy]) => alpha(x + ox!, y + oy!))) {
          put(x, y, hairFill);
          drawnOutline.delete(key);
        }
      }
  // os pixels soltos que sobraram em volta da cabeça (presos por um lado só) saem
  for (let changed = true; changed; ) {
    changed = false;
    for (let y = 0; y <= own.bottom + 2; y++)
      for (let x = 0; x < image.width; x++) {
        const key = x + "," + y;
        const same = data.subarray(at(x, y), at(x, y) + 4).every((value, index) => value === image.data[at(x, y) + index]);
        if (!alpha(x, y) || hatCovered.has(key) || (same && !ownHat.has(key))) continue;
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([ox, oy]) => alpha(x + ox!, y + oy!)).length > 1) continue;
        data[at(x, y) + 3] = 0;
        changed = true;
      }
  }
  // os buracos de um pixel que o cabelo novo deixou (cercado dos 4 lados) ganham a cor que mais aparece em volta
  for (let y = 1; y < player.eye + 8; y++)
    for (let x = 1; x < image.width - 1; x++) {
      if (alpha(x, y) || image.data[at(x, y) + 3]) continue;
      const around = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([ox, oy]) => (alpha(x + ox, y + oy) ? colorAt({ width: image.width, height: 64, data }, x + ox, y + oy) : -1));
      // um vão de um pixel aberto só por cima (entre o cabelo e a aba) fecha com contorno
      if (around.indexOf(-1) === 3 && around.lastIndexOf(-1) === 3) {
        put(x, y, 0x000000);
        continue;
      }
      if (around.includes(-1)) continue;
      const tally = new Map<number, number>();
      for (const color of around) tally.set(color, (tally.get(color) ?? 0) + 1);
      const best = [...tally].sort((a, b) => b[1] - a[1] || brightness(a[0]) - brightness(b[0]))[0]![0];
      put(x, y, best);
    }
  // os pedaços soltos (cabelo novo que ficou separado da cabeça) saem; o que a foto já tinha solto fica
  const seen = new Set<number>();
  for (let start = 0; start < image.width * 64; start++) {
    if (seen.has(start) || !data[start * 4 + 3]) continue;
    const piece: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const index = stack.pop()!;
      piece.push(index);
      const x = index % image.width, y = Math.floor(index / image.width);
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
        const next = ny * image.width + nx;
        if (nx < 0 || ny < 0 || nx >= image.width || ny >= 64 || seen.has(next) || !alpha(nx, ny)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    const drawnHere = piece.some((index) => [0, 1, 2, 3].some((k) => data[index * 4 + k] !== image.data[index * 4 + k]));
    if (piece.length <= 8 && drawnHere) for (const index of piece) data[index * 4 + 3] = 0;
  }
  return { width: image.width, height: image.height, data };
}

/**
 * Com um cabelo curto, a Leaf perde as mechas compridas que caem atrás do ombro direito e do lado do rosto (o braço e o
 * pescoço dela já estão desenhados por baixo): o cabelo da máscara de `data/look/leaf_front.txt` abaixo da cabeça. Onde a mecha encostava no corpo entra
 * contorno, e o contorno que era só da mecha sai.
 */
/** De onde as mechas começam a cair: 2 linhas abaixo dos olhos, ou já na altura dos olhos à direita do rosto. */
const LEAF_LOCK = { below: 21, side: { from: 17, x: 36 }, top: [[39, 16], [40, 16], [41, 16]] as [number, number][] };
function cutLocks(raw: RgbaImage, painted: RgbaImage): void {
  const data = painted.data;
  const at = (x: number, y: number) => (y * raw.width + x) * 4;
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < raw.width && y < 64 && data[at(x, y) + 3]! > 0;
  const dark = (x: number, y: number) => data[at(x, y)]! + data[at(x, y) + 1]! + data[at(x, y) + 2]! < 90;
  const lock = new Set<string>();
  const hat = new Set(extractHat(PLAYER.leaf_front!.hat)?.pixels.map((pixel) => pixel.x + "," + pixel.y));
  lookMask("leaf_front")?.rows.forEach((row, y) => {
    [...row].forEach((letter, x) => {
      if (letter === "a" && (y >= LEAF_LOCK.below || (y >= LEAF_LOCK.side.from && x >= LEAF_LOCK.side.x))) lock.add(x + "," + y);
    });
  });
  // o alto da mecha, logo abaixo da aba do chapéu
  for (const [x, y] of LEAF_LOCK.top) lock.add(x + "," + y);
  for (const key of lock) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    data[at(x, y) + 3] = 0;
  }
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  const around = [...sides, [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
  // o contorno que só separava a mecha do fundo sai
  for (let pass = 0; pass < 2; pass++)
    for (let y = 16; y <= 37; y++)
      for (let x = 20; x < raw.width; x++)
        if (opaque(x, y) && dark(x, y) && around.some(([dx, dy]) => lock.has(x + dx + "," + (y + dy))) && !sides.some(([dx, dy]) => opaque(x + dx, y + dy) && !dark(x + dx, y + dy)))
          data[at(x, y) + 3] = 0;
  // onde o corpo ficou exposto, contorno (o chapéu não conta: ele pode sair e deixar o contorno solto)
  for (const key of lock) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    if (sides.some(([dx, dy]) => opaque(x + dx, y + dy) && !dark(x + dx, y + dy) && !hat.has(x + dx + "," + (y + dy))) && !sides.every(([dx, dy]) => opaque(x + dx, y + dy)))
      data.set([0, 0, 0, 255], at(x, y));
  }
  // os pedacinhos do contorno da mecha que ficaram soltos saem
  const seen = new Set<number>();
  for (let start = 16 * raw.width; start < 40 * raw.width; start++) {
    if (seen.has(start) || !data[start * 4 + 3]) continue;
    const piece = [start];
    seen.add(start);
    for (let i = 0; i < piece.length; i++) {
      const x = piece[i]! % raw.width, y = Math.floor(piece[i]! / raw.width);
      for (const [dx, dy] of sides) {
        const next = (y + dy) * raw.width + x + dx;
        if (opaque(x + dx, y + dy) && !seen.has(next)) {
          seen.add(next);
          piece.push(next);
        }
      }
    }
    if (piece.length <= 10) for (const index of piece) data[index * 4 + 3] = 0;
  }
  // um pixel vazio cercado pelos quatro lados (onde a mecha passava entre dois contornos) vira contorno
  for (const key of lock) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    if (!opaque(x, y) && sides.every(([dx, dy]) => opaque(x + dx, y + dy))) data.set([0, 0, 0, 255], at(x, y));
  }
}

/** Uma foto do jogador com o visual inteiro: as cores (as escolhidas e as dos estilos) e, de frente, o chapéu escolhido. */
export function dressPicture(image: RgbaImage, target: { sheet: LookSheet; frameHeight?: number }, chosen: Look, file?: string): RgbaImage {
  // a própria roupa, o próprio chapéu e (com ele) o próprio cabelo são o desenho original da foto, pixel a pixel
  const own = "OBJ_EVENT_GFX_" + (target.sheet.startsWith("red") ? "RED_NORMAL" : "GREEN_NORMAL");
  const ownHat = chosen.cap === 0 || LOOK_HATS[chosen.cap]?.gfx === own;
  const look: Look = {
    ...chosen,
    body: styleGfx(chosen, "body") === own ? 0 : chosen.body,
    cap: ownHat ? 0 : chosen.cap,
    head: ownHat && styleGfx(chosen, "head") === own ? 0 : chosen.head,
  };
  const dressed = dressColors(image, target, look, file);
  return COLOR_PARTS.some((part) => look[part]) ? keepEdges(dressed, dressColors(image, target, { ...look, ...UNCOLORED }, file)) : dressed;
}

function dressColors(image: RgbaImage, target: { sheet: LookSheet; frameHeight?: number }, look: Look, file?: string): RgbaImage {
  const front = target.sheet === "red_front" || target.sheet === "leaf_front";
  // na foto de frente, o cabelo do Red e o da Leaf ficam nas cores da foto deles (as do boneco do mapa são outras)
  const photoHair = { OBJ_EVENT_GFX_RED_NORMAL: PLAYER.red_front, OBJ_EVENT_GFX_GREEN_NORMAL: PLAYER.leaf_front }[styleGfx(look, "head") ?? ""]?.hair;
  const ramps = styleRamps(look, false, true);
  if (front && photoHair && !SWATCHES.hair[look.hair]?.ramp) ramps.hair = photoHair;
  const bare = bareBack(look, target.sheet);
  if (bare) ramps.top = bare;
  // o próprio chapéu escolhido de volta fica nas cores da foto (a aba azul do chapéu da Leaf não vira cinza)
  if (front && !SWATCHES.hat[look.hat]?.ramp && LOOK_HATS[look.cap]?.gfx === "OBJ_EVENT_GFX_" + PLAYER[target.sheet]?.hat) delete ramps.hat;
  const colored = applyLookSheet(image, target, look, ramps);
  if (target.sheet === "red_back" || target.sheet === "leaf_back") return dressBack(image, colored, target.sheet, look, file);
  if (!front) return colored;
  const painted = sleeves(image, colored, target.sheet, look);
  const head = styleGfx(look, "head");
  // o rabo de cavalo da Cooltrainer ♀ já é o cabelo comprido: as mechas da Leaf saem para não ficarem dois volumes
  const ponytail = PHOTO_HAIR[head?.replace("OBJ_EVENT_GFX_", "") ?? ""]?.free;
  if (target.sheet === "leaf_front" && head && (!LONG_HAIR.has(head) || ponytail) && image.width === 64) cutLocks(image, painted);
  // o chapéu de outra foto fica nas cores dela, a menos que a cor tenha sido escolhida
  return dressPhotoHead(painted, target.sheet, look, SWATCHES.hat[look.hat]?.ramp ?? undefined, SWATCHES.hair[look.hair]?.ramp ?? ramps.hair);
}
