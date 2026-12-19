import { dressedRed } from "./red.js";
import { RED_CODE } from "./catalog.js";
import { readFileSync } from "node:fs";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { colorOf, decodeLook, DEFAULT_LOOK, encodeLook, PIECES, type ColorPart, type LeafLook, type PiecePart } from "./catalog.js";
import { darkTone, lightness, relate } from "./color.js";

/**
 * A foto de frente da Leaf montada a partir da folha do dono (data/look/leaf-folha.png), recortada pixel por pixel.
 *
 * A folha tem 4 linhas (roupas, cabelos, chapéus, sapatos). Em cada linha, a coluna 0 ("og") é a Leaf do jogo e as
 * outras são a mesma Leaf careca, de roupa de baixo e descalça (a "base", igual em todas as linhas) com uma peça só.
 * Cada peça é o que muda da base para ela: os pixels que a peça pinta (ou apaga) e, para cada um, a parte de cor
 * dele: pele (a sombra que o cabelo deixa no rosto, a pele que a roupa sombreia), cabelo, camisa, calça, sapato ou
 * nenhuma (o chapéu, o contorno preto). Ao montar, a pele de todas as peças vai por baixo, depois o cabelo, o sapato,
 * a roupa (o cabelo comprido fica atrás da roupa) e o chapéu (acima do cabelo). Os poucos pixels em que a Leaf do jogo
 * não é só a soma das peças dela (o cabelo dentro do chapéu, a sombra da aba no rosto, o cabelo atrás da saia) ficam
 * como ajuste do par de peças (cabelo + chapéu da Leaf, roupa + cabelo da Leaf).
 *
 * Cada cor de uma peça muda junto com a cor escolhida para a parte dela, mantendo a relação com a cor principal da
 * peça (color.ts): com a cor principal da peça, a peça sai idêntica à folha.
 *
 * Por cima da folha entram os ajustes pedidos depois (ADJUSTS, SHOES_OVER, SHOES e a linha do cabelo claro): cada um
 * declarado aqui e conferido no teste a partir do recorte da folha.
 */
export const SHEET = {
  file: "data/look/leaf-folha.png",
  /** A foto do jogo: 64×64. */
  size: 64,
  /** O fundo da folha (transparente). */
  background: 0xe7ffdf,
  /** Onde começa o quadro de 64×64 de cada linha (roupas, cabelos, chapéus, sapatos). */
  rows: [4, 80, 155, 230],
  /** O "og" fica em x 0; depois da linha separadora (x 63), a opção n (1, 2…) fica em x 62 + 45·(n − 1). */
  first: 62,
  step: 45,
  /** O desenho ocupa as colunas 12 a 51 do quadro (as peças ficam a 45 px uma da outra, com 5 px de folga). */
  left: 12,
  width: 40,
  /** No quadro "og", as 8 linhas de cima têm o rótulo "OG" da folha (o desenho começa na linha 8). */
  label: 8,
} as const;

const ROW: Record<PiecePart, number> = { roupa: 0, cabelo: 1, chapeu: 2, sapato: 3 };
const PIXELS = SHEET.size * SHEET.size;

/** Um quadro de 64×64: a cor RGB de cada pixel ou -1 (transparente). */
export type Cell = Int32Array;

let decoded: { width: number; data: Uint8Array } | undefined;
function sheet() {
  if (!decoded) {
    const buffer = readFileSync(paths.resolve(SHEET.file));
    const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
    decoded = { width: png.width, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
  }
  return decoded;
}

/** O quadro da folha: linha 0 a 3, coluna 0 ("og") ou 1 em diante (as peças, na ordem de PIECES). */
export function sheetCell(row: number, column: number): Cell {
  const { width, data } = sheet();
  const x0 = column === 0 ? 0 : SHEET.first + SHEET.step * (column - 1);
  const y0 = SHEET.rows[row]!;
  const cell = new Int32Array(PIXELS).fill(-1);
  for (let y = column === 0 ? SHEET.label : 0; y < SHEET.size; y++)
    for (let x = SHEET.left; x < SHEET.left + SHEET.width && x0 + x < width; x++) {
      const i = ((y0 + y) * width + x0 + x) * 4;
      const color = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
      if (data[i + 3] && color !== SHEET.background) cell[y * SHEET.size + x] = color;
    }
  return cell;
}

export const pieceCell = (part: PiecePart, id: string) => sheetCell(ROW[part], PIECES[part].findIndex((piece) => piece.id === id) + 1);

/** As cores de pele da folha (as da base e as de pele que vieram junto de alguma peça). */
const SKIN = new Set([0xffe6b4, 0xe6bd9c, 0xcd9473, 0x7b5a52, 0xe8b090, 0xc08868, 0xc09078, 0xc88870]);
/** As íris (um pixel em cada olho). */
const EYES = { colors: new Set([0x528bb4, 0x316a8b]), box: { x: [25, 36], y: [17, 20] } } as const;
/** Onde ficam as pernas: abaixo da cintura, a roupa entre essas colunas é a parte de baixo. */
const LEGS = [23, 40] as const;

/**
 * A parte de baixo (calça) de cada roupa: as cores que são só dela (baixo), as que são só da de cima (cima) e, para as
 * cores que aparecem nas duas, a linha da cintura. Vestidos e roupas inteiriças ficam todas na camisa.
 */
const CLOTHES: Record<string, { cima?: number[]; baixo?: number[]; cintura?: number; principal?: number }> = {
  leaf: { cima: [0xffc55a, 0x182952, 0x7b5a52, 0xcd9473], baixo: [0xff625a, 0xc54141] },
  moca: { baixo: [0x40a8d0, 0x4068a0], cintura: 35 },
  aventureiro: { baixo: [0x707090, 0xf8f8f8, 0xc8c8d0] },
  casual: { cintura: 37 },
  elegante: { cima: [0xf8f8f8, 0xd0d8f0], baixo: [0x9898d8, 0x887838, 0xc0b060, 0xe0d890], cintura: 37 },
  esportivo: { cintura: 36, principal: 0xe06800 },
  banho: { cintura: 34 },
  empregada: { baixo: [0xb89038, 0xe8a850, 0xb89068] },
  artista: { cintura: 36 },
  descolado: { cima: [0xc83850, 0xe88060, 0xa82038, 0xd8d8e0, 0xf8f8f8, 0x785850], baixo: [0x486078], cintura: 38 },
  misty: { cintura: 35 },
  erika: { cintura: 33, cima: [0xd8d870, 0x989830, 0xf8f8c0, 0x505050, 0x708098, 0xb8c0c8] },
  sabrina: { baixo: [0x506088, 0x7888b0, 0x98b0c8, 0x101010] },
  lorelei: { baixo: [0x9870c8, 0xc8a0f8, 0xffffff] },
};

/**
 * Os sapatos: as cores do sapato em si (a meia fica como está) e a cor principal. O "Sapato" é todo preto no desenho:
 * por dentro do contorno ele pinta com a cor escolhida (no preto da lista, o desenho), e o contorno fica preto.
 */
const SHOES: Record<string, { cores: number[]; principal: number; preto?: boolean }> = {
  leaf: { cores: [0xc54141, 0xd5d5de, 0xffffff], principal: 0xc54141 },
  tenis: { cores: [0xc54141, 0xd5d5de, 0xffffff], principal: 0xc54141 },
  sapato: { cores: [], principal: 0x383840, preto: true },
};

export interface Adjust {
  dx?: number;
  dy?: number;
  stretch?: { x: number; by: number };
}

/**
 * Ajustes de posição das peças em relação à folha: o chapéu Aventureiro 1 px mais alto, o Maníaco 1 px para a
 * direita e o Jovem 2 px mais comprido para a direita (as colunas depois de x andam 2 px e a coluna x se repete).
 */
export const ADJUSTS: Partial<Record<PiecePart, Record<string, Adjust>>> = {
  chapeu: { aventureiro: { dy: -1 }, maniaco: { dx: 1 }, jovem: { stretch: { x: 33, by: 2 } } },
};

/** Roupas em que o sapato fica por cima da roupa (a saia da Sabrina desce até o pé). */
export const SHOES_OVER = new Set(["sabrina"]);

/** Cabelos com cor de pele (o da Leaf é marrom como o contorno da pele): essas cores são cabelo, menos nas sombras. */
const HAIRS: Record<string, { cores: number[]; sombra: [number, number][] }> = {
  leaf: { cores: [0x7b5a52, 0xcd9473], sombra: [[30, 18]] },
};

export interface Dot {
  at: number;
  /** -1: apaga o pixel. */
  color: number;
  /** A parte de cor do pixel (null: fica como está). */
  group: ColorPart | null;
  /** A cor principal da parte nesta peça (a cor do pixel acompanha a escolhida a partir dela). */
  anchor: number;
  /** Pinta com a cor escolhida em si (o miolo do sapato preto), menos com a cor da própria peça. */
  flat?: boolean;
  /** O preto do cabelo: com uma cor clara de cabelo (que não é a da peça), vira um tom escuro dela. */
  line?: boolean;
}

interface Layer {
  /** A pele e o que a peça apaga: vai por baixo de tudo. */
  under: Dot[];
  over: Dot[];
  /** A cor principal de cada parte na peça. */
  anchors: Partial<Record<ColorPart, number>>;
}

const skinAnchor = () => colorOf("pele", DEFAULT_LOOK.cores.pele)!.cor;
const eyeAnchor = () => colorOf("olhos", DEFAULT_LOOK.cores.olhos)!.cor;
const xy = (at: number) => [at % SHEET.size, Math.floor(at / SHEET.size)] as const;

let baseCell: Cell | undefined;
const base = () => (baseCell ??= pieceCell("roupa", "nada"));

/** A cor mais usada (fora as de pele, quase preto e quase branco, que não dizem a cor da peça; `own`: as de pele que são da peça). */
function mainColor(colors: number[], own: readonly number[] = []): number | undefined {
  const count = new Map<number, number>();
  for (const color of colors) count.set(color, (count.get(color) ?? 0) + 1);
  const ranked = [...count].sort((a, b) => b[1] - a[1]);
  return (ranked.find(([color]) => (!SKIN.has(color) || own.includes(color)) && lightness(color) > 0.12 && lightness(color) < 0.92) ?? ranked[0])?.[0];
}

function groupOf(part: PiecePart, id: string, at: number, color: number): ColorPart | null {
  const [x, y] = xy(at);
  const under = base()[at]!;
  const hair = part === "cabelo" ? HAIRS[id] : undefined;
  if (hair?.sombra.some(([sx, sy]) => sx === x && sy === y)) return "pele";
  if (color === 0x000000) return null;
  if (SKIN.has(color) && SKIN.has(under) && !hair?.cores.includes(color)) return "pele";
  if (part === "cabelo") return "cabelo";
  if (part === "sapato") return SHOES[id]?.cores.includes(color) ? "sapato" : null;
  if (part === "chapeu") return null;
  const spec = CLOTHES[id] ?? {};
  if (spec.baixo?.includes(color)) return "calca";
  if (spec.cima?.includes(color)) return "camisa";
  return spec.cintura !== undefined && y >= spec.cintura && x >= LEGS[0] && x <= LEGS[1] ? "calca" : "camisa";
}

function withAnchors(dots: Omit<Dot, "anchor">[], principal: Partial<Record<ColorPart, number | undefined>> = {}, own?: readonly number[]): { dots: Dot[]; anchors: Partial<Record<ColorPart, number>> } {
  const anchors: Partial<Record<ColorPart, number>> = { pele: skinAnchor() };
  for (const group of new Set(dots.map((dot) => dot.group))) {
    if (!group || group === "pele") continue;
    const main = principal[group] ?? mainColor(dots.filter((dot) => dot.group === group && dot.color >= 0).map((dot) => dot.color), own);
    if (main !== undefined) anchors[group] = main;
  }
  return { dots: dots.map((dot) => ({ ...dot, anchor: (dot.group && anchors[dot.group]) ?? dot.color })), anchors };
}

/**
 * Os pixels da peça que ficaram com a mesma cor da base (o contorno do alto da cabeça debaixo do cabelo da Leaf, o
 * azul da roupa de baixo debaixo da blusa dela): um pixel cercado pela peça (3 dos 4 vizinhos) é da peça também, para
 * mudar de cor junto com ela.
 */
function adoptCovered(raw: Omit<Dot, "anchor">[], cell: Cell): void {
  const groups = new Map<number, ColorPart | null>(raw.map((dot) => [dot.at, dot.group]));
  for (let changed = true; changed; ) {
    changed = false;
    for (let at = 0; at < PIXELS; at++) {
      const color = cell[at]!;
      if (groups.has(at) || color <= 0) continue;
      const [x, y] = xy(at);
      const around = [x > 0 ? at - 1 : -1, x < SHEET.size - 1 ? at + 1 : -1, y > 0 ? at - SHEET.size : -1, y < SHEET.size - 1 ? at + SHEET.size : -1].map((next) => (next >= 0 ? groups.get(next) : undefined));
      const piece = around.filter((group): group is ColorPart => !!group && group !== "pele");
      const group = piece.find((entry) => piece.filter((other) => other === entry).length >= 3);
      if (!group) continue;
      groups.set(at, group);
      raw.push({ at, color, group });
      changed = true;
    }
  }
}

const layers = new Map<string, Layer>();

const near = (at: number) => {
  const [x, y] = xy(at);
  return [x > 0 ? at - 1 : -1, x < SHEET.size - 1 ? at + 1 : -1, y > 0 ? at - SHEET.size : -1, y < SHEET.size - 1 ? at + SHEET.size : -1].filter((next) => next >= 0);
};

/** O miolo do sapato todo preto: o preto que não encosta no fundo (o contorno de fora fica preto). */
function shoeInside(raw: Omit<Dot, "anchor">[], cell: Cell): void {
  for (const dot of raw) if (dot.color === 0 && near(dot.at).length === 4 && near(dot.at).every((next) => cell[next]! >= 0)) Object.assign(dot, { group: "sapato", flat: true });
}

/** Os ajustes de posição (ADJUSTS) aplicados aos pixels de uma peça num quadro de width × height. */
export function adjustDots<T extends { at: number }>(dots: T[], adjust: Adjust | undefined, width: number, height = width): T[] {
  if (!adjust) return dots;
  const out: T[] = [];
  for (const dot of dots) {
    const x = dot.at % width;
    const y = Math.floor(dot.at / width);
    const ty = y + (adjust.dy ?? 0);
    const stretch = adjust.stretch;
    const xs = stretch ? (x > stretch.x ? [x + stretch.by] : x === stretch.x ? Array.from({ length: stretch.by + 1 }, (_, n) => x + n) : [x]) : [x + (adjust.dx ?? 0)];
    for (const tx of xs) if (tx >= 0 && tx < width && ty >= 0 && ty < height) out.push({ ...dot, at: ty * width + tx });
  }
  return out;
}

/** A peça (o que ela muda na base), ou undefined na primeira opção de cada linha (nenhuma roupa, careca…). */
export function pieceLayer(part: PiecePart, id: string): Layer | undefined {
  if (PIECES[part][0]!.id === id || !PIECES[part].some((piece) => piece.id === id)) return undefined;
  const key = part + "/" + id;
  let layer = layers.get(key);
  if (!layer) {
    const cell = pieceCell(part, id);
    const plain = base();
    const raw: Omit<Dot, "anchor">[] = [];
    for (let at = 0; at < PIXELS; at++) {
      if (cell[at] === plain[at]) continue;
      const color = cell[at]!;
      raw.push({ at, color, group: color < 0 ? null : groupOf(part, id, at, color) });
    }
    adoptCovered(raw, cell);
    if (part === "sapato" && SHOES[id]?.preto) shoeInside(raw, cell);
    const principal = part === "roupa" ? { camisa: CLOTHES[id]?.principal } : part === "sapato" ? { sapato: SHOES[id]?.principal } : {};
    const { dots: plainDots, anchors } = withAnchors(raw, principal, part === "cabelo" ? HAIRS[id]?.cores : undefined);
    if (part === "cabelo") hairLines(plainDots, anchors, SHEET.size);
    const dots = adjustDots(plainDots, ADJUSTS[part]?.[id], SHEET.size);
    layer = { under: dots.filter((dot) => dot.color < 0 || dot.group === "pele"), over: dots.filter((dot) => dot.color >= 0 && dot.group !== "pele"), anchors };
    layers.set(key, layer);
  }
  return layer;
}

/** O preto do cabelo que encosta no cabelo (o contorno e os fios): com cabelo claro ele vira um tom escuro da cor. */
export function hairLines(dots: Dot[], anchors: Partial<Record<ColorPart, number>>, width: number): void {
  const groups = new Map(dots.map((dot) => [dot.at, dot.group]));
  const anchor = anchors.cabelo;
  if (anchor === undefined) return;
  for (const dot of dots) {
    if (dot.color !== 0) continue;
    const x = dot.at % width;
    const around = [x > 0 ? dot.at - 1 : -1, x < width - 1 ? dot.at + 1 : -1, dot.at - width, dot.at + width];
    if (around.some((next) => groups.get(next) === "cabelo")) Object.assign(dot, { line: true, anchor });
  }
}

/** A cor principal de cada parte da peça na folha. */
export const pieceAnchors = (part: PiecePart, id: string) => pieceLayer(part, id)?.anchors ?? {};

let baseDots: Dot[] | undefined;
function baseLayer(): Dot[] {
  if (!baseDots) {
    const plain = base();
    baseDots = [];
    for (let at = 0; at < PIXELS; at++) {
      const color = plain[at]!;
      if (color < 0) continue;
      const [x, y] = xy(at);
      const eye = EYES.colors.has(color) && x >= EYES.box.x[0] && x <= EYES.box.x[1] && y >= EYES.box.y[0] && y <= EYES.box.y[1];
      baseDots.push({ at, color, group: eye ? "olhos" : SKIN.has(color) ? "pele" : null, anchor: eye ? eyeAnchor() : skinAnchor() });
    }
  }
  return baseDots;
}

const UNDER_ORDER: PiecePart[] = ["roupa", "chapeu", "sapato", "cabelo"];
/** O cabelo atrás da roupa, o chapéu por cima do cabelo (e, nas roupas de SHOES_OVER, o sapato por cima da roupa). */
const OVER_ORDER: PiecePart[] = ["cabelo", "sapato", "roupa", "chapeu"];
const SHOES_OVER_ORDER: PiecePart[] = ["cabelo", "roupa", "sapato", "chapeu"];

/** Os ajustes de um par de peças: onde a Leaf do jogo não é só a soma da roupa, do cabelo e do chapéu dela. */
interface Fit {
  pair: [PiecePart, PiecePart];
  dots: Dot[];
}
let fits: Fit[] | undefined;

type Paint = (dot: Dot) => number;
const asDrawn: Paint = (dot) => dot.color;

function compose(look: LeafLook, paint: Paint, withFits: boolean): Cell {
  const canvas = new Int32Array(PIXELS).fill(-1);
  for (const dot of baseLayer()) canvas[dot.at] = paint(dot);
  const pieces = new Map(UNDER_ORDER.map((part) => [part, pieceLayer(part, look[part])]));
  for (const part of UNDER_ORDER) for (const dot of pieces.get(part)?.under ?? []) canvas[dot.at] = paint(dot);
  for (const part of SHOES_OVER.has(look.roupa) ? SHOES_OVER_ORDER : OVER_ORDER) for (const dot of pieces.get(part)?.over ?? []) canvas[dot.at] = paint(dot);
  if (withFits) for (const fit of leafFits()) if (fit.pair.every((part) => look[part] === "leaf")) for (const dot of fit.dots) canvas[dot.at] = paint(dot);
  return canvas;
}

function leafFits(): Fit[] {
  if (!fits) {
    const og = sheetCell(0, 0);
    const summed = compose(DEFAULT_LOOK, asDrawn, false);
    const hair = pieceLayer("cabelo", "leaf")!;
    const hairColors = HAIRS.leaf!.cores;
    const head: Dot[] = [];
    const body: Dot[] = [];
    for (let at = 0; at < PIXELS; at++) {
      if (og[at] === summed[at]) continue;
      const color = og[at]!;
      const group: ColorPart | null = color < 0 ? null : hairColors.includes(color) ? "cabelo" : SKIN.has(color) && SKIN.has(base()[at]!) ? "pele" : null;
      const dot = { at, color, group, anchor: group === "cabelo" ? hair.anchors.cabelo! : group === "pele" ? skinAnchor() : color };
      (xy(at)[1] < 25 ? head : body).push(dot);
    }
    fits = [
      { pair: ["cabelo", "chapeu"], dots: head },
      { pair: ["roupa", "cabelo"], dots: body },
    ];
  }
  return fits;
}

/** A partir de que luz (HSL) o cabelo conta como claro, para o preto dele virar um tom escuro da cor. */
export const LIGHT_HAIR = 0.5;

/**
 * A cor de cada pixel com as cores escolhidas: acompanha a principal da peça (relate), o miolo do sapato preto pinta
 * com a cor em si e o preto do cabelo vira um tom escuro da cor quando o cabelo é claro (e não é o da peça).
 */
export function painter(look: LeafLook): (dot: Dot) => number {
  const chosen = Object.fromEntries(Object.entries(look.cores).map(([part, id]) => [part, colorOf(part as ColorPart, id)?.cor])) as Record<ColorPart, number | undefined>;
  return (dot) => {
    if (dot.line) {
      const hair = chosen.cabelo;
      return hair !== undefined && hair !== dot.anchor && lightness(hair) >= LIGHT_HAIR ? darkTone(hair) : dot.color;
    }
    const to = dot.group ? chosen[dot.group] : undefined;
    if (dot.color < 0 || to === undefined || to === dot.anchor) return dot.color;
    return dot.flat ? to : relate(dot.color, dot.anchor, to);
  };
}

/** A foto montada, como quadro de cores (para os testes compararem com a folha). */
export function composeLook(look: LeafLook): Cell {
  return compose(look, painter(look), true);
}

export function cellImage(cell: Cell): RgbaImage {
  const data = new Uint8Array(PIXELS * 4);
  cell.forEach((color, at) => {
    if (color < 0) return;
    data.set([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff, 255], at * 4);
  });
  return { width: SHEET.size, height: SHEET.size, data };
}

const photos = new Map<string, RgbaImage>();

/** A foto de frente (64×64) com o visual. */
export function leafPhoto(look: LeafLook): RgbaImage {
  const code = encodeLook(look);
  let photo = photos.get(code);
  if (!photo) {
    photo = cellImage(composeLook(look));
    photos.set(code, photo);
    if (photos.size > 500) photos.delete(photos.keys().next().value!);
  }
  return photo;
}

/** A foto de frente da Leaf no jogo (a da batalha e a do cartão de treinador são a mesma, pixel por pixel). */
const LEAF_FRONT = /(trainers\/front\/leaf|trainer-card\/firered-leafgreen\/trainer-female)\.png$/;

export const isLeafFront = (file: string) => LEAF_FRONT.test(file.replace(/\\/g, "/"));

/**
 * "foto.png@código": a foto de frente da Leaf com o visual (o que os renderizadores do bot pedem). Undefined se o
 * arquivo não é a foto de frente da Leaf ou o código não vale (aí vale a foto do jogo).
 */
export function dressedPhoto(file: string): RgbaImage | undefined {
  const [base, code] = file.split("@") as [string, string | undefined];
  if (RED_CODE.test(code ?? "")) return dressedRed(file);
  const look = code !== undefined && isLeafFront(base) ? decodeLook(code) : undefined;
  return look ? leafPhoto(look) : undefined;
}
