import { existsSync, readFileSync } from "node:fs";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { LOOK_HATS, lookMask, styleGfx, SWATCHES, type Look, type LookPart, type LookSheet } from "./look.js";

/**
 * Cabelo e chapéu de outros personagens, em camadas por cima do rosto do jogador (como os cosméticos do PokeMMO).
 * data/look/estilos.txt diz, em cada um dos 9 quadros de cada personagem, o que é chapéu (H) e o que é cabelo (A: o
 * alto da cabeça, com a testa e o contorno, e o cabelo que desce ao lado do rosto). As camadas se alinham pelos olhos.
 */
interface StyleMask {
  eye: number;
  rows: string[];
}

const MASK_TOP = 6;
const PLAYER_EYE = 21;
const FACING = [0, 1, 2, 0, 0, 1, 1, 2, 2];
// quem tinha chapéu ganha, embaixo do cabelo que aparecia, o alto da cabeça destes (de menino e de menina)
const DOME = { male: "OBJ_EVENT_GFX_TEACHY_TV_HOST", female: "OBJ_EVENT_GFX_LASS" };
const FEMALE = new Set(["OBJ_EVENT_GFX_GREEN_NORMAL", "OBJ_EVENT_GFX_PICNICKER", "OBJ_EVENT_GFX_ROCKET_F"]);
/** Os cabelos compridos: com eles a Leaf fica com o cabelo dela nas costas (na cor nova); com os outros, ali vai a jaqueta. */
export const LONG_HAIR = new Set([
  "OBJ_EVENT_GFX_GREEN_NORMAL",
  "OBJ_EVENT_GFX_PICNICKER",
  "OBJ_EVENT_GFX_LASS",
  "OBJ_EVENT_GFX_BEAUTY",
  "OBJ_EVENT_GFX_COOLTRAINER_F",
  "OBJ_EVENT_GFX_CHANNELER",
  "OBJ_EVENT_GFX_CRUSH_GIRL",
  "OBJ_EVENT_GFX_SWIMMER_F_LAND",
  "OBJ_EVENT_GFX_ROCKET_F",
  "OBJ_EVENT_GFX_LORELEI",
  "OBJ_EVENT_GFX_DAISY",
]);
const SKIN = new Map<number, 0 | 1>([
  [0xffc594, 0],
  [0xffd5b4, 0],
  [0xf6bd94, 0],
  [0xde9473, 1],
]);
const OUTLINE = new Set([0x000000, 0x7b4141]);
/** O cabelo do Red sem o boné, do claro ao escuro: o castanho que aparece embaixo do boné no mapa, com a sombra da foto de costas. */
const RED_HAIR = [0xac7b41, 0x7b4141, 0x5a4129];
// a cor do cabelo de quem não mostra cabelo nenhum embaixo do chapéu (a da foto dele no jogo), do claro ao escuro
const HIDDEN_HAIR: Record<string, number[]> = {
  OBJ_EVENT_GFX_BUG_CATCHER: [0xb47b4a, 0x835231, 0x4a2920],
  OBJ_EVENT_GFX_HIKER: [0x8b6239, 0x5a3920, 0x311808],
  OBJ_EVENT_GFX_SAILOR: [0x6a6a7b, 0x39394a, 0x18181f],
  OBJ_EVENT_GFX_GENTLEMAN: [0xc5c5d5, 0x8b8b94, 0x4a4a5a],
  OBJ_EVENT_GFX_FISHER: [0x8b6239, 0x5a3920, 0x311808],
  OBJ_EVENT_GFX_SWIMMER_M_LAND: [0x6a6a7b, 0x39394a, 0x18181f],
  OBJ_EVENT_GFX_ROCKET_M: [0x5a5a8b, 0x393962, 0x20203a],
  OBJ_EVENT_GFX_CHEF: [0xb47b4a, 0x835231, 0x4a2920],
  OBJ_EVENT_GFX_CAPTAIN: [0xeeeeff, 0xc5c5d5, 0x8b8b94],
  // quem mostra só um tom de cabelo embaixo do boné: esse tom no meio, com o brilho e a sombra dele
  OBJ_EVENT_GFX_YOUNGSTER: [0x8b5a4a, 0x4a3131, 0x291818],
  OBJ_EVENT_GFX_CAMPER: [0x8b8341, 0x525220, 0x292910],
  OBJ_EVENT_GFX_POLICEMAN: [0x8b5a4a, 0x4a3131, 0x291818],
};

let styleMasks: Map<string, StyleMask> | undefined;

export function styleMask(gfx: string): StyleMask | undefined {
  if (!styleMasks) {
    styleMasks = new Map();
    const file = paths.resolve("data/look/estilos.txt");
    if (existsSync(file)) {
      let current: StyleMask | undefined;
      for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
        const head = /^estilo (\S+) olhos (\d+)$/.exec(line);
        if (head) styleMasks.set("OBJ_EVENT_GFX_" + head[1], (current = { eye: Number(head[2]), rows: [] }));
        else if (current && line && !line.startsWith("#")) current.rows.push(line);
      }
    }
  }
  return styleMasks.get(gfx);
}

/** Um quadro (16×32) de uma folha de 9 quadros e a máscara dele. */
export interface StyleSource {
  gfx: string;
  sheet: RgbaImage;
}

/** keep: um enfeite no cabelo (K em estilos.txt), que fica na cor dele quando o cabelo muda de cor */
type Pixel = { x: number; y: number; color: number; keep?: boolean };

function letterAt(mask: StyleMask, index: number, x: number, y: number): string {
  return mask.rows[y - MASK_TOP]?.[index * 16 + x] ?? ".";
}

function pixels(source: StyleSource, index: number, letter: "A" | "H" | "X", fromOwn?: RgbaImage): Pixel[] {
  // P: pele por cima de algo que não é cabelo (os óculos do Super Nerd viram testa)
  const letters = letter === "A" ? ["A", "P", "K"] : [letter];
  const mask = styleMask(source.gfx);
  if (!mask) return [];
  const image = fromOwn ?? source.sheet;
  const ox = fromOwn ? 0 : index * 16;
  const dy = fromOwn ? 0 : PLAYER_EYE - mask.eye;
  const out: Pixel[] = [];
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 16; x++) {
      const found = letterAt(mask, index, x, y);
      if (!letters.includes(found)) continue;
      const i = (y * image.width + ox + x) * 4;
      if (!image.data[i + 3]) continue;
      const color = (image.data[i]! << 16) | (image.data[i + 1]! << 8) | image.data[i + 2]!;
      // a armação na beira do boneco é o contorno dele e continua contorno
      const edge = found === "P" && OUTLINE.has(color) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const nx = x + dx!, ny = y + dy!; return nx < 0 || nx >= 16 || ny < 0 || ny >= 32 || !image.data[(ny * image.width + ox + nx) * 4 + 3]; });
      out.push({ x, y: y + dy, color: found === "P" && !edge ? 0xffd5b4 : color, ...(found === "K" && { keep: true }) });
    }
  return out;
}

const light = (color: number) => ((color >> 16) & 0xff) * 3 + ((color >> 8) & 0xff) * 6 + (color & 0xff);

/** O tom (0 claro, 1 médio, 2 escuro) de cada cor, pela claridade. */
function tonesOf(colors: Iterable<number>): Map<number, 0 | 1 | 2> {
  const sorted = [...new Set(colors)].sort((a, b) => light(b) - light(a));
  return new Map(sorted.map((color, index) => [color, (sorted.length === 1 ? 1 : Math.min(2, Math.floor((index * 3) / sorted.length))) as 0 | 1 | 2]));
}

/** Troca as cores (fora o contorno e a pele) pelos 3 tons de ramp. */
function recolor(layer: Pixel[], ramp: readonly number[] | null, skin: readonly number[]): Pixel[] {
  const tones = tonesOf(layer.filter((pixel) => !pixel.keep && !OUTLINE.has(pixel.color) && !SKIN.has(pixel.color)).map((pixel) => pixel.color));
  return layer.map((pixel) => {
    if (pixel.keep) return pixel;
    const skinTone = SKIN.get(pixel.color);
    if (skinTone !== undefined) return { ...pixel, color: skin[skinTone]! };
    const tone = tones.get(pixel.color);
    return ramp && tone !== undefined ? { ...pixel, color: ramp[tone]! } : pixel;
  });
}

/** As cores de cabelo de uma camada, do claro ao escuro (para pintar o alto da cabeça de quem tinha chapéu). */
function hairRamp(layer: Pixel[]): number[] | null {
  const tones = tonesOf(layer.filter((pixel) => !pixel.keep && !OUTLINE.has(pixel.color) && !SKIN.has(pixel.color)).map((pixel) => pixel.color));
  if (!tones.size) return null;
  const ramp: number[] = [];
  for (const [color, tone] of tones) if (ramp[tone] === undefined) ramp[tone] = color;
  ramp[0] ??= ramp[1] ?? ramp[2]!;
  ramp[1] ??= ramp[0]!;
  ramp[2] ??= ramp[1]!;
  return ramp;
}

/**
 * As cores de cada chapéu que a cor escolhida pinta (o tecido); o resto (a frente branca do boné do Red, a fita do
 * Gentleman, o distintivo do Policial, a faixa do chapéu de palha) fica na cor do jogo, como no boné do próprio jogador.
 */
const HAT_MAIN: Record<string, number[]> = {
  RED_NORMAL: [0xff6a4a, 0xc53939, 0x6a2929],
  GREEN_NORMAL: [0xeeeeff, 0xb4b4d5],
  YOUNGSTER: [0xffde4a, 0xd5ac20, 0x836200],
  BUG_CATCHER: [0xffd5b4, 0xf6bd94, 0xde9473, 0xa48320, 0x525220],
  CAMPER: [0x83cd31, 0x398b00, 0x204110],
  PICNICKER: [0x83cd31, 0x398b00, 0x204110],
  HIKER: [0xcdac62, 0x7b7341, 0x393918],
  SAILOR: [0xffffff, 0xc5c5d5, 0x8b8b94],
  GENTLEMAN: [0xcdac62, 0x7b7341, 0x393918],
  FISHER: [0xe66a4a, 0x943929, 0x521000],
  SWIMMER_M_LAND: [0xffffff, 0xc5c5d5, 0x8b8b94],
  ROCKET_M: [0x8b8b94, 0x4a4a5a, 0x393918],
  ROCKET_F: [0x8b8b94, 0x4a4a5a, 0x393918],
  CHEF: [0xffffff, 0xc5c5d5, 0x8b8b94],
  CAPTAIN: [0xffffff, 0xc5c5d5, 0x8b8b94],
  POLICEMAN: [0x6a52bd, 0x413962],
};

/** Pinta um chapéu: o tecido com os 3 tons escolhidos, a pele embaixo da aba com a pele do jogador e o resto como está. */
function paintHat(layer: Pixel[], gfx: string, ramp: readonly number[] | null, skin: readonly number[]): Pixel[] {
  const main = HAT_MAIN[gfx.replace("OBJ_EVENT_GFX_", "")];
  if (!main) return recolor(layer, ramp, skin);
  const tones = tonesOf(main);
  return layer.map((pixel) => {
    const tone = tones.get(pixel.color);
    if (tone !== undefined) return ramp ? { ...pixel, color: ramp[tone]! } : pixel;
    const skinTone = SKIN.get(pixel.color);
    return skinTone !== undefined ? { ...pixel, color: skin[skinTone]! } : pixel;
  });
}

const BODY_PARTS: Record<string, "top" | "bottom" | "shoes" | "skin" | "bag" | "cape"> = { T: "top", X: "cape", J: "cape", B: "bottom", F: "shoes", S: "skin", G: "bag" };

/** A jaqueta embaixo do cabelo comprido ou da barba: a da mesma coluna logo abaixo ou, na beira, a mais perto abaixo. */
function jacketBelow(mask: StyleMask, index: number, x: number, y: number): [number, number] | undefined {
  for (let below = y + 1; below < 32; below++) {
    const next = letterAt(mask, index, x, below);
    if (next === "T") return [x, below];
    if (next !== "X" && next !== "J") break;
  }
  for (let below = y + 1; below < Math.min(32, y + 4); below++)
    for (let distance = 1; distance < 6; distance++)
      for (const column of [x - distance, x + distance])
        if (column >= 0 && column < 16 && letterAt(mask, index, column, below) === "T") return [column, below];
  return undefined;
}

/** A roupa nas costas de quem tem cabelo comprido (o que o cabelo cobria): a cor da roupa e a da sombra dela, do boneco dele. */
const CAPE: Record<string, [number, number]> = {
  GREEN_NORMAL: [0x4141d5, 0x39397b],
  PICNICKER: [0x398b00, 0x204110],
  LASS: [0xa48bee, 0x6a52bd],
  BEAUTY: [0xee7341, 0xac4139],
  COOLTRAINER_F: [0xee7341, 0xac4139],
  CHANNELER: [0xc5c5d5, 0x8b8b94],
  CRUSH_GIRL: [0xffffff, 0xc5c5d5],
  SWIMMER_F_LAND: [0xa48bee, 0x6a52bd],
  ROCKET_F: [0x4a4a5a, 0x393918],
  LORELEI: [0x4a4a5a, 0x393918],
  DAISY: [0x398b00, 0x204110],
};

/** Um contorno (-) do cabelo comprido: encosta no cabelo (X) e em nenhuma peça do corpo. */
function hairRim(mask: StyleMask, index: number, x: number, y: number): boolean {
  const near = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]) => (x + dx >= 0 && x + dx < 16 ? letterAt(mask, index, x + dx, y + dy) : "."));
  return near.includes("X") && !near.some((letter) => letter in BODY_PARTS && letter !== "X");
}

/** O pescoço do jogador (a primeira linha abaixo do queixo) num quadro. */
export function playerNeck(index: number): number {
  return PLAYER_EYE + (index >= 3 ? 1 : 0) + 3;
}

/**
 * Veste o corpo de outro personagem: do pescoço para baixo vem o boneco dele (jaqueta, calça, sapatos e pele pelas
 * letras de estilos.txt, cada peça com a cor escolhida) e por cima fica a cabeça do jogador.
 */
export function dressBody(frame: RgbaImage, index: number, sheet: Extract<LookSheet, "red_normal" | "green_normal">, look: Look, body: StyleSource): RgbaImage {
  const mask = styleMask(body.gfx);
  if (!mask || index > 8) return frame;
  const bob = index >= 3 ? 1 : 0;
  const neck = mask.eye + bob + 3;
  const own = lookMask(sheet);
  const skinRamp = SWATCHES.skin[look.skin]?.ramp ?? [...(own?.tones.get("s") ?? new Map())].sort((a, b) => a[1] - b[1]).map(([color]) => color);
  const colorOf = (frameIndex: number, x: number, y: number) => {
    const i = (y * body.sheet.width + frameIndex * 16 + x) * 4;
    return body.sheet.data[i + 3] ? (body.sheet.data[i]! << 16) | (body.sheet.data[i + 1]! << 8) | body.sheet.data[i + 2]! : -1;
  };
  // os tons de cada peça saem de todos os quadros (a mesma cor fica no mesmo tom andando)
  const colors = new Map<string, Set<number>>();
  for (let f = 0; f < 9; f++)
    for (let y = MASK_TOP; y < 32; y++)
      for (let x = 0; x < 16; x++) {
        const part = BODY_PARTS[letterAt(mask, f, x, y)];
        const color = colorOf(f, x, y);
        if (!part || part === "skin" || color < 0) continue;
        if (!colors.has(part)) colors.set(part, new Set());
        colors.get(part)!.add(color);
      }
  const tones = new Map([...colors].map(([part, set]) => [part, tonesOf(set)]));
  const data = new Uint8Array(frame.width * frame.height * 4);
  const paint = (part: (typeof BODY_PARTS)[string] | undefined, color: number) => {
    if (part === "skin") return skinRamp[SKIN.get(color) ?? 0] ?? color;
    if (!part) return color;
    // o cabelo comprido dele que cobria as costas vira jaqueta (na cor escolhida ou na dele)
    const piece = part === "cape" ? "top" : part;
    const tops = [...(colors.get("top") ?? [])].sort((a, b) => light(b) - light(a));
    const ramp = SWATCHES[piece][look[piece]]?.ramp ?? (part === "cape" && tops.length ? [tops[0]!, tops[Math.floor(tops.length / 2)]!, tops[tops.length - 1]!] : null);
    const tone = tones.get(part)?.get(color);
    return ramp && tone !== undefined ? ramp[tone]! : color;
  };
  const put = (x: number, y: number, color: number) => {
    const i = (y * frame.width + x) * 4;
    data[i] = (color >> 16) & 0xff;
    data[i + 1] = (color >> 8) & 0xff;
    data[i + 2] = color & 0xff;
    data[i + 3] = 255;
  };
  for (let y = neck; y < 32; y++)
    for (let x = 0; x < 16; x++) {
      const letter = letterAt(mask, index, x, y);
      let color = colorOf(index, x, y);
      // o cabelo comprido dele só cobre as costas (de frente e de lado ele sai junto com a cabeça)
      if (color < 0 || letter === "." || (letter === "X" && FACING[index] !== 1)) continue;
      // e o contorno desse cabelo (o que encosta nele e em nenhuma peça do corpo) sai junto
      if (letter === "-" && FACING[index] !== 1 && hairRim(mask, index, x, y)) continue;
      let part = BODY_PARTS[letter];
      // o cabelo comprido nas costas: a roupa dele (o tom do meio, o escuro nas beiradas e o contorno na beira do boneco)
      const cape = letter === "X" ? CAPE[body.gfx.replace("OBJ_EVENT_GFX_", "")] : undefined;
      if (cape) {
        const out = (x: number) => x < 0 || x > 15 || ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => x + dx < 0 || x + dx > 15 || colorOf(index, x + dx, y + dy) < 0);
        const rim = ([1, -1] as const).some((dx) => out(x + dx) || !"XTJ".includes(letterAt(mask, index, x + dx, y)));
        put(x, y, out(x) ? 0x000000 : paint("top", cape[rim ? 1 : 0]));
        continue;
      }
      // o cabelo comprido nas costas e a barba no peito: no lugar deles, a jaqueta que continua logo abaixo (a mesma cor)
      if (part === "cape") {
        const jacket = jacketBelow(mask, index, x, y);
        if (jacket) {
          color = colorOf(index, jacket[0], jacket[1]);
          part = "top";
        }
      }
      put(x, y, paint(part, color));
    }
  // de frente e de lado o cabelo comprido dele sai junto com a cabeça: onde ele cobria o ombro, o ombro fecha com contorno
  if (FACING[index] !== 1)
    for (let y = neck; y < 32; y++)
      for (let x = 0; x < 16; x++) {
        if (letterAt(mask, index, x, y) !== "X" || data[(y * frame.width + x) * 4 + 3]) continue;
        const touches = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => {
          const j = ((y + dy) * frame.width + x + dx) * 4;
          return x + dx >= 0 && x + dx < 16 && y + dy < 32 && y + dy >= neck && !!data[j + 3] && (data[j]! | data[j + 1]! | data[j + 2]!) !== 0;
        });
        if (touches) put(x, y, 0x000000);
      }
  // a cabeça do jogador (rosto, cabelo, boné e o contorno) por cima, até o queixo; o contorno só onde encosta na
  // cabeça (o da mochila, atrás do pescoço, ficaria solto)
  const head = playerNeck(index);
  const ownLetter = (x: number, y: number) => (x >= 0 && x < 16 ? own?.rows[y]?.[index * 16 + x] : undefined);
  const opaque = (x: number, y: number) => x >= 0 && x < 16 && y >= 0 && y < 32 && !!frame.data[(y * frame.width + x) * 4 + 3];
  // perto do pescoço só vale o que está ligado ao rosto: a mão do jogador levantada na caminhada é dele, não da roupa nova
  const face = new Set<number>();
  const queue: [number, number][] = [];
  for (let y = 0; y < head - 3; y++)
    for (let x = 0; x < 16; x++)
      if (opaque(x, y) && "sah".includes(ownLetter(x, y) ?? ".")) {
        face.add(y * 16 + x);
        queue.push([x, y]);
      }
  while (queue.length) {
    const [x, y] = queue.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (ny >= head || face.has(ny * 16 + nx) || !opaque(nx, ny) || !"sah".includes(ownLetter(nx, ny) ?? ".")) continue;
      face.add(ny * 16 + nx);
      queue.push([nx, ny]);
    }
  }
  for (let y = 0; y < head; y++)
    for (let x = 0; x < 16; x++) {
      const letter = ownLetter(x, y);
      const i = (y * frame.width + x) * 4;
      if (!frame.data[i + 3] || !letter || !"sah-".includes(letter)) continue;
      if (y >= head - 3 && letter !== "-" && !face.has(y * 16 + x)) continue;
      if (letter === "-" && y >= head - 3 && ![[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].some(([dx, dy]) => face.has((y + dy!) * 16 + x + dx!) && x + dx! >= 0 && x + dx! < 16)) continue;
      data.set(frame.data.subarray(i, i + 4), i);
    }
  // a emenda: nas linhas logo acima do pescoço dele, onde a cabeça do jogador não cobre, entra o que o boneco dele tem
  // ali e que continua o corpo de baixo (o alto dos ombros com o contorno, as alças, a gola), nas cores escolhidas: sem
  // ombro aberto nem buraco, e sem enfeite do cabelo dele solto do lado da cabeça
  const partOf = (color: number) => (SKIN.has(color) ? "skin" : (["top", "bag", "bottom", "shoes"] as const).find((part) => colors.get(part)?.has(color)));
  const joined = new Set<number>();
  for (let y = neck; y < 32; y++) for (let x = 0; x < 16; x++) if (data[(y * frame.width + x) * 4 + 3]) joined.add(y * 16 + x);
  const grow = [...joined].map((key) => [key % 16, Math.floor(key / 16)] as [number, number]);
  while (grow.length) {
    const [fx, fy] = grow.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = fx + dx, y = fy + dy;
      if (x < 0 || x > 15 || y >= neck || y < Math.max(MASK_TOP, neck - 3) || joined.has(y * 16 + x)) continue;
      const i = (y * frame.width + x) * 4;
      const letter = letterAt(mask, index, x, y);
      const color = colorOf(index, x, y);
      if (data[i + 3] || color < 0 || "HAKP".includes(letter)) continue;
      const part = partOf(color);
      if (!part && !OUTLINE.has(color)) continue;
      put(x, y, paint(part, color));
      joined.add(y * 16 + x);
      grow.push([x, y]);
    }
  }
  // e o acabamento da emenda: o vão de um pixel entre o ombro e a cabeça vira contorno, e o pixel solto sai
  const filled = (x: number, y: number) => x >= 0 && x < 16 && y >= 0 && y < 32 && !!data[(y * frame.width + x) * 4 + 3];
  // a roupa recortada (o cabelo dele que saiu, o rosto dele que a cabeça do jogador não cobre) fecha com contorno preto
  const bright = (x: number, y: number) => {
    const i = (y * frame.width + x) * 4;
    return filled(x, y) && data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11 > 110;
  };
  const rim: [number, number][] = [];
  for (let y = Math.max(MASK_TOP, neck - 4); y < 32; y++)
    for (let x = 0; x < 16; x++)
      if (!filled(x, y) && ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => y + dy >= neck - 3 && bright(x + dx, y + dy))) rim.push([x, y]);
  for (const [x, y] of rim) put(x, y, 0x000000);
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  for (let y = Math.max(MASK_TOP, neck - 4); y <= Math.min(31, neck + 1); y++)
    for (let x = 0; x < 16; x++) {
      const near = sides.filter(([dx, dy]) => filled(x + dx, y + dy)).length;
      // o vão entre a cabeça (em cima) e o ombro (embaixo), mesmo com dois pixels de largura, também fecha
      if (!filled(x, y) && (near === 4 || (y < neck && filled(x, y - 1) && filled(x, y + 1) && (filled(x - 1, y) || filled(x + 1, y) || (filled(x - 1, y - 1) && filled(x + 1, y + 1)) || (filled(x + 1, y - 1) && filled(x - 1, y + 1)))))) put(x, y, 0x000000);
      else if (filled(x, y) && near === 0) data[(y * frame.width + x) * 4 + 3] = 0;
    }
  // de lado, o cabelo comprido do jogador acaba no pescoço: a ponta não sai para trás além da linha de cima (andando, o
  // cabelo balança e a última linha passaria da de cima) e fecha arredondada
  if (FACING[index] === 2 && sheet === "green_normal") {
    const hair = (x: number, y: number) => filled(x, y) && "a-".includes(ownLetter(x, y) ?? ".");
    const rearOf = (y: number) => Math.max(-1, ...[...Array(16).keys()].filter((x) => x >= 8 && filled(x, y)));
    const last = head - 1, above = rearOf(last - 1), end = rearOf(last);
    if (above >= 8 && end >= above && hair(above, last) && hair(above - 1, last)) {
      // (o que estiver logo embaixo, como a mochila do Hiker, fica com o contorno no lugar)
      for (let x = above; x <= end; x++) {
        if (!hair(x, last)) continue;
        if (filled(x, last + 1)) put(x, last, 0x000000);
        else data[(last * frame.width + x) * 4 + 3] = 0;
      }
      put(above - 1, last, 0x000000);
    }
  }
  return { width: frame.width, height: frame.height, data };
}

/**
 * Veste a cabeça do jogador num quadro do mapa já pintado: tira o boné e o cabelo dele, põe o cabelo escolhido
 * (atrás do rosto) e o chapéu escolhido por cima. hair/hat undefined: os do próprio jogador; hat null: sem chapéu.
 */
export function dressHead(
  frame: RgbaImage,
  index: number,
  sheet: Extract<LookSheet, "red_normal" | "green_normal">,
  look: Look,
  hair: StyleSource | undefined,
  hat: StyleSource | null | undefined,
  dome: StyleSource | undefined,
  keepBelow: number,
  back?: { color: (x: number, y: number) => number | undefined; short: boolean },
): RgbaImage {
  const ownGfx = sheet === "red_normal" ? "OBJ_EVENT_GFX_RED_NORMAL" : "OBJ_EVENT_GFX_GREEN_NORMAL";
  const ownMask = styleMask(ownGfx);
  if (!ownMask || index > 8) return frame;
  const own: StyleSource = { gfx: ownGfx, sheet: frame };
  const bob = index >= 3 ? 1 : 0;
  const eye = PLAYER_EYE + bob;
  const playerTones = lookMask(sheet)?.tones;
  const skinRamp = SWATCHES.skin[look.skin]?.ramp ?? [...(playerTones?.get("s") ?? new Map())].sort((a, b) => a[1] - b[1]).map(([color]) => color);
  const data = new Uint8Array(frame.data);
  const at = (x: number, y: number) => (y * frame.width + x) * 4;
  const put = (pixel: Pixel) => {
    if (pixel.x < 0 || pixel.x >= frame.width || pixel.y < 0 || pixel.y >= frame.height) return;
    const i = at(pixel.x, pixel.y);
    data[i] = (pixel.color >> 16) & 0xff;
    data[i + 1] = (pixel.color >> 8) & 0xff;
    data[i + 2] = pixel.color & 0xff;
    data[i + 3] = 255;
  };
  const ownHat = pixels(own, index, "H", frame);
  const ownHair = pixels(own, index, "A", frame);
  // tira a cabeça do jogador (o rosto fica)
  for (const pixel of [...ownHat, ...ownHair]) if (pixel.y < keepBelow) data[at(pixel.x, pixel.y) + 3] = 0;

  // o cabelo: o do personagem escolhido (ou o do jogador) e, se ele usava chapéu, o alto da cabeça embaixo
  const source = hair ?? own;
  let layer = hair ? pixels(hair, index, "A") : ownHair;
  let hairShift = 0;
  let domeTop: Pixel[] = [];
  // de lado, a testa dele começa onde começa o rosto do jogador (uma cabeça mais larga passaria na frente do rosto)
  const hairMask = hair ? styleMask(hair.gfx) : undefined;
  if (hair && hairMask && FACING[index] === 2) {
    const front = (image: RgbaImage, ox: number, y: number) => [...Array(16).keys()].find((x) => image.data[(y * image.width + ox + x) * 4 + 3]) ?? 0;
    const shift = front(frame, 0, eye) - front(hair.sheet, index * 16, hairMask.eye + bob);
    if (shift > 0) {
      hairShift = shift;
      layer = layer.map((pixel) => ({ ...pixel, x: pixel.x + shift }));
    }
  }
  const hadHat = (hair ? pixels(hair, index, "H") : ownHat).length > 0;
  const hairColors = SWATCHES.hair[look.hair]?.ramp ?? null;
  if (hadHat && dome) {
    const visible = hair ? layer : ownHair;
    // o jogador sem o boné: o cabelo dele na cor escolhida (ou na do jogo)
    // (o Red: o castanho do cabelo dele no mapa e na foto de costas; o tom escuro da folha dele é o azul do contorno)
    const ownRamp = hairColors ?? (sheet === "red_normal" ? RED_HAIR : [...(playerTones?.get("a") ?? new Map())].sort((a, b) => a[1] - b[1]).map(([color]) => color));
    const all = (source: StyleSource) => Array.from({ length: 9 }, (_, frameIndex) => pixels(source, frameIndex, "A")).flat();
    const ramp = hair && hair.gfx !== ownGfx ? (hairColors ?? HIDDEN_HAIR[hair.gfx] ?? hairRamp(all(hair)) ?? hairRamp(all(dome))) : ownRamp;
    // de costas, o cabelo dele inteiro (só onde estava a cabeça do jogador); de frente e de lado, só acima dos olhos
    const ownHead = new Set([...ownHat, ...ownHair].map((pixel) => pixel.x + "," + pixel.y));
    // os enfeites do cabelo de baixo (a fita da Lass) viram cabelo: é só o alto da cabeça
    const top = recolor(pixels(dome, index, "A").filter((pixel) => pixel.y < eye || (FACING[index] === 1 && ownHead.has(pixel.x + "," + pixel.y))).map(({ keep: _, ...pixel }) => pixel), ramp, skinRamp);
    domeTop = top;
    const taken = new Set(visible.map((pixel) => pixel.x + "," + pixel.y));
    // e a franja do Red sem o boné perde a sombra azul da aba
    if (ramp === RED_HAIR) layer = recolor(layer, ramp, skinRamp);
    layer = [...top.filter((pixel) => !taken.has(pixel.x + "," + pixel.y)), ...layer];
  }
  if (hair) layer = recolor(layer, hairColors, skinRamp);
  const drawn = new Set<string>();
  const kept = new Set<string>();
  for (let y = 0; y < frame.height; y++) for (let x = 0; x < frame.width; x++) if (data[at(x, y) + 3]) kept.add(x + "," + y);
  for (const pixel of layer) {
    if (pixel.x < 0 || pixel.x >= frame.width || pixel.y < 0 || pixel.y >= frame.height || data[at(pixel.x, pixel.y) + 3]) continue;
    put(pixel);
    drawn.add(pixel.x + "," + pixel.y);
  }
  void source;
  // o cabelo comprido da Leaf nas costas (e atrás da cabeça, de lado e de costas): na cor do cabelo novo ou, se ele é curto, da jaqueta
  // de lado, com o cabelo curto, atrás da cabeça continua o cabelo novo (até a nuca) e a jaqueta fica do pescoço para baixo
  const napeEnd = back?.short && FACING[index] === 2 ? playerNeck(index) : eye + 2;
  // a Leaf de cabelo curto, de lado: atrás do rosto e nas costas só fica o que o Red (do mesmo tamanho) tem no mesmo quadro
  const red = back?.short && FACING[index] === 2 ? styleSheet("OBJ_EVENT_GFX_RED_NORMAL") : undefined;
  const redAt = (x: number, y: number) => {
    const i = (y * red!.width + index * 16 + x) * 4;
    return red!.data[i + 3] ? (red!.data[i]! << 16) | (red!.data[i + 1]! << 8) | red!.data[i + 2]! : undefined;
  };
  const cut: Pixel[] = [];
  const redMask = red ? lookMask("red_normal") : undefined;
  const partRamp = (part: "bag" | "bottom") => SWATCHES[part][look[part]]?.ramp ?? [...(playerTones?.get(part === "bag" ? "g" : "b") ?? new Map())].sort((a, b) => a[1] - b[1]).map(([color]) => color);
  const topRamp = SWATCHES.top[look.top]?.ramp ?? [...(playerTones?.get("t") ?? new Map())].sort((a, b) => a[1] - b[1]).map(([color]) => color);
  if (back) {
    const rows = lookMask(sheet)?.rows ?? [];
    const below: Pixel[] = [];
    for (let y = playerNeck(index); y < frame.height; y++)
      for (let x = 0; x < frame.width; x++) if (rows[y]?.[index * frame.width + x] === "a" && frame.data[at(x, y) + 3]) below.push({ x, y, color: 0 });
    const hair = [...pixels(own, index, "X"), ...below, ...ownHair.filter((pixel) => FACING[index] !== 0 && pixel.y >= napeEnd)].filter((pixel) => !drawn.has(pixel.x + "," + pixel.y));
    // de lado, o cabelo curto não tem nada pendurado atrás: o comprido sai e a jaqueta fica só onde estariam as costas
    // (o corpo do Red no mesmo quadro, que é do mesmo tamanho)
    const side = back.short && FACING[index] === 2;
    if (side) for (const pixel of hair) data[at(pixel.x, pixel.y) + 3] = 0;
    const color = (x: number, y: number) => (data[at(x, y)]! << 16) | (data[at(x, y) + 1]! << 8) | data[at(x, y) + 2]!;
    const solid = (x: number, y: number) => x >= 0 && x < frame.width && y >= 0 && y < frame.height && data[at(x, y) + 3]! > 0 && !OUTLINE.has(color(x, y));
    const jacket = new Set<string>();
    for (const pixel of hair) {
      const body = red ? redAt(pixel.x, pixel.y) : 0;
      if (side && (body === undefined || (!red && !([...Array(pixel.x).keys()].some((x) => solid(x, pixel.y)) && [...Array(frame.width - pixel.x - 1).keys()].some((k) => solid(pixel.x + 1 + k, pixel.y)))))) {
        cut.push(pixel);
        continue;
      }
      // o que o Red tem ali (pele, jaqueta, mochila ou contorno) vira a mesma parte da Leaf, nas cores do visual
      const letter = side && red ? redMask?.rows[pixel.y]?.[index * frame.width + pixel.x] : undefined;
      const tone = letter && body !== undefined ? redMask?.tones.get(letter)?.get(body) : undefined;
      const ramp = tone === undefined ? undefined : letter === "s" ? skinRamp : letter === "t" ? topRamp : letter === "g" ? partRamp("bag") : letter === "b" ? partRamp("bottom") : undefined;
      if (side && body !== undefined && (letter === "-" || (!ramp && OUTLINE.has(body)))) {
        put({ ...pixel, color: 0 });
        kept.add(pixel.x + "," + pixel.y);
        continue;
      }
      if (ramp?.length) {
        put({ ...pixel, color: ramp[Math.min(tone!, ramp.length - 1)]! });
        kept.add(pixel.x + "," + pixel.y);
        continue;
      }
      const color = back.color(pixel.x, pixel.y);
      if (color === undefined) continue;
      put({ ...pixel, color });
      kept.add(pixel.x + "," + pixel.y);
      if (back.short && FACING[index] === 1) jacket.add(pixel.x + "," + pixel.y);
    }
    // de costas, a blusa onde estava o cabelo comprido: o tom do meio, e o escuro nas beiradas e embaixo da cabeça
    const edgeOf = (x: number, y: number) => !jacket.has(x + "," + y) && (x < 0 || x >= frame.width || !data[at(x, y) + 3] || OUTLINE.has(color(x, y)));
    const darker = [...jacket].map((key) => key.split(",").map(Number) as [number, number]).filter(([x, y]) => edgeOf(x - 1, y) || edgeOf(x + 1, y) || edgeOf(x, y - 1));
    if (topRamp.length > 2) for (const [x, y] of darker) put({ x, y, color: topRamp[2]! });
    // o contorno do cabelo que saiu (sem nada dentro dele) sai junto; o contorno novo vem depois, em volta do corpo
    if (side)
      for (const pixel of cut)
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const x = pixel.x + dx, y = pixel.y + dy;
            if (x < 0 || y < 0 || x >= frame.width || y >= frame.height || !data[at(x, y) + 3] || !OUTLINE.has(color(x, y))) continue;
            if (![-1, 0, 1].some((ny) => [-1, 0, 1].some((nx) => solid(x + nx, y + ny)))) data[at(x, y) + 3] = 0;
          }
  }
  // onde o cabelo do jogador saiu e o novo não cobre: no meio do corpo (o cabelo comprido da Leaf cobria as costas), a
  // roupa; na beira, o contorno; fora disso fica transparente
  const removed = [...ownHat, ...ownHair, ...cut].filter((pixel) => pixel.y < keepBelow && !data[at(pixel.x, pixel.y) + 3]);
  const alpha = (x: number, y: number) => x >= 0 && x < frame.width && y >= 0 && y < frame.height && data[at(x, y) + 3]! > 0;
  const colorAt = (x: number, y: number) => (data[at(x, y)]! << 16) | (data[at(x, y) + 1]! << 8) | data[at(x, y) + 2]!;
  // atrás da cabeça (a Leaf de lado), o cabelo novo desce até a nuca onde o comprido dela estava
  const nape = hairRamp(layer.filter((pixel) => drawn.has(pixel.x + "," + pixel.y)));
  for (let y = eye; y < napeEnd && FACING[index] !== 0; y++)
    for (const pixel of removed)
      if (pixel.y === y && !alpha(pixel.x, y) && drawn.has(pixel.x + "," + (y - 1)) && (!red || redAt(pixel.x, y) !== undefined)) {
        // a cor de cima continua (cabelo vira cabelo, e careca vira pescoço)
        const above = [1, 2, 3].map((up) => (alpha(pixel.x, y - up) ? colorAt(pixel.x, y - up) : -1)).find((color) => color >= 0 && !OUTLINE.has(color));
        // o contorno escuro do cabelo de cima não desce (vira o tom do meio); na beira do boneco, o contorno continua
        const keep = above !== undefined && (SKIN.has(above) || skinRamp.includes(above) || above === nape?.[0] || above === nape?.[1]);
        const side = !alpha(pixel.x - 1, y) || !alpha(pixel.x + 1, y);
        const color = side && (OUTLINE.has(colorAt(pixel.x, y - 1)) || pixel.color === 0) ? 0 : keep ? above : nape?.[1];
        if (color === undefined) continue;
        put({ ...pixel, color });
        drawn.add(pixel.x + "," + y);
      }
  const inside = removed.filter((pixel) => FACING[index] === 1 && pixel.y >= eye + 2 && [...Array(pixel.x).keys()].some((x) => alpha(x, pixel.y)) && [...Array(frame.width - pixel.x - 1).keys()].some((k) => alpha(pixel.x + 1 + k, pixel.y)));
  // a blusa nas costas: o tom do meio, o escuro nas beiradas (junto do contorno) e embaixo do cabelo
  const insideKeys = new Set(inside.map((pixel) => pixel.x + "," + pixel.y));
  const shade = (x: number, y: number) => !insideKeys.has(x + "," + y) && (!alpha(x, y) || OUTLINE.has(colorAt(x, y)));
  const insideColors = inside.map((pixel) => ([-1, 1].some((dx) => shade(pixel.x + dx, pixel.y)) || shade(pixel.x, pixel.y - 1) ? topRamp[2] : topRamp[1]) ?? topRamp[1] ?? topRamp[0] ?? 0);
  for (const [k, pixel] of inside.entries()) put({ ...pixel, color: insideColors[k]! });
  // de costas e de lado, entre a cabeça nova e o corpo (cabelo curto com a roupa de outro): o vão com cabeça em cima
  // e corpo embaixo ganha a cor do corpo logo abaixo (com o contorno logo abaixo da cabeça)
  const filled = (x: number, y: number) => alpha(x, y) && !OUTLINE.has(colorAt(x, y));
  if (FACING[index] !== 0)
    for (const pixel of [...removed].sort((a, b) => a.y - b.y)) {
      if (alpha(pixel.x, pixel.y) || ![1, 2, 3].some((up) => alpha(pixel.x, pixel.y - up))) continue;
      const below = [1, 2, 3].map((down) => pixel.y + down).find((y) => filled(pixel.x, y));
      if (below === undefined || [...Array(below - pixel.y - 1).keys()].some((k) => alpha(pixel.x, pixel.y + 1 + k) && !OUTLINE.has(colorAt(pixel.x, pixel.y + 1 + k)))) continue;
      const color = colorAt(pixel.x, below);
      // a mão levantada (pele) não sobe até a cabeça: ali fica o contorno
      if (SKIN.has(color) || skinRamp.includes(color)) continue;
      // o contorno de cima do corpo, que agora fica no meio dele, vira corpo
      // na beira do boneco, o vão fecha com contorno
      const rim = (y: number) => !alpha(pixel.x - 1, y) || !alpha(pixel.x + 1, y);
      for (let y = pixel.y + 1; y < below; y++) put({ ...pixel, y, color: rim(y) ? 0 : color });
      put({ ...pixel, color: filled(pixel.x, pixel.y - 1) || rim(pixel.y) ? 0 : color });
      for (let y = pixel.y; y < below; y++) drawn.add(pixel.x + "," + y);
    }
  const opaque = (x: number, y: number) => (kept.has(x + "," + y) || drawn.has(x + "," + y)) && alpha(x, y) && !OUTLINE.has(colorAt(x, y));
  const edge = removed.filter((pixel) => !data[at(pixel.x, pixel.y) + 3] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => opaque(pixel.x + dx!, pixel.y + dy!)));
  for (const pixel of edge) put({ ...pixel, color: 0 });

  // o chapéu por cima; o cabelo que passava acima dele, na mesma coluna, some
  const hatLayer = hat === null ? [] : hat ? paintHat(pixels(hat, index, "H"), hat.gfx, SWATCHES.hat[look.hat]?.ramp ?? null, skinRamp) : ownHat;
  const hatTop = new Map<number, number>();
  for (const pixel of hatLayer) hatTop.set(pixel.x, Math.min(hatTop.get(pixel.x) ?? 99, pixel.y));
  // e na coluna logo do lado do chapéu, o que passa da altura dele; de lado, atrás do chapéu, o que passa da aba (o coque e o rabo)
  const hatColumns = [...hatTop.keys()];
  const rear = FACING[index] === 2 && hatColumns.length ? Math.max(...hatColumns) : undefined;
  const brim = rear === undefined ? -1 : Math.max(...hatLayer.filter((pixel) => pixel.x === rear).map((pixel) => pixel.y));
  const hatLimit = (x: number) => {
    const top = hatTop.get(x);
    if (top !== undefined) return top;
    if (rear !== undefined && x > rear) return brim;
    const side = Math.min(hatTop.get(x - 1) ?? 99, hatTop.get(x + 1) ?? 99);
    return side < 99 ? side : -1;
  };
  const cleared: [number, number][] = [];
  for (const key of drawn) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    if (y >= hatLimit(x) || !alpha(x, y)) continue;
    data[at(x, y) + 3] = 0;
    cleared.push([x, y]);
  }
  for (const pixel of hatLayer) put(pixel);
  // acima do chapéu novo não fica nada do de antes (nem o contorno dele)
  const covered = new Set(hatLayer.map((pixel) => pixel.x + "," + pixel.y));
  if (hatLayer.length)
    for (let y = 0; y < keepBelow && y < frame.height; y++)
      for (let x = 0; x < frame.width; x++)
        if (y < hatLimit(x) && !covered.has(x + "," + y) && alpha(x, y)) {
          data[at(x, y) + 3] = 0;
          cleared.push([x, y]);
        }
  // e o cabelo cortado ali (atrás ou do lado do chapéu) fecha em cima com contorno
  for (const [x, y] of cleared) if (!covered.has(x + "," + (y + 1)) && alpha(x, y + 1) && !OUTLINE.has(colorAt(x, y + 1))) put({ x, y, color: 0 });
  // de lado, atrás de um chapéu mais estreito que o de antes, o que ele cobria (a parte de trás da cabeça) vira cabelo e
  // só a beira do boneco fica de contorno
  if (rear !== undefined) {
    const was = (x: number, y: number) => x >= 0 && y >= 0 && x < frame.width && y < frame.height && frame.data[at(x, y) + 3]! > 0;
    const four = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    const backEdge = new Map<number, number>();
    for (const pixel of hatLayer) backEdge.set(pixel.y, Math.max(backEdge.get(pixel.y) ?? 0, pixel.x));
    const behind: [number, number][] = [];
    for (const [y, edgeX] of backEdge)
      for (let x = Math.max(8, edgeX + 1); x < frame.width; x++) if (y > hatTop.get(rear)! && was(x, y) && (!alpha(x, y) || !colorAt(x, y))) behind.push([x, y]);
    const ramp = hair && hair.gfx !== ownGfx ? nape : (hairColors ?? [...(playerTones?.get("a") ?? new Map<number, number>())].sort((a, b) => a[1] - b[1]).map(([color]) => color));
    const spot = new Set(behind.map(([x, y]) => x + "," + y));
    const inner = ramp?.length ? behind.filter(([x, y]) => four.every(([dx, dy]) => was(x + dx, y + dy) && (alpha(x + dx, y + dy) || spot.has(x + dx + "," + (y + dy))))) : [];
    for (const [x, y] of inner) put({ x, y, color: ramp![Math.min(1, ramp!.length - 1)]! });
    for (const [x, y] of behind) if (!alpha(x, y) && four.some(([dx, dy]) => inner.some(([ix, iy]) => ix === x + dx && iy === y + dy))) put({ x, y, color: 0 });
  }
  // a beira do cabelo e do chapéu novos: onde o boneco do personagem dele tem contorno logo do lado, o contorno vem junto
  // (o chapéu do Youngster de lado tem o cabelo escuro dele como contorno da aba; a fita do Sailor continua nas costas)
  // o cabelo só tem contorno onde ele aparece: nada em volta do que ficou embaixo do chapéu ou acima dele
  const hatKeys = new Set(hatLayer.map((pixel) => pixel.x + "," + pixel.y));
  const underHat = (x: number, y: number) => hatKeys.has(x + "," + y) || y < hatLimit(x);
  const outline = (layer: Pixel[], source: StyleSource, shift: number, hidden?: boolean) => {
    const mask = styleMask(source.gfx);
    if (!mask) return;
    const dy = PLAYER_EYE - mask.eye;
    const sheet = source.sheet;
    for (const pixel of layer) {
      if (!alpha(pixel.x, pixel.y) || OUTLINE.has(colorAt(pixel.x, pixel.y))) continue;
      if (hidden && (!drawn.has(pixel.x + "," + pixel.y) || underHat(pixel.x, pixel.y))) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const x = pixel.x + dx, y = pixel.y + dz;
        if (x < 0 || y < 0 || x >= frame.width || y >= frame.height || alpha(x, y) || (hidden && underHat(x, y))) continue;
        const sx = x - shift, sy = y - dy;
        if (sx < 0 || sx >= 16 || sy < 0 || sy >= sheet.height) continue;
        // em cima, onde ele tinha o chapéu dele, não vem contorno (a ponta da aba solta em cima da cabeça)
        if (hidden && dz < 0 && letterAt(mask, index, sx, sy) === "H") continue;
        const i = (sy * sheet.width + index * 16 + sx) * 4;
        if (sheet.data[i + 3]) put({ x, y, color: 0 });
      }
    }
  };
  if (hat && hat.gfx !== ownGfx) outline(hatLayer, hat, 0);
  if (hair && hair.gfx !== ownGfx) outline(layer, hair, hairShift, true);
  if (dome) outline(domeTop, dome, 0, true);
  // contorno solto, sem nada desenhado em volta, é sobra do cabelo que saiu (só em volta da cabeça); um bloco da cor do
  // contorno (o tom mais escuro do cabelo da Leaf nas costas é o mesmo 7b4141) não é sobra e fica
  const around = (x: number, y: number) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [x + dx, y + dy] as const)).filter(([nx, ny]) => (nx !== x || ny !== y) && alpha(nx, ny));
  const loose: [number, number][] = [];
  for (let y = 0; y < Math.min(frame.height, playerNeck(index) + 2); y++)
    for (let x = 0; x < frame.width; x++) {
      if (!alpha(x, y) || !OUTLINE.has(colorAt(x, y))) continue;
      const near = around(x, y);
      const touching = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([dx, dy]) => alpha(x + dx, y + dy)).length;
      if ((!near.some(([nx, ny]) => !OUTLINE.has(colorAt(nx, ny))) && near.length <= 2) || !touching) loose.push([x, y]);
    }
  for (const [x, y] of loose) data[at(x, y) + 3] = 0;
  // o que ficou sem vizinho nenhum depois disso sai também
  for (let changed = true; changed; ) {
    changed = false;
    for (let y = 0; y < Math.min(frame.height, playerNeck(index) + 2); y++)
      for (let x = 0; x < frame.width; x++)
        if (alpha(x, y) && OUTLINE.has(colorAt(x, y)) && !([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => alpha(x + dx, y + dy))) {
          data[at(x, y) + 3] = 0;
          changed = true;
        }
  }
  // o furo de 1 pixel que sobrou entre a cabeça nova e o corpo: contorno (ou a cor em volta, se quase tudo em volta é cor)
  for (let y = 1; y < Math.min(frame.height - 1, playerNeck(index) + 2); y++)
    for (let x = 1; x < frame.width - 1; x++) {
      if (alpha(x, y)) continue;
      const near = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]) => [x + dx, y + dy] as const);
      // ou o vão de dois pixels com cabeça em cima e corpo embaixo
      const slit = (dx: 1 | -1) => alpha(x - dx, y) && !alpha(x + dx, y) && alpha(x + 2 * dx, y) && alpha(x, y - 1) && alpha(x, y + 1) && alpha(x + dx, y - 1) && alpha(x + dx, y + 1);
      if (slit(1) || slit(-1)) {
        put({ x, y, color: 0 });
        continue;
      }
      if (!near.every(([nx, ny]) => alpha(nx, ny))) continue;
      const colors = near.map(([nx, ny]) => colorAt(nx, ny)).filter((color) => !OUTLINE.has(color));
      put({ x, y, color: colors.length >= 3 ? colors.sort((a, b) => colors.filter((c) => c === b).length - colors.filter((c) => c === a).length)[0]! : 0 });
    }
  // e a cabeça nova fecha com contorno onde a beira é clara (o cabelo e o chapéu vêm de bonecos diferentes, e o
  // contorno de um nem sempre cai na beira do outro)
  const light = (x: number, y: number) => alpha(x, y) && data[at(x, y)]! * 0.3 + data[at(x, y) + 1]! * 0.59 + data[at(x, y) + 2]! * 0.11 > 110;
  // (a beira clara que o chapéu já tem no boneco dele, como o cinza em cima do chapéu do Chef, fica como no jogo)
  const hatMask = hat ? styleMask(hat.gfx) : undefined;
  const nativeEdge = (x: number, y: number) => {
    if (!hat || !hatMask) return !(x >= 0 && y >= 0 && x < frame.width && y < frame.height && frame.data[at(x, y) + 3]);
    const sy = y - (PLAYER_EYE - hatMask.eye);
    return x < 0 || x >= 16 || sy < 0 || sy >= hat.sheet.height || !hat.sheet.data[(sy * hat.sheet.width + index * 16 + x) * 4 + 3];
  };
  const rim: [number, number][] = [];
  for (let y = 0; y < Math.min(frame.height, playerNeck(index)); y++)
    for (let x = 0; x < frame.width; x++)
      if (!alpha(x, y) && ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => light(x + dx, y + dy) && y + dy < playerNeck(index) && !(covered.has(x + dx + "," + (y + dy)) && nativeEdge(x, y)))) rim.push([x, y]);
  for (const [x, y] of rim) put({ x, y, color: 0 });
  // sem deixar furo entre o contorno novo e a cabeça
  for (const [x, y] of rim)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx > 0 && ny > 0 && nx < frame.width - 1 && ny < frame.height - 1 && !alpha(nx, ny) && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([ex, ey]) => alpha(nx + ex!, ny + ey!))) put({ x: nx, y: ny, color: 0 });
    }
  return { width: frame.width, height: frame.height, data };
}

const sameAs = (frame: RgbaImage, plain: RgbaImage) => (x: number, y: number, dx: number, dy: number) => {
  const fx = x + dx, fy = y + dy;
  if (fx < 0 || fy < 0 || fx >= frame.width || fy >= frame.height) return false;
  const a = (y * plain.width + x) * 4, b = (fy * frame.width + fx) * 4;
  return frame.data[b + 3]! > 0 && plain.data[a] === frame.data[b] && plain.data[a + 1] === frame.data[b + 1] && plain.data[a + 2] === frame.data[b + 2];
};

/** Onde a cabeça do boneco a pé (as linhas acima de neck) mais bate com o quadro, e quantos pixels batem. */
function headSpot(frame: RgbaImage, plain: RgbaImage, neck: number) {
  const same = sameAs(frame, plain);
  const head: [number, number][] = [];
  for (let y = 0; y < neck; y++) for (let x = 0; x < plain.width; x++) if (plain.data[(y * plain.width + x) * 4 + 3]) head.push([x, y]);
  let best = { dx: 0, dy: 0, score: -1, size: head.length };
  for (let dy = -8; dy <= 8; dy++)
    for (let dx = -4; dx <= frame.width - plain.width + 4; dx++) {
      let score = 0;
      for (const [x, y] of head) if (same(x, y, dx, dy)) score++;
      if (score > best.score) best = { dx, dy, score, size: head.length };
    }
  return best;
}

/**
 * De Bicycle e surfando a cabeça é o mesmo desenho do boneco a pé, em outro lugar do quadro: acha onde ela está (o
 * deslocamento em que a cabeça a pé, com as mesmas cores, mais bate com o quadro) e troca pela cabeça vestida.
 */
export function transplantHead(
  frame: RgbaImage,
  sides: { plain: RgbaImage; dressed: RgbaImage }[],
  neck: number,
  ownRows: string[] | undefined,
  index: number,
  below?: (x: number, y: number) => number | null | undefined,
): RgbaImage {
  let found: { side: { plain: RgbaImage; dressed: RgbaImage }; dx: number; dy: number; score: number; size: number } | undefined;
  for (const side of sides) {
    const spot = headSpot(frame, side.plain, neck);
    if (spot.score >= spot.size * 0.6 && (!found || spot.score / spot.size > found.score / found.size)) found = { side, ...spot };
  }
  if (!found) return frame;
  const { plain, dressed } = found.side;
  const best = found;
  const at = (image: RgbaImage, x: number, y: number) => (y * image.width + x) * 4;
  const same = sameAs(frame, plain);
  const head: [number, number][] = [];
  for (let y = 0; y < neck; y++) for (let x = 0; x < plain.width; x++) if (plain.data[at(plain, x, y) + 3]) head.push([x, y]);
  const data = new Uint8Array(frame.data);
  // tira a cabeça de antes (e o boné e o cabelo que a máscara da folha marca)
  for (const [x, y] of head) if (same(x, y, best.dx, best.dy)) data[at(frame, x + best.dx, y + best.dy) + 3] = 0;
  // o boné e o cabelo da cabeça saem; o cabelo comprido abaixo da nuca (a Leaf) fica, na cor de below (null: sai)
  const cut: [number, number][] = [];
  if (ownRows)
    for (let y = 0; y < frame.height; y++)
      for (let x = 0; x < frame.width; x++) {
        const letter = ownRows[y]?.[index * frame.width + x] ?? ".";
        if (!"ha".includes(letter)) continue;
        const i = at(frame, x, y);
        if (y < neck + best.dy || letter === "h") {
          data[i + 3] = 0;
          continue;
        }
        const color = data[i + 3] ? below?.(x, y) : undefined;
        if (color === undefined) continue;
        if (color === null) {
          data[i + 3] = 0;
          cut.push([x, y]);
          continue;
        }
        data[i] = (color >> 16) & 0xff;
        data[i + 1] = (color >> 8) & 0xff;
        data[i + 2] = color & 0xff;
      }
  for (let y = 0; y < neck; y++)
    for (let x = 0; x < dressed.width; x++) {
      const a = at(dressed, x, y);
      const fx = x + best.dx, fy = y + best.dy;
      if (!dressed.data[a + 3] || fx < 0 || fy < 0 || fx >= frame.width || fy >= frame.height) continue;
      data.set(dressed.data.subarray(a, a + 4), at(frame, fx, fy));
    }
  // onde a cabeça vestida continuava (o cabelo comprido abaixo do pescoço, ou além da beira do quadro) e foi cortada, o
  // corte fecha com contorno: logo depois dele ou, na beira do quadro, no próprio pixel
  const cuts: [number, number][] = [];
  for (let y = 0; y < neck; y++)
    for (let x = 0; x < dressed.width; x++) {
      const a = at(dressed, x, y);
      const fx = x + best.dx, fy = y + best.dy;
      if (!dressed.data[a + 3] || fx < 0 || fy < 0 || fx >= frame.width || fy >= frame.height) continue;
      if (dressed.data[a]! * 0.3 + dressed.data[a + 1]! * 0.59 + dressed.data[a + 2]! * 0.11 <= 110) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const sx = x + dx, sy = y + dy, nx = fx + dx, ny = fy + dy;
        // a beira clara da cabeça na beira do quadro a pé (o cabelo que encosta nela): o contorno vem do lado de fora
        if ((sx < 0 || sx >= dressed.width) && nx >= 0 && nx < frame.width && ny >= 0 && ny < frame.height && !data[at(frame, nx, ny) + 3]) {
          cuts.push([nx, ny]);
          continue;
        }
        if (sx < 0 || sy < 0 || sx >= dressed.width || sy >= dressed.height || !dressed.data[at(dressed, sx, sy) + 3]) continue;
        if (nx < 0 || ny < 0 || nx >= frame.width || ny >= frame.height) cuts.push([fx, fy]);
        else if (sy >= neck && !data[at(frame, nx, ny) + 3]) cuts.push([nx, ny]);
      }
    }
  for (const [x, y] of cuts) data.set([0, 0, 0, 255], at(frame, x, y));
  // o contorno do cabelo que saiu, sem nada dentro dele, sai junto
  const black = (x: number, y: number) => !data[at(frame, x, y)] && !data[at(frame, x, y) + 1] && !data[at(frame, x, y) + 2];
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < frame.width && y < frame.height && data[at(frame, x, y) + 3]! > 0 && !black(x, y);
  for (const [cx, cy] of cut)
    for (let y = cy - 1; y <= cy + 1; y++)
      for (let x = cx - 1; x <= cx + 1; x++)
        if (x >= 0 && y >= 0 && x < frame.width && y < frame.height && data[at(frame, x, y) + 3] && black(x, y) && ![-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => solid(x + dx, y + dy))))
          data[at(frame, x, y) + 3] = 0;
  for (const [x, y] of cut)
    if (!data[at(frame, x, y) + 3] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => solid(x + dx!, y + dy!))) data.set([0, 0, 0, 255], at(frame, x, y));
  // onde a cabeça de antes era maior que a nova (dentro do desenho de antes, nunca fora): o furo, o vão de dois pixels
  // entre a cabeça e o corpo e a beira clara que ficou exposta fecham com contorno
  const alpha = (x: number, y: number) => x >= 0 && y >= 0 && x < frame.width && y < frame.height && data[at(frame, x, y) + 3]! > 0;
  const bright = (x: number, y: number) => alpha(x, y) && data[at(frame, x, y)]! * 0.3 + data[at(frame, x, y) + 1]! * 0.59 + data[at(frame, x, y) + 2]! * 0.11 > 110;
  const four = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  const before = (nx: number, ny: number) => nx >= 0 && ny >= 0 && nx < frame.width && ny < frame.height && frame.data[at(frame, nx, ny) + 3]! > 0;
  // um vão de dois pixels fecha aos poucos (cada pixel que fecha pode deixar o vizinho como furo)
  for (let pass = 0; pass < 3; pass++) {
    const close: [number, number][] = [];
    for (let y = 0; y < frame.height; y++)
      for (let x = 0; x < frame.width; x++) {
        if (alpha(x, y)) continue;
        // fora do desenho de antes só o furo novo (o que já era furo no jogo fica)
        if (!before(x, y)) {
          if (four.every(([dx, dy]) => alpha(x + dx, y + dy)) && !four.every(([dx, dy]) => before(x + dx, y + dy))) close.push([x, y]);
          continue;
        }
        const slit = (dx: 1 | -1) => alpha(x - dx, y) && !alpha(x + dx, y) && alpha(x + 2 * dx, y) && alpha(x, y - 1) && alpha(x, y + 1) && alpha(x + dx, y - 1) && alpha(x + dx, y + 1);
        if (four.every(([dx, dy]) => alpha(x + dx, y + dy)) || slit(1) || slit(-1) || four.some(([dx, dy]) => bright(x + dx, y + dy))) close.push([x, y]);
      }
    for (const [x, y] of close) data.set([0, 0, 0, 255], at(frame, x, y));
    if (!close.length) break;
  }
  // e o pixel solto que sobrou da cabeça de antes sai
  for (let y = 0; y < frame.height; y++)
    for (let x = 0; x < frame.width; x++) if (alpha(x, y) && !four.some(([dx, dy]) => alpha(x + dx, y + dy)) && four.some(([dx, dy]) => before(x + dx, y + dy))) data[at(frame, x, y) + 3] = 0;
  return { width: frame.width, height: frame.height, data };
}

let sheetFiles: Record<string, { file: string }> | undefined;
const sheets = new Map<string, RgbaImage | null>();

/** A folha de 9 quadros de um personagem do mapa (lida uma vez, sem esperar: as fotos e a batalha também usam). */
function styleSheet(gfx: string): RgbaImage | undefined {
  if (!sheets.has(gfx)) {
    let sheet: RgbaImage | null = null;
    try {
      sheetFiles ??= (JSON.parse(readFileSync(paths.resolve("data/generated/overworld.json"), "utf8")) as { graphics: Record<string, { file: string }> }).graphics;
      const file = sheetFiles[gfx]?.file;
      if (file && existsSync(paths.resolve(file))) {
        const buffer = readFileSync(paths.resolve(file));
        const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
        sheet = { width: png.width, height: png.height, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
      }
    } catch {
      sheet = null;
    }
    sheets.set(gfx, sheet);
  }
  return sheets.get(gfx) ?? undefined;
}

/** O matiz (0 a 360) e a saturação (0 a 1) de uma cor. */
function hueOf(color: number): { hue: number; saturation: number } {
  const r = ((color >> 16) & 0xff) / 255, g = ((color >> 8) & 0xff) / 255, b = (color & 0xff) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  if (!delta) return { hue: 0, saturation: 0 };
  const hue = max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { hue: hue * 60, saturation: delta / max };
}

const mix = (color: number, other: number, amount: number) =>
  [16, 8, 0].reduce((sum, shift) => sum | (Math.round(((color >> shift) & 0xff) * (1 - amount) + ((other >> shift) & 0xff) * amount) << shift), 0);

/**
 * 3 tons (claro, médio, escuro) da cor principal de um punhado de cores: só as da mesma família da que mais aparece
 * (o mesmo matiz, ou cinzas com cinzas), em cada terço da claridade a que mais aparece; faltando tom, clareia ou escurece.
 */
function rampOf(all: Map<number, number>): number[] | null {
  const kin = (a: number, b: number) => {
    const first = hueOf(a), second = hueOf(b);
    if (first.saturation < 0.18 || second.saturation < 0.18) return first.saturation < 0.18 === second.saturation < 0.18;
    return Math.min(Math.abs(first.hue - second.hue), 360 - Math.abs(first.hue - second.hue)) < 40;
  };
  const total = (color: number) => [...all].reduce((sum, [other, count]) => sum + (kin(color, other) ? count : 0), 0);
  const byCount = [...all.keys()].sort((a, b) => (all.get(b) ?? 0) - (all.get(a) ?? 0));
  // a cor que mais aparece, a não ser que outra família, somando os tons, apareça bem mais (o jaleco branco do Chef
  // com as sombras cinza contra o lenço vermelho)
  const strongest = [...byCount].sort((a, b) => total(b) - total(a))[0];
  const main = byCount[0] !== undefined && strongest !== undefined && total(strongest) >= total(byCount[0]) * 1.5 ? strongest : byCount[0];
  if (main === undefined) return null;
  const base = hueOf(main);
  const gray = base.saturation < 0.18;
  const counts = new Map(
    [...all].filter(([color]) => {
      const { hue, saturation } = hueOf(color);
      if (gray || saturation < 0.18) return gray === saturation < 0.18;
      return Math.min(Math.abs(hue - base.hue), 360 - Math.abs(hue - base.hue)) < 40;
    }),
  );
  const sorted = [...counts.keys()].sort((a, b) => light(b) - light(a));
  if (sorted.length === 1) return [mix(main, 0xffffff, 0.35), main, mix(main, 0x000000, 0.45)];
  if (sorted.length === 2) {
    const [a, b] = sorted as [number, number];
    return light(a) - light(b) > 900 ? [a, mix(a, b, 0.5), b] : [a, b, mix(b, 0x000000, 0.45)];
  }
  return [0, 1, 2].map((tone) => {
    const group = sorted.filter((_, index) => Math.min(2, Math.floor((index * 3) / sorted.length)) === tone);
    const best = group.reduce((top, color) => ((counts.get(color) ?? 0) > (counts.get(top) ?? 0) ? color : top), group[0]!);
    // na roupa branca (a cor principal no tom claro), o tom claro é o branco quando ele aparece quase tanto quanto o cinza
    return tone === 0 && gray && group.includes(main) && (counts.get(group[0]!) ?? 0) >= (counts.get(best) ?? 0) * 0.6 ? group[0]! : best;
  });
}

const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

/** O tom mais perto da cor principal na mesma distância de claridade das fotos do FireRed (a perna clara e a escura do mesmo pano). */
function nearTone(main: number, tone: number, most: number): number {
  const ratio = light(tone) > light(main) ? light(tone) / Math.max(1, light(main)) : light(main) / Math.max(1, light(tone));
  if (ratio <= most) return tone;
  const target = light(tone) > light(main) ? light(main) * most : light(main) / most;
  return mix(main, tone, (target - light(main)) / (light(tone) - light(main)));
}

/**
 * Os 3 tons da roupa de outro personagem: a cor principal da peça é o tom médio (o que cobre mais pano nas fotos, na
 * Bicycle e no Surf), e o claro e o escuro são as cores da mesma família logo acima e logo abaixo dela no boneco do mapa
 * (a gravata vermelha do Gentleman e o oliva do cabelo da Daisy não entram: outro matiz ou pouca área). O pano branco
 * (a cor principal clara, ou o cinza com bastante branco em volta, como o uniforme do Capitão) continua com o branco no
 * tom claro. Na jaqueta preta do FireRed o cinza-claro é só o brilho: com o cinza-escuro quase tanto quanto ele, a peça
 * é escura (o uniforme da Team Rocket, o terno do Giovanni). E a cor escura que mais aparece só por ser a sombra e a beira
 * da peça (o maiô roxo da Swimmer, o vestido laranja da Beauty) fica no tom escuro. Nas fotos o claro e o escuro ficam
 * perto do médio, como nas cores do jogador (sem isso as duas pernas da calça pareciam de cores diferentes).
 */
function outfitRamp(all: Map<number, number>, part: LookPart, photo: boolean): number[] | null {
  const gray = (color: number) => hueOf(color).saturation < 0.18;
  const kin = (a: number, b: number) => (gray(a) || gray(b) ? gray(a) === gray(b) : hueGap(hueOf(a).hue, hueOf(b).hue) < 25);
  const total = (color: number) => [...all].reduce((sum, [other, count]) => sum + (kin(color, other) ? count : 0), 0);
  const byCount = [...all.keys()].sort((a, b) => (all.get(b) ?? 0) - (all.get(a) ?? 0));
  const strongest = [...byCount].sort((a, b) => total(b) - total(a))[0];
  const first = byCount[0] !== undefined && strongest !== undefined && total(strongest) >= total(byCount[0]) * 1.5 ? strongest : byCount[0];
  if (first === undefined) return null;
  let main = first;
  const count = (color: number) => all.get(color) ?? 0;
  const family = [...all.keys()].filter((color) => kin(color, first)).sort((a, b) => light(b) - light(a));
  const sum = (color: number) => ((color >> 16) & 0xff) + ((color >> 8) & 0xff) + (color & 0xff);
  const brighter = family.filter((color) => light(color) > light(first)).reduce((n, color) => n + count(color), 0);
  const white = family.filter((color) => sum(color) >= 600).reduce((n, color) => n + count(color), 0);
  if (gray(main) && (sum(main) >= 600 || white >= count(main) || (light(main) >= 1000 && brighter >= count(main) * 0.5))) {
    if (family.length === 1) return [main, mix(main, 0x4a4a5a, 0.25), mix(main, 0x4a4a5a, 0.55)];
    const ramp = rampOf(new Map(family.map((color) => [color, count(color)])));
    return ramp && photo ? photoRamp(ramp) : ramp;
  }
  const kept = family.filter((color) => color === first || count(color) >= total(first) * 0.08);
  const darker = kept[kept.indexOf(main) + 1], lighter = kept[kept.indexOf(main) - 1];
  if (part === "top" && gray(main) && darker !== undefined && count(darker) >= count(main) * 0.7) main = darker;
  else if (!gray(main) && darker === undefined && lighter !== undefined && light(main) < 900 && count(lighter) >= count(main) * 0.35) main = lighter;
  const index = kept.indexOf(main);
  let ramp = [kept[index - 1] ?? mix(main, 0xffffff, 0.35), main, kept[index + 1] ?? mix(main, 0x000000, 0.45)];
  if (photo && (part === "top" || part === "bottom")) ramp = [nearTone(main, ramp[0]!, 1.45), main, nearTone(main, ramp[2]!, 1.45)];
  return ramp;
}

/** As cores (e quantas vezes aparecem) das letras de um personagem nos 9 quadros, sem o contorno e a pele. */
function lettersColors(gfx: string, letters: string): Map<number, number> {
  const counts = new Map<number, number>();
  const mask = styleMask(gfx);
  const sheet = styleSheet(gfx);
  if (!mask || !sheet) return counts;
  for (let frame = 0; frame < 9; frame++)
    for (let y = MASK_TOP; y < 32; y++)
      for (let x = 0; x < 16; x++) {
        if (!letters.includes(letterAt(mask, frame, x, y))) continue;
        const i = (y * sheet.width + frame * 16 + x) * 4;
        if (!sheet.data[i + 3]) continue;
        const color = (sheet.data[i]! << 16) | (sheet.data[i + 1]! << 8) | sheet.data[i + 2]!;
        // o marrom do contorno só conta longe da borda (no Red e na Leaf ele também é o cabelo)
        const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
          const nx = x + dx!, ny = y + dy!;
          return nx < 0 || nx >= 16 || ny < 0 || ny >= 32 || !sheet.data[(ny * sheet.width + frame * 16 + nx) * 4 + 3];
        });
        if (color === 0 || (OUTLINE.has(color) && edge) || SKIN.has(color)) continue;
        counts.set(color, (counts.get(color) ?? 0) + 1);
      }
  return counts;
}

// a roupa do Red e a da Leaf nas cores do desenho deles: nas fotos (as de frente), e na Bicycle e no Surf (as do mapa)
const PLAYER_OUTFIT: Record<string, { photo: Partial<Record<LookPart, number[]>>; map: Partial<Record<LookPart, number[]>> }> = {
  OBJ_EVENT_GFX_RED_NORMAL: {
    photo: { top: [0xff625a, 0xc54141, 0x8b2e2e], bottom: [0x7bbdde, 0x528bb4, 0x316a8b], shoes: [0xd5d5de, 0xc54141, 0x182952], bag: [0xffc55a, 0xbd9c5a, 0x7b5a52] },
    map: { top: [0xff6a4a, 0xc53939, 0x6a2929], bottom: [0x73a4c5, 0x39397b, 0x39397b], shoes: [0xff6a4a, 0xc53939, 0x39397b], bag: [0xffde5a, 0xbd9c39, 0x7b4141] },
  },
  OBJ_EVENT_GFX_GREEN_NORMAL: {
    photo: { top: [0x7bbdde, 0x528bb4, 0x316a8b], bottom: [0xff625a, 0xc54141, 0x8b2e2e], shoes: [0xffffff, 0xd5d5de, 0xc54141], bag: [0xffc55a, 0xbd9c5a, 0x7b5a52] },
    map: { top: [0x73a4c5, 0x4141d5, 0x39397b], bottom: [0xff6a4a, 0xc53939, 0x6a2929], shoes: [0xeeeeff, 0xb4b4d5, 0xc53939], bag: [0xffde5a, 0xbd9c39, 0x6a2929] },
  },
};

/**
 * O Swimmer ♂ anda sem camisa: na foto de costas do Red, o colete, a camiseta e as mangas viram pele (as costas e os
 * braços de fora, como no mapa), a menos que a cor da roupa tenha sido escolhida. De frente o colete aberto do Red não
 * vira peito, e a Leaf fica com a blusa: ali a roupa continua nas cores dele.
 */
const BARE_CHEST = new Set(["OBJ_EVENT_GFX_SWIMMER_M_LAND"]);
const PHOTO_SKIN = [0xffe6b4, 0xe6bd9c, 0xcd9473];
export function bareBack(look: Look, sheet: LookSheet): number[] | undefined {
  const body = styleGfx(look, "body");
  if (sheet !== "red_back" || !body || !BARE_CHEST.has(body) || SWATCHES.top[look.top]?.ramp) return undefined;
  return [...(SWATCHES.skin[look.skin]?.ramp ?? PHOTO_SKIN)];
}

// a barba (J) é da jaqueta no desenho, mas não dá a cor dela (a do Hiker é vermelha, não o cinza da barba)
const OUTFIT: [LookPart, string][] = [
  ["top", "T"],
  ["bottom", "B"],
  ["shoes", "F"],
  ["bag", "G"],
];

/**
 * As cores do cabelo, do chapéu e da roupa escolhidos, para os desenhos que não têm o boneco de 9 quadros (as fotos do
 * cartão e da batalha, a Bicycle e o Surf): cada parte que ficou com a cor original ganha os 3 tons do personagem.
 * outfitOnly: só a roupa (de Bicycle e surfando, onde a cabeça já vem vestida).
 */
/**
 * Nas fotos, a roupa clara de outro personagem ganha um tom médio mais claro: o pano branco das fotos do FireRed vai do
 * branco a um cinza-claro e só a sombra é cinza-escura (com o cinza do boneco do mapa no meio, uma perna da calça ficava
 * branca e a outra cinza-escura).
 */
function photoRamp(ramp: number[]): number[] {
  const sum = (color: number) => ((color >> 16) & 0xff) + ((color >> 8) & 0xff) + (color & 0xff);
  const [light, middle] = ramp;
  if (ramp.length < 3 || light === undefined || middle === undefined || sum(light) < 600 || sum(middle) / sum(light) >= 0.65) return ramp;
  const mix = [16, 8, 0].reduce((color, shift) => color | (Math.round((((light >> shift) & 0xff) + ((middle >> shift) & 0xff)) / 2) << shift), 0);
  return [light, mix, middle];
}

export function styleRamps(look: Look, outfitOnly = false, photo = false): Partial<Record<LookPart, number[]>> {
  const ramps: Partial<Record<LookPart, number[]>> = {};
  const free = (part: LookPart) => !SWATCHES[part][look[part]]?.ramp;
  const body = styleGfx(look, "body");
  if (body)
    for (const [part, letters] of OUTFIT) {
      const own = PLAYER_OUTFIT[body]?.[photo ? "photo" : "map"][part];
      const ramp = !free(part) ? null : own ? [...own] : outfitRamp(lettersColors(body, letters), part, photo);
      if (ramp) ramps[part] = ramp;
    }
  if (outfitOnly) return ramps;
  const head = styleGfx(look, "head");
  if (head && free("hair")) {
    const hatted = lettersColors(head, "H").size > 0;
    const ramp = (hatted ? HIDDEN_HAIR[head] : undefined) ?? rampOf(lettersColors(head, "A"));
    if (ramp) ramps.hair = ramp;
  }
  const hat = look.cap >= 2 ? LOOK_HATS[look.cap]?.gfx : undefined;
  const main = hat ? HAT_MAIN[hat.replace("OBJ_EVENT_GFX_", "")] : undefined;
  if (main && free("hat")) ramps.hat = rampOf(new Map(main.map((color) => [color, 1]))) ?? main;
  return ramps;
}

export { FEMALE as DOME_FEMALE, DOME };
