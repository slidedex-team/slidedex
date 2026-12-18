import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { LOOK_HATS, lookMask, styleGfx, SWATCHES, type Look, type LookSheet } from "./look.js";
import { bareBack, LONG_HAIR, styleRamps } from "./lookStyles.js";

/**
 * A foto de costas da batalha (5 quadros de 64×64: parado e o arremesso da Poké Ball). O FireRed só tem foto de costas do
 * Red, da Leaf, do Poké Dude e do Velho, então o chapéu de costas é um destes três formatos, nas cores do chapéu escolhido:
 * o boné do Red (os bonés, o do Fisherman também), o chapéu de aba da Leaf (os chapéus de aba) e uma touca no formato da cabeça (a touca do
 * Swimmer e, mais altos, o chapéu do Sailor e o gorro do Chef). Sem chapéu, o chapéu vira cabelo no formato da cabeça.
 * Cada quadro é tratado sozinho: o chapéu do outro personagem entra no mesmo quadro dele, encaixado pela nuca e pelo alto
 * da cabeça.
 */
const BRIM = new Set(["GREEN_NORMAL", "BUG_CATCHER", "HIKER", "GENTLEMAN"]);
const DOME: Record<string, number> = { SWIMMER_M_LAND: 0, SAILOR: 2, CHEF: 4, CAPTAIN: 1, POLICEMAN: 1 };
/** Os quepes (Capitão e Policial): a copa chata e mais larga que a cabeça, por cima de uma faixa escura. */
const PEAKED = new Set(["CAPTAIN", "POLICEMAN"]);
/** Os bonés que não têm a aba branca do boné do Red (o do Youngster e o do Fisherman têm aba clara também de frente). */
const PLAIN_VISOR = new Set(["CAMPER", "PICNICKER", "ROCKET_M", "ROCKET_F"]);
/** As cores que acompanham o chapéu sem ser o tecido: a aba branca do boné do Red e a faixa vermelha do chapéu da Leaf. */
const TRIM = new Set([0xc5c5de, 0xeeeeff, 0x39397b, 0xb4b4d5, 0xff735a, 0xcd624a, 0xff6a4a, 0xc53939]);
/** O cabelo de costas quando nenhum foi escolhido: o castanho da foto. */
const BACK_HAIR = [0xb48341, 0x8b624a, 0x5a4129];
const OUTLINE = 0x000000;

type Shape = { kind: "own" } | { kind: "bare" } | { kind: "dome"; stretch: number } | { kind: "donor" };

interface Head {
  /** o tecido do chapéu: posição (y * 64 + x, no quadro) → tom 0, 1 ou 2 */
  crown: Map<number, number>;
  /** a aba e a faixa, nas cores delas */
  trim: Map<number, number>;
  /** o contorno escuro em volta */
  edge: Set<number>;
  /** a abertura de trás do boné do Red (preta) */
  hole: Set<number>;
  top: number;
  bottom: number;
  /** a largura da cabeça (sem a aba) */
  left: number;
  right: number;
  /** a nuca: o x mais à esquerda da copa, 6 linhas abaixo do alto */
  nape: number;
}

const images = new Map<string, RgbaImage | null>();
function load(file: string): RgbaImage | undefined {
  if (!images.has(file)) {
    const absolute = path.isAbsolute(file) ? file : paths.resolve(file);
    let image: RgbaImage | null = null;
    if (existsSync(absolute)) {
      const buffer = readFileSync(absolute);
      const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
      image = { width: png.width, height: png.height, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
    }
    images.set(file, image);
  }
  return images.get(file) ?? undefined;
}

const brightness = (color: number) => ((color >> 16) & 0xff) + ((color >> 8) & 0xff) + (color & 0xff);
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const AROUND = [...SIDES, [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;

/** O chapéu de um quadro: o tecido pela máscara (h), a aba e a faixa ligadas a ele e o contorno escuro em volta. */
function headOf(image: RgbaImage, sheet: LookSheet, frame: number): Head | undefined {
  const mask = lookMask(sheet);
  if (!mask) return undefined;
  const tones = mask.tones.get("h") ?? new Map();
  const base = frame * 64;
  const color = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= 64 || y >= 64) return -1;
    const i = ((base + y) * image.width + x) * 4;
    return image.data[i + 3] ? (image.data[i]! << 16) | (image.data[i + 1]! << 8) | image.data[i + 2]! : -1;
  };
  const crown = new Map<number, number>();
  for (let y = 0; y < 64; y++) {
    const row = mask.rows[base + y] ?? "";
    for (let x = 0; x < 64; x++) if (row[x] === "h" && color(x, y) >= 0) crown.set(y * 64 + x, tones.get(color(x, y)) ?? 1);
  }
  if (!crown.size) return undefined;
  const ys = [...crown.keys()].map((key) => Math.floor(key / 64));
  const top = Math.min(...ys), bottom = Math.max(...ys);
  const hole = new Set<number>();
  // os buracos pretos dentro da copa (a abertura de trás do boné) são tecido escuro
  for (let y = top; y <= bottom; y++)
    for (let x = 0; x < 64; x++) {
      const key = y * 64 + x;
      if (crown.has(key) || color(x, y) < 0 || brightness(color(x, y)) > 60) continue;
      const enclosed = SIDES.every(([dx, dy]) => {
        for (let k = 1; k < 5; k++) if (crown.has((y + dy * k) * 64 + x + dx * k)) return true;
        return false;
      });
      if (enclosed) {
        crown.set(key, 2);
        hole.add(key);
      }
    }
  const trim = new Map<number, number>();
  const stack = [...crown.keys()];
  while (stack.length) {
    const key = stack.pop()!;
    const x = key % 64, y = Math.floor(key / 64);
    for (const [dx, dy] of AROUND) {
      const nx = x + dx, ny = y + dy, next = ny * 64 + nx;
      if (ny < top - 2 || ny > bottom + 2 || crown.has(next) || trim.has(next) || !TRIM.has(color(nx, ny))) continue;
      trim.set(next, color(nx, ny));
      stack.push(next);
    }
  }
  const edge = new Set<number>();
  for (const key of [...crown.keys(), ...trim.keys()]) {
    const x = key % 64, y = Math.floor(key / 64);
    for (const [dx, dy] of AROUND) {
      const next = (y + dy) * 64 + x + dx;
      const around = color(x + dx, y + dy);
      // na Leaf, a aba é contornada pelo castanho escuro do cabelo
      if (!crown.has(next) && !trim.has(next) && around >= 0 && (brightness(around) < 60 || (sheet === "leaf_back" && around === 0x5a4129))) edge.add(next);
    }
  }
  const upper = [...crown.keys()].filter((key) => Math.floor(key / 64) <= bottom - 4).map((key) => key % 64);
  const napeRow = [...crown.keys()].filter((key) => Math.floor(key / 64) === top + 6).map((key) => key % 64);
  return { crown, trim, edge, hole, top, bottom, left: Math.min(...upper), right: Math.max(...upper), nape: napeRow.length ? Math.min(...napeRow) : Math.min(...upper) };
}

/** A sombra da aba no cabelo: em cada coluna embaixo do chapéu, até 4 pixels seguidos do tom mais escuro do cabelo logo abaixo dele. */
function brimShadow(image: RgbaImage, sheet: LookSheet, frame: number, hat: Iterable<number>): Set<number> {
  const mask = lookMask(sheet);
  const tones = mask?.tones.get("a") ?? new Map<number, number>();
  const color = (x: number, y: number) => {
    const i = ((frame * 64 + y) * image.width + x) * 4;
    return image.data[i + 3] ? (image.data[i]! << 16) | (image.data[i + 1]! << 8) | image.data[i + 2]! : -1;
  };
  const lowest = new Map<number, number>();
  for (const key of hat) lowest.set(key % 64, Math.max(lowest.get(key % 64) ?? -1, Math.floor(key / 64)));
  const shadow = new Set<number>();
  for (const [x, from] of lowest) {
    let found = 0;
    for (let y = from + 1; y < Math.min(64, from + 6) && found < 4; y++) {
      const value = color(x, y);
      if (value < 0 || value === OUTLINE) {
        if (found) break;
        continue;
      }
      if (mask?.rows[frame * 64 + y]?.[x] !== "a" || tones.get(value) !== 2) break;
      shadow.add(y * 64 + x);
      found++;
    }
  }
  return shadow;
}

/**
 * A ponta de cabelo que ficava embaixo da aba e sai para fora da cabeça sem chapéu (um degrau que volta logo abaixo): as
 * colunas à esquerda de `side`, da linha `bottom` (a de baixo da cabeça) até 6 abaixo, que terminam no fundo. A coluna que
 * continua para baixo é o cabelo de trás e fica. A nova beira ganha contorno.
 */
function cutStep(data: Uint8Array, frame: number, bottom: number, side: number, isHair: (x: number, y: number) => boolean) {
  const at = (x: number, y: number) => ((frame * 64 + y) * 64 + x) * 4;
  const alpha = (x: number, y: number) => x >= 0 && y >= 0 && x < 64 && y < 64 && data[at(x, y) + 3]! > 0;
  const hairy = (x: number, y: number) => alpha(x, y) && (isHair(x, y) || data[at(x, y)]! + data[at(x, y) + 1]! + data[at(x, y) + 2]! === 0);
  const cut = new Set<number>();
  let leftmost = side;
  for (let x = side - 1; x >= 0; x--) {
    let y = bottom;
    while (y <= bottom + 6 && !alpha(x, y)) y++;
    const from = y;
    while (y <= bottom + 6 && hairy(x, y)) y++;
    if (y === from) break;
    if (y > bottom + 6 || alpha(x, y)) {
      if (cut.size) break;
      continue;
    }
    for (let k = from; k < y; k++) cut.add(k * 64 + x);
    leftmost = x;
  }
  for (const key of cut) data[at(key % 64, Math.floor(key / 64)) + 3] = 0;
  for (const y of new Set([...cut].map((key) => Math.floor(key / 64))))
    for (let x = leftmost; x <= side + 1; x++)
      if (alpha(x, y)) {
        if (!alpha(x - 1, y)) data.set([0, 0, 0, 255], at(x, y));
        break;
      }
}

/**
 * Sem chapéu, os riscos pretos da beira da sombra da aba (entre as mechas, logo abaixo dela) ficam no tom escuro do cabelo:
 * os pretos cercados só de cabelo e de preto, com cabelo em pelo menos 2 lados, até 3 linhas abaixo da sombra.
 */
function softenShadowLines(data: Uint8Array, frame: number, shadow: Iterable<number>, isHair: (x: number, y: number) => boolean, dark: number) {
  const keys = [...shadow];
  if (!keys.length) return;
  const at = (x: number, y: number) => ((frame * 64 + y) * 64 + x) * 4;
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < 64 && y < 64 && data[at(x, y) + 3]! > 0;
  const black = (x: number, y: number) => opaque(x, y) && data[at(x, y)]! + data[at(x, y) + 1]! + data[at(x, y) + 2]! === 0;
  const xs = keys.map((key) => key % 64), ys = keys.map((key) => Math.floor(key / 64));
  const lines: number[] = [];
  for (let y = Math.min(...ys); y <= Math.min(63, Math.max(...ys) + 3); y++)
    for (let x = Math.min(...xs) + 1; x < Math.max(...xs); x++)
      if (black(x, y) && SIDES.every(([ox, oy]) => black(x + ox, y + oy) || isHair(x + ox, y + oy)) && SIDES.filter(([ox, oy]) => isHair(x + ox, y + oy) && !black(x + ox, y + oy)).length >= 2) lines.push(y * 64 + x);
  for (const key of lines) data.set([(dark >> 16) & 0xff, (dark >> 8) & 0xff, dark & 0xff, 255], at(key % 64, Math.floor(key / 64)));
}

/** O formato do chapéu escolhido de costas. */
function shapeOf(look: Look, sheet: LookSheet): Shape {
  if (look.cap === 0) return { kind: "own" };
  if (look.cap === 1) return { kind: "bare" };
  const key = LOOK_HATS[look.cap]?.gfx?.replace("OBJ_EVENT_GFX_", "");
  if (!key) return { kind: "own" };
  if (key in DOME) return { kind: "dome", stretch: DOME[key]! };
  const brim = BRIM.has(key);
  return brim === (sheet === "leaf_back") ? { kind: "own" } : { kind: "donor" };
}

/**
 * Veste a foto de costas: `painted` já tem as cores (a máscara pinta o chapéu, o cabelo e a roupa); aqui muda a forma do
 * chapéu. `file` é a foto (para achar a do outro personagem na mesma pasta).
 */
export function dressBack(raw: RgbaImage, painted: RgbaImage, sheet: LookSheet, look: Look, file?: string): RgbaImage {
  const hatted = sleeves(raw, dressBackHat(raw, painted, sheet, look, file), sheet, look);
  const head = styleGfx(look, "head");
  if (sheet === "leaf_back" && head && !LONG_HAIR.has(head) && raw.width === 64) return cutBackHair(hatted, look);
  if (sheet === "red_back" && head && LONG_HAIR.has(head) && raw.width === 64) return growBackHair(hatted, raw, look, file);
  return hatted;
}

/**
 * As mangas da camiseta do Red (azul-marinho de costas, preta de frente, por baixo do colete) vão na cor da roupa de outro
 * personagem: o jaleco do Scientist, o quimono do Black Belt e a camisa do Hiker têm manga. São os pedaços grandes dessas
 * cores (os pequenos, de até 13 pixels, são a munhequeira, o contorno da gola e a beira da aba); de frente, só os que
 * encostam no braço (a barra da camiseta embaixo do colete fica). A roupa do próprio Red e as sem manga (a regata do
 * Poké Dude, a da Beauty, a da Crush Girl, a blusa da Leaf e as de banho) deixam a camiseta como está, igual a só trocar a
 * cor da jaqueta.
 */
const SLEEVELESS = new Set(["RED_NORMAL", "GREEN_NORMAL", "TEACHY_TV_HOST", "BEAUTY", "CRUSH_GIRL", "SWIMMER_M_LAND", "SWIMMER_F_LAND"].map((gfx) => "OBJ_EVENT_GFX_" + gfx));
const SLEEVES: Partial<Record<LookSheet, { colors: Record<number, number>; arm: boolean }>> = {
  red_back: { colors: { 0x5a62bd: 0, 0x39397b: 1 }, arm: false },
  red_front: { colors: { 0x31416a: 0, 0x182952: 1, 0x081020: 2 }, arm: true },
};
export function sleeves(raw: RgbaImage, image: RgbaImage, sheet: LookSheet, look: Look): RgbaImage {
  const sleeve = SLEEVES[sheet];
  const body = styleGfx(look, "body");
  const bare = bareBack(look, sheet);
  if (!sleeve || !body || (SLEEVELESS.has(body) && !bare) || raw.width !== 64) return image;
  const ramp = bare ?? SWATCHES.top[look.top]?.ramp ?? styleRamps(look, false, true).top;
  if (!ramp) return image;
  // sem camisa, a gola branca da camiseta também vira pele (o pescoço)
  const colors: Record<number, number> = bare && sheet === "red_back" ? { ...sleeve.colors, 0xeeeeff: 0, 0xc5c5de: 1 } : sleeve.colors;
  const rows = lookMask(sheet)?.rows ?? [];
  const data = new Uint8Array(image.data);
  for (let frame = 0; (frame + 1) * 64 <= raw.height; frame++) {
    // abaixo da cabeça: de costas, do chapéu; de frente, dos olhos
    const head = sheet === "red_back" ? (headOf(raw, sheet, frame)?.bottom ?? 0) + 2 : 22;
    const color = (key: number) => {
      const i = (frame * 64 * 64 + key) * 4;
      return raw.data[i + 3] ? (raw.data[i]! << 16) | (raw.data[i + 1]! << 8) | raw.data[i + 2]! : -1;
    };
    const free = (key: number) => color(key) in colors && rows[frame * 64 + Math.floor(key / 64)]?.[key % 64] === "-";
    const seen = new Set<number>();
    for (let start = head * 64; start < 64 * 64; start++) {
      if (seen.has(start) || !free(start)) continue;
      const piece = [start];
      seen.add(start);
      for (let k = 0; k < piece.length; k++)
        for (const [ox, oy] of SIDES) {
          const x = (piece[k]! % 64) + ox, y = Math.floor(piece[k]! / 64) + oy, next = y * 64 + x;
          if (x < 0 || x >= 64 || y < head || y >= 64 || seen.has(next) || !free(next)) continue;
          seen.add(next);
          piece.push(next);
        }
      if (piece.length < 14) continue;
      const touchesArm = piece.some((key) => SIDES.some(([ox, oy]) => rows[frame * 64 + Math.floor(key / 64) + oy]?.[(key % 64) + ox] === "s"));
      if (sleeve.arm && !touchesArm) continue;
      for (const key of piece) {
        const value = ramp[colors[color(key)]!] ?? ramp[ramp.length - 1]!;
        data.set([(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff], (frame * 64 * 64 + key) * 4);
      }
    }
  }
  return { width: image.width, height: image.height, data };
}

/** O primeiro pedaço de pele embaixo do chapéu (a orelha e a bochecha): o ponto que encaixa a cabeça do Red na da Leaf. */
function faceAnchor(image: RgbaImage, sheet: LookSheet, frame: number, head: Head): { x: number; y: number } | undefined {
  const rows = lookMask(sheet)?.rows ?? [];
  // só a pele embaixo do chapéu (a mão levantada do arremesso fica de fora)
  const skin = (x: number, y: number) => x >= head.left && x <= head.right + 8 && rows[frame * 64 + y]?.[x] === "s" && image.data[((frame * 64 + y) * 64 + x) * 4 + 3]! > 0;
  for (let y = head.top; y < 64; y++) {
    if (![...Array(64).keys()].some((x) => skin(x, y))) continue;
    const xs = [0, 1, 2].flatMap((dy) => [...Array(64).keys()].filter((x) => skin(x, y + dy)));
    return { x: Math.min(...xs), y };
  }
  return undefined;
}

/**
 * O Red de cabelo comprido, de costas: o cabelo comprido da Leaf do mesmo quadro (o que fica embaixo do chapéu dela),
 * encaixado pela orelha, por cima das costas e da mochila e atrás da pele, na cor do cabelo escolhido, com o contorno dela.
 */
function growBackHair(image: RgbaImage, raw: RgbaImage, look: Look, file?: string): RgbaImage {
  const leaf = load(file?.replace(/red-back\.png$/, "leaf-back.png") ?? "assets/battle/firered-leafgreen/trainers/leaf-back.png");
  const leafMask = lookMask("leaf_back");
  const redMask = lookMask("red_back");
  if (!leaf || !leafMask || !redMask) return image;
  const ramps = styleRamps(look, false, true);
  const hair = SWATCHES.hair[look.hair]?.ramp ?? ramps.hair ?? BACK_HAIR;
  const tones = leafMask.tones.get("a") ?? new Map<number, number>();
  const data = new Uint8Array(image.data);
  for (let frame = 0; (frame + 1) * 64 <= Math.min(image.height, leaf.height); frame++) {
    const redHead = headOf(raw, "red_back", frame), leafHead = headOf(leaf, "leaf_back", frame);
    const mine = redHead && faceAnchor(raw, "red_back", frame, redHead), theirs = leafHead && faceAnchor(leaf, "leaf_back", frame, leafHead);
    if (!mine || !theirs || !redHead || !leafHead) continue;
    const dx = mine.x - theirs.x, dy = mine.y - theirs.y;
    const color = (x: number, y: number) => {
      const i = ((frame * 64 + y) * 64 + x) * 4;
      return leaf.data[i + 3] ? (leaf.data[i]! << 16) | (leaf.data[i + 1]! << 8) | leaf.data[i + 2]! : -1;
    };
    // o rosto do Red fica por cima: em cada linha da cabeça, nada do cabelo novo da beirada do rosto para a direita
    const faceLeft = new Map<number, number>();
    for (let y = mine.y; y < 64; y++) {
      const xs = [...Array(64).keys()].filter((x) => x >= mine.x - 3 && x <= redHead.right + 8 && redMask.rows[frame * 64 + y]?.[x] === "s");
      if (!xs.length) break;
      faceLeft.set(y, Math.min(...xs));
    }
    const free = (x: number, y: number) =>
      x >= 0 && y > redHead.bottom && x < 64 && y < 64 && redMask.rows[frame * 64 + y]?.[x] !== "s" && x < (faceLeft.get(y) ?? faceLeft.get(y - 1) ?? 99) - 1;
    const strands = new Set<number>();
    for (let y = leafHead.bottom + 1; y < 64; y++)
      for (let x = 0; x < 64; x++) if (leafMask.rows[frame * 64 + y]?.[x] === "a" && color(x, y) >= 0) strands.add(y * 64 + x);
    const put = (x: number, y: number, value: number) => data.set([(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff, 255], ((frame * 64 + y) * 64 + x) * 4);
    for (const key of strands) {
      const x = key % 64, y = Math.floor(key / 64);
      for (const [ox, oy] of AROUND) {
        const nx = x + ox, ny = y + oy;
        if (strands.has(ny * 64 + nx) || color(nx, ny) < 0 || brightness(color(nx, ny)) >= 60) continue;
        if (free(nx + dx, ny + dy)) put(nx + dx, ny + dy, OUTLINE);
      }
    }
    // sem chapéu, sem a sombra da aba da Leaf no alto do cabelo
    const shadow = look.cap === 1 ? brimShadow(leaf, "leaf_back", frame, [...leafHead.crown.keys(), ...leafHead.trim.keys(), ...leafHead.edge]) : new Set<number>();
    const placed = new Set<number>();
    for (const key of strands) {
      const x = key % 64, y = Math.floor(key / 64);
      if (!free(x + dx, y + dy)) continue;
      put(x + dx, y + dy, shadow.has(key) ? hair[1]! : (hair[tones.get(color(x, y)) ?? 1] ?? hair[hair.length - 1]!));
      placed.add((y + dy) * 64 + x + dx);
    }
    // contorno onde o cabelo encosta no fundo, e os buracos de um pixel entre o cabelo e o corpo
    const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < 64 && y < 64 && data[((frame * 64 + y) * 64 + x) * 4 + 3]! > 0;
    for (const key of placed) {
      const x = key % 64, y = Math.floor(key / 64);
      for (const [ox, oy] of SIDES) if (x + ox >= 0 && y + oy >= 0 && x + ox < 64 && y + oy < 64 && !opaque(x + ox, y + oy)) put(x + ox, y + oy, OUTLINE);
    }
    for (let y = redHead.bottom; y < 64; y++)
      for (let x = 0; x < 64; x++)
        if (!opaque(x, y) && SIDES.every(([ox, oy]) => opaque(x + ox, y + oy)) && SIDES.some(([ox, oy]) => placed.has((y + oy) * 64 + x + ox))) put(x, y, OUTLINE);
    if (look.cap === 1) {
      const lit = (x: number, y: number) => opaque(x, y) && data[((frame * 64 + y) * 64 + x) * 4]! + data[((frame * 64 + y) * 64 + x) * 4 + 1]! + data[((frame * 64 + y) * 64 + x) * 4 + 2]! > 0;
      const side = Math.min(...[redHead.bottom - 1, redHead.bottom].flatMap((y) => [...Array(64).keys()].filter((x) => lit(x, y)))) - 1;
      cutStep(data, frame, redHead.bottom, side, (x, y) => placed.has(y * 64 + x));
      softenShadowLines(data, frame, [...shadow].map((key) => key + dy * 64 + dx), (x, y) => placed.has(y * 64 + x), hair[2] ?? hair[hair.length - 1]!);
    }
  }
  return { width: image.width, height: image.height, data };
}

/**
 * A Leaf de cabelo curto, de costas: o cabelo comprido sai e no lugar dele entram a nuca, os ombros, a blusa e a alça da
 * bolsa, desenhados à mão quadro a quadro (o FireRed não tem o corpo dela sem o cabelo), a partir da linha y. Letras: o contorno, a/A/B o cabelo, s/S a pele, t/T a blusa,
 * g/G a alça; "." apaga e " " deixa o que já está.
 */
const LEAF_SHORT: { y: number; rows: string[] }[] = [
  {
    y: 36,
    rows: [
      ".................",
      "................",
      ".................oAAAABAAAAABAAAAB",
      "..................oBAABBAABBABBSSSS",
      "...................oBBoBBBoBBBoSSSS",
      "....................oo.ooooSSSSSSSS    ...",
      "........................ossSTTTTTTTToo....",
      ".......................osssGTttttttTTo....",
      "......................ossSGGtttTTTTTTo....",
      ".....................osssS GTtTTTTTTTo....",
      "....................ossS    TtTTTTTTTo....",
      "....................oss sS   TTTTTTTTo....",
      ".....................o    S   TTTTTTTo....",
      ".....................          TTTTTo.....",
      ".....................      S     TTT o....",
      ".....................o            TT  ....",
      "....................               TT o...",
      "....................o    S S       T   ...",
      "...................",
      "...................     oo",
      "                       S",
    ],
  },
  {
    y: 42,
    rows: [
      "              ..oAAAABAAAAABAAAAB",
      "              ...oBAABBAABBABBSSSSS   o...",
      "              ....oBBoBBBoBBBoSSSSSSSo....",
      "              .....oo.ooooSSSSSSSSSSSo....",
      "              ............oSSSSSSSSSSo....",
      "              ............ossSTTTTTTTo....",
      "              ...........ossStttTGGTTo....",
      "              ..........osssStTTTGGTTo....",
      "              .........osssSTTTTTGGTToooo.",
      "              ........osssSoTTTT   T     .",
      "              .......osssSoTTTTT  G",
      "              ......osssSoTTTTTTGGT",
      "              .....osssSoTTTTTTGGTT",
      "              ....osssSoTTTTTTGGTTT S",
      "              ..oosssSoTTTTTTGGTT",
      "                ssssSoTTTTTTGGTTT  T",
      "                 ssSoTTTTTTGGT T",
      "                  SoTTTTTTGGTT",
      "                    oTTTTTGG",
      "                    .oTTTT G",
    ],
  },
  {
    y: 39,
    rows: [
      "                ......oAAAABAAAAABAAAAB",
      "                .......oBAABBAABBABBSSSS",
      "                ........oBBoBBBoBBBoSSSS",
      "                 ........oo.ooooSSSSSSSS    ....",
      "                 o.............oSSSSSSSSS  .....",
      "                  o............oSSSSSSSSSo......",
      "                   ooooooooooooSSSSSSSSSo.......",
      "                  SsssSTTTTTTTTTTTTTTTTo........",
      "                  SssStttTTTTTTTTGGTTTo.........",
      "                  oSTTTTTTTTTTTTTGGTTo..........",
      "                 .oTTTTTTTTTTTTTG GTooooo.......",
      "                ..oTTTTTTTTTTTTT   os    .......",
      "                ..oTTTTTTTTTTTTT   o    o.......",
      "                ...oTTTTTTTTTTT   o       ......",
      "                ...oTTTTTTTTTTG   o",
      "                ....oTTTTTTTTG   o",
      "                ....oTTTTTTTGG",
      "                .....oTTTTTGG",
      "                ......oTTTGG",
    ],
  },
  {
    y: 32,
    rows: [
      ".............o",
      ".............o",
      ".............o",
      ".............o",
      ".............o",
      "..............oAAAABAAAAABAAAA",
      "...............oBAABBAABBABBSSS",
      "................oBBoBBBoBBBoSSS",
      ".................oo.ooooSSSSSS      .....",
      ".......................oSSSSSS     ......",
      "................ooooooosSTTTTTo..........",
      "...............oGGGsSTTTTTTTTo...........",
      "..............       TTTTTTTTT ..........",
      ".............o     TTTTTTTTTTT",
      "............       TTTTTTTTTT",
      "...........        GGTTTTTT",
      ".........         TTGTT  TTT",
      "                       G TTT",
      "                         TTT",
      "                         TT",
    ],
  },
  {
    y: 35,
    rows: [
      "..............o",
      "...............o",
      "...............o",
      "...............o",
      "...............o",
      "...............o",
      "................oAAAABAAAAABAAAA",
      ".................oBAABBAABBABBSSS",
      "..................oBBoBBBoBBBoSSS",
      "...................oo.ooooSSSSSS      .....",
      ".........................oSSSSSS     ......",
      "..................ooooooosSTTTTTo",
      ".................oGGGsSTTTTTTTTo",
      "................       TTTTTTT",
      "...............o     TTTTTTT",
      "  ............       TTTTTT",
      "  ...........        GGTTTTTTT",
      "  .........         TTGTT TTTT",
      "                         GTTTT",
      "                          TTTT",
      "                          TTT",
    ],
  },
];

function cutBackHair(image: RgbaImage, look: Look): RgbaImage {
  const ramps = styleRamps(look, false, true);
  const ramp = (part: "hair" | "skin" | "top" | "bag", original: number[]) => SWATCHES[part][look[part]]?.ramp ?? ramps[part] ?? original;
  const hair = SWATCHES.hair[look.hair]?.ramp ?? ramps.hair ?? BACK_HAIR;
  const skin = ramp("skin", [0xffe6b4, 0xdebd9c]);
  const top = ramp("top", [0x73a4c5, 0x39397b]);
  const bag = ramp("bag", [0xffde6a, 0xdeb46a]);
  const colors: Record<string, number> = { o: OUTLINE, a: hair[0]!, A: hair[1]!, B: hair[2] ?? hair[1]!, s: skin[0]!, S: skin[1]!, t: top[0]!, T: top[1]!, g: bag[0]!, G: bag[1]! };
  const data = new Uint8Array(image.data);
  for (const [frame, patch] of LEAF_SHORT.entries()) {
    if ((frame + 1) * 64 > image.height) break;
    for (const [dy, row] of patch.rows.entries()) {
      const y = frame * 64 + patch.y + dy;
      for (let x = 0; x < row.length; x++) {
        const letter = row[x]!;
        const i = (y * 64 + x) * 4;
        if (letter === " ") continue;
        if (letter === ".") data[i + 3] = 0;
        else {
          const color = colors[letter]!;
          data.set([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff, 255], i);
        }
      }
    }
  }
  return { width: image.width, height: image.height, data };
}

function dressBackHat(raw: RgbaImage, painted: RgbaImage, sheet: LookSheet, look: Look, file?: string): RgbaImage {
  const shape = shapeOf(look, sheet);
  if (raw.width !== 64) return painted;
  const ramps = styleRamps(look, false, true);
  const hairRamp = SWATCHES.hair[look.hair]?.ramp ?? ramps.hair ?? BACK_HAIR;
  const hatKey = LOOK_HATS[look.cap]?.gfx?.replace("OBJ_EVENT_GFX_", "");
  // o chapéu do outro personagem fica nas cores dele quando é o dele mesmo e nenhuma cor foi escolhida
  const ownDonor = hatKey === (sheet === "red_back" ? "GREEN_NORMAL" : "RED_NORMAL");
  const hatRamp = SWATCHES.hat[look.hat]?.ramp ?? (ownDonor ? undefined : ramps.hat);
  const tone = (ramp: readonly number[], value: number) => ramp[value] ?? ramp[ramp.length - 1]!;
  // a faixa vermelha é da Leaf (e do Gentleman); a do Bug Catcher é verde (como no boneco do mapa e de frente) e a do Hiker, do tecido
  const band = hatKey === "BUG_CATCHER" ? [0x398b00, 0x204110] : hatKey === "HIKER" && hatRamp ? [tone(hatRamp, 1), tone(hatRamp, 2)] : undefined;
  // os bonés sem aba branca (o do Camper, o da Picnicker e os da Rocket): a aba branca do boné do Red fica no tom do chapéu
  const visor = hatRamp && PLAIN_VISOR.has(hatKey ?? "") ? new Map([[0xeeeeff, tone(hatRamp, 0)], [0xc5c5de, tone(hatRamp, 1)], [0xb4b4d5, tone(hatRamp, 1)]]) : undefined;
  const banded = (color: number) => (band && color === 0xff735a ? band[0]! : band && color === 0xcd624a ? band[1]! : (visor?.get(color) ?? color));
  if (shape.kind === "own") {
    if (!(band && sheet === "leaf_back") && !(visor && sheet === "red_back")) return painted;
    const data = new Uint8Array(painted.data);
    for (let frame = 0; frame * 64 < raw.height; frame++)
      for (const [key, color] of headOf(raw, sheet, frame)?.trim ?? []) {
        const value = banded(color);
        if (value === color) continue;
        data.set([(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff], ((frame * 64 + Math.floor(key / 64)) * 64 + (key % 64)) * 4);
      }
    return { width: painted.width, height: painted.height, data };
  }
  const other = (who: string) => file?.replace(/(red|leaf)-back\.png$/, who + "-back.png") ?? "assets/battle/firered-leafgreen/trainers/" + who + "-back.png";
  // o formato da cabeça (sem chapéu e com touca) vem sempre do boné do Red, que é redondo; o chapéu da Leaf é um balde
  const domeSource = sheet === "red_back" ? raw : load(other("red"));
  const donor = shape.kind === "donor" ? load(other(sheet === "red_back" ? "leaf" : "red")) : domeSource;
  const donorSheet: LookSheet = shape.kind === "donor" && sheet === "red_back" ? "leaf_back" : "red_back";
  const data = new Uint8Array(painted.data);
  for (let frame = 0; frame * 64 < raw.height; frame++) {
    const own = headOf(raw, sheet, frame);
    if (!own) continue;
    const base = frame * 64;
    const at = (key: number) => ((base + Math.floor(key / 64)) * 64 + (key % 64)) * 4;
    const alpha = (x: number, y: number) => x >= 0 && y >= 0 && x < 64 && y < 64 && data[at(y * 64 + x) + 3]! > 0;
    const put = (key: number, color: number) => data.set([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff, 255], at(key));
    const clear = (key: number) => (data[at(key) + 3] = 0);
    // 1. o chapéu de agora sai e o que ficava embaixo dele vira cabelo: a copa sem a aba, no formato da cabeça
    const old = new Set([...own.crown.keys(), ...own.trim.keys(), ...own.edge]);
    for (const key of old) clear(key);
    const hair = new Set<number>();
    const inside = (key: number, head: Head) => key % 64 >= head.left && key % 64 <= head.right + 1;
    for (const [key, value] of own.crown)
      if (inside(key, own)) {
        // o tom claro do chapéu vira o do meio: o que sobrar embaixo da peça nova é cabelo na sombra
        put(key, tone(hairRamp, own.hole.has(key) ? 1 : Math.max(1, value)));
        hair.add(key);
      }
    for (const key of own.trim.keys())
      if (inside(key, own) && Math.floor(key / 64) <= own.bottom) {
        put(key, tone(hairRamp, 1));
        hair.add(key);
      }
    // 2. a peça nova, no mesmo quadro, pela nuca e pelo alto da cabeça
    const piece = new Set<number>();
    const lined = new Set<number>();
    const parting = new Set<number>();
    const theirs = donor ? headOf(donor, donorSheet, frame) : undefined;
    if (donor && theirs) {
      const dx = own.nape - theirs.nape, dy = own.top - theirs.top;
      const move = (key: number, lift = 0) => {
        const x = (key % 64) + dx, y = Math.floor(key / 64) + dy - lift;
        return x >= 0 && y >= 0 && x < 64 && y < 64 ? y * 64 + x : -1;
      };
      if (shape.kind === "donor") {
        for (const [key, value] of theirs.crown) {
          const target = move(key);
          if (target < 0) continue;
          const i = ((base + Math.floor(key / 64)) * 64 + (key % 64)) * 4;
          // a abertura de trás do boné fica preta, como no boné do próprio Red
          put(target, hatRamp && !theirs.hole.has(key) ? tone(hatRamp, value) : (donor.data[i]! << 16) | (donor.data[i + 1]! << 8) | donor.data[i + 2]!);
          piece.add(target);
          lined.add(target);
        }
        for (const [key, color] of theirs.trim) {
          const target = move(key);
          if (target >= 0 && !piece.has(target)) {
            put(target, banded(color));
            piece.add(target);
            lined.add(target);
          }
        }
        for (const key of theirs.edge) {
          const target = move(key);
          if (target >= 0 && !piece.has(target)) {
            put(target, OUTLINE);
            piece.add(target);
            lined.add(target);
          }
        }
      } else {
        // sem chapéu (cabelo) ou touca: a copa do boné do Red sem a aba; o Sailor e o Chef sobem a copa
        const stretch = shape.kind === "dome" ? shape.stretch : 0;
        const ramp = shape.kind === "dome" ? (hatRamp ?? hairRamp) : hairRamp;
        const middle = theirs.top + 3;
        const area = new Set<number>();
        for (const key of theirs.crown.keys()) {
          if (!inside(key, theirs)) continue;
          const y = Math.floor(key / 64);
          const targets = y < middle ? [move(key, stretch)] : y === middle ? [...Array(stretch + 1).keys()].map((k) => move(key, k)) : [move(key)];
          for (const target of targets) if (target >= 0) area.add(target);
        }
        // sem chapéu, o cabelo não passa da frente do rosto (a frente do boné era a viseira): no máximo 1 pixel além da
        // bochecha e, nas 2 linhas de baixo (a franja), até ela
        if (shape.kind === "bare") {
          const anchor = faceAnchor(raw, sheet, frame, own);
          const skinRows = lookMask(sheet)?.rows ?? [];
          if (anchor) {
            // a pele das 6 primeiras linhas do rosto, sem a mão levantada do arremesso (mais à direita)
            const face: number[] = [];
            for (let y = anchor.y; y <= anchor.y + 5; y++) for (let x = anchor.x; x <= Math.min(63, own.right + 8); x++) if (skinRows[base + y]?.[x] === "s") face.push(x);
            const faceRight = Math.max(...face);
            const crownBottom = Math.max(...[...area].map((key) => Math.floor(key / 64)));
            const beyond = (key: number) => key % 64 > faceRight + (Math.floor(key / 64) >= crownBottom - 1 ? 0 : 1);
            for (const key of [...area]) if (beyond(key)) area.delete(key);
            for (const key of [...hair])
              if (beyond(key) && Math.floor(key / 64) <= own.bottom) {
                clear(key);
                hair.delete(key);
              }
          }
        }
        const areaRows = () => [...area].map((key) => Math.floor(key / 64));
        const [areaTop, areaBottom] = [Math.min(...areaRows()), Math.max(...areaRows())];
        // a aba enrolada do chapéu do Sailor (as 3 linhas de baixo) e a copa fofa do gorro do Chef saem 1 pixel para
        // cada lado
        const widen = (from: number, to: number) => {
          for (let y = from; y <= to; y++) {
            const row = [...area].filter((key) => Math.floor(key / 64) === y).map((key) => key % 64);
            if (!row.length) continue;
            for (const x of [Math.min(...row) - 1, Math.max(...row) + 1]) if (x >= 0 && x < 64) area.add(y * 64 + x);
          }
        };
        // a última linha inteira da copa (a de baixo dela é só a beira, por cima do cabelo)
        const widths = new Map<number, number>();
        for (const key of area) widths.set(Math.floor(key / 64), (widths.get(Math.floor(key / 64)) ?? 0) + 1);
        const widest = Math.max(...widths.values());
        const full = Math.max(...[...widths].filter(([, count]) => count >= widest * 0.8).map(([y]) => y));
        const peaked = PEAKED.has(hatKey ?? "");
        const rim = shape.kind === "dome" && (hatKey === "SAILOR" || hatKey === "CHEF" || peaked) ? full - 2 : 99;
        if (rim < 99 && hatKey === "SAILOR") widen(rim, full);
        if (rim < 99 && hatKey === "CHEF") {
          // a faixa do gorro fica mais estreita que a copa: o cabelo aparece dos lados
          for (let y = rim; y <= areaBottom; y++) {
            const row = [...area].filter((key) => Math.floor(key / 64) === y).map((key) => key % 64);
            if (row.length > 4) for (const x of [Math.min(...row), Math.max(...row)]) area.delete(y * 64 + x);
          }
          widen(areaTop + 1, rim - 2);
        }
        if (rim < 99 && peaked) {
          // a copa do quepe: chata em cima (as 2 primeiras linhas vão quase até a largura de baixo) e 1 pixel mais larga
          // dos lados que a faixa
          const rowOf = (y: number) => [...area].filter((key) => Math.floor(key / 64) === y).map((key) => key % 64);
          const wide = rowOf(areaTop + 3);
          if (wide.length) {
            for (const key of [...area]) if (Math.floor(key / 64) === areaTop) area.delete(key);
            for (const [y, inset] of [[areaTop + 1, 2], [areaTop + 2, 1]] as const)
              for (let x = Math.min(...wide) + inset; x <= Math.max(...wide) - inset; x++) area.add(y * 64 + x);
          }
          widen(areaTop + 2, rim - 1);
        }
        // sombreado liso, como o cabelo do Poké Dude de costas: uma faixa clara seguindo o alto da cabeça e o resto num tom
        // só (sem as costuras e a abertura do boné); o cabelo continua no da nuca, e a touca escurece embaixo e atrás
        const columnTop = new Map<number, number>(), columnBottom = new Map<number, number>();
        for (const key of area) {
          const x = key % 64, y = Math.floor(key / 64);
          columnTop.set(x, Math.min(columnTop.get(x) ?? 99, y));
          columnBottom.set(x, Math.max(columnBottom.get(x) ?? -1, y));
        }
        const xs = [...columnTop.keys()];
        const first = Math.min(...xs), last = Math.max(...xs);
        for (const key of area) {
          const x = key % 64, y = Math.floor(key / 64);
          const depth = y - columnTop.get(x)!;
          // a faixa clara é mais larga no meio da cabeça e afina para a nuca e para a testa
          const band = x - first < 3 || last - x < 2 ? 2 : 3;
          let value: number;
          if (shape.kind === "bare") value = depth < band ? 0 : 1;
          else if (y >= rim) value = hatKey === "CHEF" ? (y - rim < 2 ? 1 : 2) : peaked ? 2 : y - rim;
          else if (y === rim - 1) value = peaked ? 1 : 2;
          // as pregas do gorro do Chef
          else if (hatKey === "CHEF") value = depth >= band && y < rim - 1 && (x - first) % 4 === 2 ? 1 : 0;
          else value = depth < band ? 0 : y >= columnBottom.get(x)! ? 2 : x - first < (last - first) / 3 ? 1 : 0;
          // embaixo da aba do Sailor e da faixa do Chef, a beira da copa vira o contorno (uma linha só: abaixo dela, cabelo)
          if (rim < 99 && y > full + 1 && area.has(key - 64)) {
            put(key, tone(hairRamp, 2));
            hair.add(key);
            continue;
          }
          put(key, rim < 99 && y > full ? OUTLINE : tone(ramp, value));
          piece.add(key);
          if (shape.kind === "bare") hair.add(key);
        }
      }
      // o cabelo que passaria por cima ou para fora da peça nova sai
      const columns = new Map<number, number>();
      for (const key of piece) columns.set(key % 64, Math.min(columns.get(key % 64) ?? 99, Math.floor(key / 64)));
      const lowest = Math.max(...[...piece].map((key) => Math.floor(key / 64)));
      for (const key of [...hair]) {
        if (piece.has(key)) continue;
        const x = key % 64, y = Math.floor(key / 64);
        const columnTop = columns.get(x);
        if ((columnTop !== undefined && y < columnTop) || (columnTop === undefined && y < lowest - 3)) {
          clear(key);
          hair.delete(key);
        }
      }
      // a touca separada do cabelo por uma linha escura
      if (shape.kind === "dome")
        for (const key of hair)
          if (!piece.has(key) && piece.has(key - 64) && !piece.has(key + 64)) {
            put(key, OUTLINE);
            parting.add(key);
          }
    }
    // 3. contorno onde o desenho novo encosta no fundo (o chapéu do outro já vem contornado)
    const drawn = new Set([...hair, ...piece]);
    const rim = new Set<number>();
    for (const key of drawn) {
      if (!data[at(key) + 3] || lined.has(key)) continue;
      const x = key % 64, y = Math.floor(key / 64);
      for (const [ox, oy] of SIDES) {
        const nx = x + ox, ny = y + oy;
        if (nx >= 0 && ny >= 0 && nx < 64 && ny < 64 && !alpha(nx, ny) && (ny <= own.bottom + 1 || piece.has(key))) rim.add(ny * 64 + nx);
      }
    }
    // o que o chapéu de antes cobria e agora encosta no fundo (o braço e o rosto embaixo da aba) ganha contorno onde a aba estava
    const lit = (x: number, y: number) => {
      const i = at(y * 64 + x);
      return data[i + 3]! > 0 && data[i]! + data[i + 1]! + data[i + 2]! > 60;
    };
    for (const key of old) {
      if (alpha(key % 64, Math.floor(key / 64))) continue;
      const x = key % 64, y = Math.floor(key / 64);
      if (SIDES.some(([ox, oy]) => x + ox >= 0 && y + oy >= 0 && x + ox < 64 && y + oy < 64 && !drawn.has((y + oy) * 64 + x + ox) && !lined.has((y + oy) * 64 + x + ox) && lit(x + ox, y + oy))) rim.add(key);
    }
    for (const key of rim) put(key, OUTLINE);
    // os buracos que o chapéu de antes deixou embaixo da aba
    const rows = lookMask(sheet)?.rows ?? [];
    for (let pass = 0; pass < 2; pass++)
      for (const key of old) {
        if (data[at(key) + 3]) continue;
        const x = key % 64, y = Math.floor(key / 64);
        if (SIDES.filter(([ox, oy]) => alpha(x + ox, y + oy)).length < 3) continue;
        const nearHair = SIDES.some(([ox, oy]) => hair.has((y + oy) * 64 + x + ox) || (rows[base + y + oy]?.[x + ox] === "a" && alpha(x + ox, y + oy)));
        put(key, nearHair ? tone(hairRamp, 2) : OUTLINE);
        if (nearHair) hair.add(key);
      }
    // a linha entre o chapéu de antes e o cabelo de baixo, agora entre cabelo e cabelo, vira cabelo escuro (sem chapéu, o
    // cabelo de cima continua no da nuca, no tom do meio)
    const isHair = (x: number, y: number) => rows[base + y]?.[x] === "a" && !drawn.has(y * 64 + x) && alpha(x, y);
    for (const key of new Set([...rim, ...own.edge])) {
      if (!data[at(key) + 3] || piece.has(key) && !hair.has(key)) continue;
      const x = key % 64, y = Math.floor(key / 64);
      if (SIDES.every(([ox, oy]) => alpha(x + ox, y + oy)) && SIDES.some(([ox, oy]) => hair.has((y + oy) * 64 + x + ox)) && SIDES.some(([ox, oy]) => isHair(x + ox, y + oy)))
        put(key, tone(hairRamp, shape.kind === "bare" ? 1 : 2));
    }
    // embaixo da linha que separa a touca do cabelo (ou da beira da copa), o contorno do chapéu de antes vira cabelo escuro:
    // sem linha preta dupla
    if (shape.kind === "dome") {
      const black = (key: number) => data[at(key) + 3]! > 0 && data[at(key)]! + data[at(key) + 1]! + data[at(key) + 2]! === 0;
      const lowest = new Map<number, number>();
      for (const key of piece) lowest.set(key % 64, Math.max(lowest.get(key % 64) ?? -1, Math.floor(key / 64)));
      for (const [x, bottom] of lowest) {
        const line = black(bottom * 64 + x) ? bottom : parting.has((bottom + 1) * 64 + x) ? bottom + 1 : -1;
        const y = line + 1;
        if (line < 0 || y >= 63 || !black(y * 64 + x)) continue;
        const next = (y + 1) * 64 + x;
        if (!data[at(next) + 3] || black(next) || (rows[base + y + 1]?.[x] === "s" && !hair.has(next))) continue;
        put(y * 64 + x, tone(hairRamp, 2));
        hair.add(y * 64 + x);
      }
    }
    // sem chapéu, a sombra da aba da Leaf no cabelo (as linhas escuras logo abaixo dela) some, e a ponta do cabelo que
    // ficava embaixo da aba, para fora da cabeça, sai
    if (shape.kind === "bare" && sheet === "leaf_back" && piece.size) {
      const shadow = brimShadow(raw, sheet, frame, old);
      for (const key of shadow) if (!drawn.has(key) && alpha(key % 64, Math.floor(key / 64))) put(key, tone(hairRamp, 1));
      softenShadowLines(data, frame, shadow, (x, y) => rows[base + y]?.[x] === "a" || hair.has(y * 64 + x), tone(hairRamp, 2));
      const pieceBottom = Math.max(...[...piece].map((key) => Math.floor(key / 64)));
      const side = Math.min(...[...piece].filter((key) => Math.floor(key / 64) >= pieceBottom - 1).map((key) => key % 64)) - 1;
      cutStep(data, frame, pieceBottom, side, (x, y) => rows[base + y]?.[x] === "a");
    }
    // os pixels soltos (presos por um lado só) saem
    // (o contorno que fecha a ponta de uma linha da peça nova, como a aba do Sailor, fica)
    const closing = (key: number) => rim.has(key) && SIDES.some(([ox, oy]) => piece.has(key + oy * 64 + ox) && !lined.has(key + oy * 64 + ox));
    const touched = new Set([...old, ...rim, ...drawn].filter((key) => !lined.has(key)));
    for (let pass = 0; pass < 2; pass++)
      for (let y = 0; y <= own.bottom + 2; y++)
        for (let x = 0; x < 64; x++)
          if (alpha(x, y) && touched.has(y * 64 + x) && SIDES.filter(([ox, oy]) => alpha(x + ox, y + oy)).length <= (pass || closing(y * 64 + x) ? 0 : 1)) clear(y * 64 + x);
  }
  return { width: painted.width, height: painted.height, data };
}
