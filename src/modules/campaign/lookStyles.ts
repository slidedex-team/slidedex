import { existsSync, readFileSync } from "node:fs";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { lookMask, SWATCHES, type Look, type LookSheet } from "./look.js";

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
const SKIN = new Map<number, 0 | 1>([
  [0xffc594, 0],
  [0xffd5b4, 0],
  [0xf6bd94, 0],
  [0xde9473, 1],
]);
const OUTLINE = new Set([0x000000, 0x7b4141]);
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

function pixels(source: StyleSource, index: number, letter: "A" | "H", fromOwn?: RgbaImage): Pixel[] {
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
      out.push({ x, y: y + dy, color: found === "P" ? 0xffd5b4 : (image.data[i]! << 16) | (image.data[i + 1]! << 8) | image.data[i + 2]!, ...(found === "K" && { keep: true }) });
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
  for (let y = neck; y < 32; y++)
    for (let x = 0; x < 16; x++) {
      const letter = letterAt(mask, index, x, y);
      let color = colorOf(index, x, y);
      // o cabelo comprido dele só cobre as costas (de frente e de lado ele sai junto com a cabeça)
      if (color < 0 || letter === "." || (letter === "X" && FACING[index] !== 1)) continue;
      const part = BODY_PARTS[letter];
      if (part === "skin") color = skinRamp[SKIN.get(color) ?? 0] ?? color;
      else if (part) {
        // o cabelo comprido dele que cobria as costas vira jaqueta (na cor escolhida ou na dele)
        const piece = part === "cape" ? "top" : part;
        const tops = [...(colors.get("top") ?? [])].sort((a, b) => light(b) - light(a));
        const ramp = SWATCHES[piece][look[piece]]?.ramp ?? (part === "cape" && tops.length ? [tops[0]!, tops[Math.floor(tops.length / 2)]!, tops[tops.length - 1]!] : null);
        const tone = tones.get(part)?.get(color);
        if (ramp && tone !== undefined) color = ramp[tone]!;
      }
      const i = (y * frame.width + x) * 4;
      data[i] = (color >> 16) & 0xff;
      data[i + 1] = (color >> 8) & 0xff;
      data[i + 2] = color & 0xff;
      data[i + 3] = 255;
    }
  // a cabeça do jogador (rosto, cabelo, boné e o contorno) por cima, até o queixo
  const head = playerNeck(index);
  for (let y = 0; y < head; y++)
    for (let x = 0; x < 16; x++) {
      const letter = own?.rows[y]?.[index * 16 + x];
      const i = (y * frame.width + x) * 4;
      if (!frame.data[i + 3] || !letter || !"sah-".includes(letter)) continue;
      data.set(frame.data.subarray(i, i + 4), i);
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
  const hadHat = (hair ? pixels(hair, index, "H") : ownHat).length > 0;
  const hairColors = SWATCHES.hair[look.hair]?.ramp ?? null;
  if (hadHat && dome) {
    const visible = hair ? layer : ownHair;
    // o jogador sem o boné: o cabelo dele na cor escolhida (ou na do jogo)
    const ownRamp = hairColors ?? [...(playerTones?.get("a") ?? new Map())].sort((a, b) => a[1] - b[1]).map(([color]) => color);
    const all = (source: StyleSource) => Array.from({ length: 9 }, (_, frameIndex) => pixels(source, frameIndex, "A")).flat();
    const ramp = hair ? (hairColors ?? HIDDEN_HAIR[hair.gfx] ?? hairRamp(all(hair)) ?? hairRamp(all(dome))) : ownRamp;
    // de costas, o cabelo dele inteiro; de frente e de lado, só acima dos olhos
    const top = recolor(pixels(dome, index, "A").filter((pixel) => pixel.y < eye || FACING[index] === 1), ramp, skinRamp);
    const taken = new Set(visible.map((pixel) => pixel.x + "," + pixel.y));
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
  // onde o cabelo do jogador saiu e o novo não cobre: no meio do corpo (o cabelo comprido da Leaf cobria as costas), a
  // roupa; na beira, o contorno; fora disso fica transparente
  const removed = [...ownHat, ...ownHair].filter((pixel) => pixel.y < keepBelow && !data[at(pixel.x, pixel.y) + 3]);
  const alpha = (x: number, y: number) => x >= 0 && x < frame.width && y >= 0 && y < frame.height && data[at(x, y) + 3]! > 0;
  const colorAt = (x: number, y: number) => (data[at(x, y)]! << 16) | (data[at(x, y) + 1]! << 8) | data[at(x, y) + 2]!;
  const topRamp = SWATCHES.top[look.top]?.ramp ?? [...(playerTones?.get("t") ?? new Map())].sort((a, b) => a[1] - b[1]).map(([color]) => color);
  // atrás da cabeça (a Leaf de lado), o cabelo novo desce até a nuca onde o comprido dela estava
  const nape = hairRamp(layer.filter((pixel) => drawn.has(pixel.x + "," + pixel.y)));
  for (let y = eye; y < eye + 2 && nape && FACING[index] !== 0; y++)
    for (const pixel of removed)
      if (pixel.y === y && !alpha(pixel.x, y) && drawn.has(pixel.x + "," + (y - 1))) {
        // a cor de cima continua (cabelo vira cabelo, e a careca do Velho vira pescoço)
        const above = [1, 2, 3].map((up) => (alpha(pixel.x, y - up) ? colorAt(pixel.x, y - up) : -1)).find((color) => color >= 0 && !OUTLINE.has(color));
        put({ ...pixel, color: above ?? nape[1]! });
        drawn.add(pixel.x + "," + y);
      }
  const inside = removed.filter((pixel) => FACING[index] === 1 && pixel.y >= eye + 2 && [...Array(pixel.x).keys()].some((x) => alpha(x, pixel.y)) && [...Array(frame.width - pixel.x - 1).keys()].some((k) => alpha(pixel.x + 1 + k, pixel.y)));
  for (const pixel of inside) put({ ...pixel, color: topRamp[1] ?? topRamp[0] ?? 0 });
  const opaque = (x: number, y: number) => (kept.has(x + "," + y) || drawn.has(x + "," + y)) && alpha(x, y) && !OUTLINE.has(colorAt(x, y));
  const edge = removed.filter((pixel) => !data[at(pixel.x, pixel.y) + 3] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => opaque(pixel.x + dx!, pixel.y + dy!)));
  for (const pixel of edge) put({ ...pixel, color: 0 });

  // o chapéu por cima; o cabelo que passava acima dele, na mesma coluna, some
  const hatLayer = hat === null ? [] : hat ? paintHat(pixels(hat, index, "H"), hat.gfx, SWATCHES.hat[look.hat]?.ramp ?? null, skinRamp) : ownHat;
  const hatTop = new Map<number, number>();
  for (const pixel of hatLayer) hatTop.set(pixel.x, Math.min(hatTop.get(pixel.x) ?? 99, pixel.y));
  for (const key of drawn) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    if (y < (hatTop.get(x) ?? -1)) data[at(x, y) + 3] = 0;
  }
  for (const pixel of hatLayer) put(pixel);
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
export function transplantHead(frame: RgbaImage, sides: { plain: RgbaImage; dressed: RgbaImage }[], neck: number, ownRows: string[] | undefined, index: number): RgbaImage {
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
  if (ownRows)
    for (let y = 0; y < frame.height; y++)
      for (let x = 0; x < frame.width; x++) if ("ha".includes(ownRows[y]?.[index * frame.width + x] ?? ".")) data[at(frame, x, y) + 3] = 0;
  for (let y = 0; y < neck; y++)
    for (let x = 0; x < dressed.width; x++) {
      const a = at(dressed, x, y);
      const fx = x + best.dx, fy = y + best.dy;
      if (!dressed.data[a + 3] || fx < 0 || fy < 0 || fx >= frame.width || fy >= frame.height) continue;
      data.set(dressed.data.subarray(a, a + 4), at(frame, fx, fy));
    }
  return { width: frame.width, height: frame.height, data };
}

export { FEMALE as DOME_FEMALE, DOME };
