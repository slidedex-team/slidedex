import { readFileSync } from "node:fs";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { COLORS, decodeLook, DEFAULT_LOOK, encodeLook, PIECES, RED_CODE, type ColorPart, type DressLook, type LeafLook, type LookColor, type LookPiece, type PiecePart } from "./catalog.js";
import { darkTone, deepTone, lightness, relate, strandTone } from "./color.js";
import { dressedRed } from "./red.js";

/**
 * A foto de frente (64×64) montada a partir de uma folha de peças, recortada pixel por pixel. O motor é o mesmo para
 * a Leaf (a folha do dono, data/look/leaf-folha.png) e para o Red (red.ts): cada modelo diz onde ficam os quadros e as
 * regras de cor das peças dele (PhotoSpec).
 *
 * Cada linha da folha é uma parte (roupas, cabelos, chapéus, sapatos). Em cada linha, a coluna 0 ("og") é o desenho
 * do jogo e as outras são o mesmo personagem careca, de roupa de baixo e descalço (a "base", igual em todas as linhas)
 * com uma peça só. Cada peça é o que muda da base para ela: os pixels que a peça pinta (ou apaga) e, para cada um, a
 * parte de cor dele: pele (a sombra que o cabelo deixa no rosto, a pele que a roupa sombreia), cabelo, camisa, calça,
 * sapato ou nenhuma (o chapéu, o contorno preto). Ao montar, a pele de todas as peças vai por baixo, depois o cabelo,
 * o sapato, a roupa (o cabelo comprido fica atrás da roupa) e o chapéu (acima do cabelo). Os poucos pixels em que o
 * desenho do jogo não é só a soma das peças do padrão (o cabelo dentro do chapéu, a sombra da aba no rosto, o cabelo
 * atrás da saia) ficam como ajuste do par de peças.
 *
 * Cada cor de uma peça muda junto com a cor escolhida para a parte dela, mantendo a relação com a cor principal da
 * peça (color.ts): com a cor principal da peça, a peça sai idêntica à folha.
 *
 * Por cima da folha da Leaf entram os ajustes pedidos depois (ADJUSTS, SHOES_OVER, LEAF_SHOES e a linha do cabelo
 * claro): cada um declarado aqui e conferido no teste a partir do recorte da folha.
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

const SIZE = SHEET.size;
const PIXELS = SIZE * SIZE;

/** Um quadro de 64×64: a cor RGB de cada pixel ou -1 (transparente). */
export type Cell = Int32Array;

const decoded = new Map<string, { width: number; data: Uint8Array }>();
function sheetData(file: string) {
  let sheet = decoded.get(file);
  if (!sheet) {
    const buffer = readFileSync(paths.resolve(file));
    const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
    sheet = { width: png.width, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
    decoded.set(file, sheet);
  }
  return sheet;
}

/** Um quadro de 64×64 de uma folha a partir de (x0, y0): só as colunas left até left + width, a partir da linha from. */
export function cropCell(file: string, x0: number, y0: number, area: { left: number; width: number; background: number; from?: number }): Cell {
  const { width, data } = sheetData(file);
  const cell = new Int32Array(PIXELS).fill(-1);
  for (let y = area.from ?? 0; y < SIZE; y++)
    for (let x = area.left; x < area.left + area.width && x0 + x < width; x++) {
      const i = ((y0 + y) * width + x0 + x) * 4;
      const color = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
      if (data[i + 3] && color !== area.background) cell[y * SIZE + x] = color;
    }
  return cell;
}

/** O quadro da folha da Leaf: linha 0 a 3, coluna 0 ("og") ou 1 em diante (as peças, na ordem de PIECES). */
export function sheetCell(row: number, column: number): Cell {
  const x0 = column === 0 ? 0 : SHEET.first + SHEET.step * (column - 1);
  return cropCell(SHEET.file, x0, SHEET.rows[row]!, { left: SHEET.left, width: SHEET.width, background: SHEET.background, from: column === 0 ? SHEET.label : 0 });
}

const ROW: Record<PiecePart, number> = { roupa: 0, cabelo: 1, chapeu: 2, sapato: 3 };

/** Um pedaço do desenho (colunas x e linhas y, com as pontas; sem x, a largura toda) em que essas cores são da parte dada (null: ficam como estão). */
export interface Region {
  x?: readonly [number, number];
  y: readonly [number, number];
  cores: number[];
  parte: ColorPart | null;
}

/**
 * A parte de baixo (calça) de cada roupa: as cores que são só dela (baixo), as que são só da de cima (cima) e, para as
 * cores que aparecem nas duas, a linha da cintura. Vestidos e roupas inteiriças ficam todas na camisa. As fixas ficam
 * como estão (a mochila do Red, o "R" da Equipe Rocket).
 */
export interface Clothes {
  /** Pedaços do desenho em que uma cor é de outra parte (ou fica como está): valem antes das listas abaixo. */
  trechos?: Region[];
  cima?: number[];
  baixo?: number[];
  cintura?: number;
  principal?: number;
  fixas?: number[];
  /** Cores de pele que a roupa descobre onde a base tinha roupa de baixo (o calção de banho, menor que a cueca). */
  pele?: number[];
  /** A cor que a pessoa vê na maior parte da parte, quando a da lista é a sombra dela (ver PhotoSpec); mais de uma, se o corpo tem tons quase iguais. */
  corpo?: Partial<Record<"camisa" | "calca", number | number[]>>;
}

/**
 * Os sapatos: as cores do sapato em si (a meia fica como está) e a cor principal. O "Sapato" é todo preto no desenho:
 * por dentro do contorno ele pinta com a cor escolhida (no preto da lista, o desenho), e o contorno fica preto.
 */
export interface Shoes {
  cores: number[];
  principal: number;
  preto?: boolean;
  /** A cor da maior parte do sapato (o branco do tênis da Leaf, que na lista é o vermelho da faixa). */
  corpo?: number;
}

/** As regras de um cabelo. */
export interface Hair {
  /** As cores de pele que são cabelo (o da Leaf é marrom como o contorno da pele). */
  cores?: number[];
  /** Pedaços do desenho em que uma cor é de outra parte (a sombra na testa, o brilho cor de pele do cabelo do Red). */
  trechos?: Region[];
  /** Os enfeites (a presilha, a faixa, o prendedor): ficam como no desenho. */
  fixas?: number[];
  /** A cor principal, quando não é a mais usada. */
  principal?: number;
  /** A cor que a pessoa vê na maior parte do cabelo, quando a da lista não está no desenho (ver Clothes.corpo). */
  corpo?: number;
  /** As cores do rosto que aparecem junto do cabelo. */
  pele?: number[];
  /** Com chapéu (PhotoSpec.hatCovers), o pedaço que fica fora dele, do lado da cabeça, e continua aparecendo (o rabo de cavalo, o laço, as pontas da faixa). */
  fora?: { x: readonly [number, number]; y: readonly [number, number] };
  /** O pedaço que balança fora da cabeça até a coluna ate: inteiro com os chapéus da lista e escondido com os outros, que o cortariam no meio. */
  solta?: { ate: number; com: string[] };
  /** Pixels do cabelo iguais aos da base (o contorno da cabeça raspada). */
  iguais?: [number, number][];
  /** Todo o preto do cabelo, por fora e por dentro, é a sombra dele: com qualquer cor que não a da peça vira um tom bem escuro dela (deepTone). */
  mechas?: boolean;
}

export interface Adjust {
  dx?: number;
  dy?: number;
  stretch?: { x: number; by: number };
  /** Cores trocadas nas linhas dadas da folha (com as pontas). */
  tinta?: { y: readonly [number, number]; de: number; para: number }[];
}

/**
 * As regras de um modelo (a Leaf, o Red): a folha, as listas e como cada pixel ganha a parte de cor dele.
 *
 * Cada parte de uma peça tem uma cor principal, que está na lista de cores (com ela a peça sai igual à folha). Quando a
 * principal é a sombra ou um detalhe da peça, o corpo diz a cor que a pessoa vê na maior parte dela: é essa que vira a
 * cor escolhida.
 */
export interface PhotoSpec {
  pieces: Record<PiecePart, LookPiece[]>;
  colors: Record<ColorPart, LookColor[]>;
  /** O visual do jogo (as peças e as cores do desenho original). */
  look: DressLook;
  /** O quadro da peça: a posição dela na lista + 1 (a primeira de cada parte é a própria base). */
  cell(part: PiecePart, column: number): Cell;
  /** O desenho do jogo. */
  og(): Cell;
  /** As cores de pele da folha (as da base e as de pele que vieram junto de alguma peça). */
  skin: ReadonlySet<number>;
  /** As íris (um pixel em cada olho). */
  eyes: { colors: ReadonlySet<number>; box: { x: readonly [number, number]; y: readonly [number, number] }; /** A cor da íris no desenho, quando não é a da lista (de costas, o marrom do jogo). */ corpo?: number };
  /** Onde ficam as pernas: abaixo da cintura, a roupa entre essas colunas é a parte de baixo. */
  legs: readonly [number, number];
  /**
   * Onde a base tem roupa de baixo: a roupa cobre tudo ali, e um pixel que ficou com a mesma cor dela (o branco da blusa
   * da Moça em cima do branco da base) é da roupa, para mudar de cor junto.
   */
  underwear?: { x: readonly [number, number]; y: readonly [number, number] };
  clothes: Record<string, Clothes>;
  shoes: Record<string, Shoes>;
  hairs: Record<string, Hair>;
  adjusts: Partial<Record<PiecePart, Record<string, Adjust>>>;
  shoesOver: ReadonlySet<string>;
  /** As cores principais de cada peça, quando são as de outro desenho (as da foto de frente, para as costas). */
  mains?(part: PiecePart, id: string): Partial<Record<ColorPart, number>>;
  /** De costas o cabelo cai por cima da roupa. */
  hairOver?: boolean;
  /** Com chapéu, o que está acima da aba é só dele: o cabelo que passaria da copa ou da aba não aparece. */
  hatCovers?: boolean;
  /** A parte de um pixel da peça, quando a cor dele não basta para dizer (vale antes das outras regras; same: igual ao da base, e sem regra não é da peça). */
  dot?(part: PiecePart, id: string, at: number, color: number, same: boolean): ColorPart | null | undefined;
  /** O furo de um pixel só que sobra entre duas peças (a ponta do cabelo e a manga) vira contorno preto. */
  closeGaps?: boolean;
  /** Os ajustes do desenho do jogo: acima da linha neck valem para o par da cabeça, abaixo para o do corpo. */
  fits?: { neck: number; head: [PiecePart, PiecePart]; body: [PiecePart, PiecePart]; /** As cores da roupa que sobem acima da linha neck (a gola): são do par do corpo. */ collar?: ReadonlySet<number> };
}

export interface Dot {
  at: number;
  /** -1: apaga o pixel. */
  color: number;
  /** A parte de cor do pixel (null: fica como está). */
  group: ColorPart | null;
  /** A cor da parte nesta peça que vira a escolhida (a principal ou o corpo): a cor do pixel acompanha a partir dela. */
  anchor: number;
  /** A principal da parte (a da lista, com que nada muda), quando não é a anchor. */
  own?: number;
  /** Pinta com a cor escolhida em si (o miolo do sapato preto), menos com a cor da própria peça. */
  flat?: boolean;
  /** O preto do cabelo: com uma cor clara de cabelo (que não é a da peça), vira um tom escuro dela. */
  line?: boolean;
  /** O preto que muda com qualquer cor de cabelo, não só com as claras (Hair.mechas). */
  deep?: boolean;
  /** O preto de dentro do cabelo (strandDots). */
  strand?: boolean;
}

interface Layer {
  /** A pele e o que a peça apaga: vai por baixo de tudo. */
  under: Dot[];
  over: Dot[];
  /** A cor principal de cada parte na peça. */
  anchors: Partial<Record<ColorPart, number>>;
  /** A cor da maior parte de cada parte (a principal, ou o corpo declarado). */
  bodies: Partial<Record<ColorPart, number>>;
}

const xy = (at: number) => [at % SIZE, Math.floor(at / SIZE)] as const;

const near = (at: number) => {
  const [x, y] = xy(at);
  return [x > 0 ? at - 1 : -1, x < SIZE - 1 ? at + 1 : -1, y > 0 ? at - SIZE : -1, y < SIZE - 1 ? at + SIZE : -1].filter((next) => next >= 0);
};

/** Os ajustes de posição (ADJUSTS) aplicados aos pixels de uma peça num quadro de width × height. */
export function adjustDots<T extends { at: number; color: number }>(dots: T[], adjust: Adjust | undefined, width: number, height = width): T[] {
  if (!adjust) return dots;
  const out: T[] = [];
  for (const dot of dots) {
    const x = dot.at % width;
    const y = Math.floor(dot.at / width);
    const ty = y + (adjust.dy ?? 0);
    const stretch = adjust.stretch;
    const xs = stretch ? (x > stretch.x ? [x + stretch.by] : x === stretch.x ? Array.from({ length: stretch.by + 1 }, (_, n) => x + n) : [x]) : [x + (adjust.dx ?? 0)];
    const color = adjust.tinta?.find((tint) => tint.de === dot.color && y >= tint.y[0] && y <= tint.y[1])?.para ?? dot.color;
    for (const tx of xs) if (tx >= 0 && tx < width && ty >= 0 && ty < height) out.push({ ...dot, color, at: ty * width + tx });
  }
  return out;
}

/** O preto do cabelo que encosta no cabelo (o contorno e os fios): com cabelo claro ele vira um tom escuro da cor. */
export function hairLines(dots: Dot[], anchors: Partial<Record<ColorPart, number>>, width: number): void {
  const groups = new Map(dots.map((dot) => [dot.at, dot.group]));
  const anchor = anchors.cabelo;
  if (anchor === undefined) return;
  for (const dot of dots) {
    if (dot.color !== 0 || dot.line) continue;
    const x = dot.at % width;
    const around = [x > 0 ? dot.at - 1 : -1, x < width - 1 ? dot.at + 1 : -1, dot.at - width, dot.at + width];
    if (around.some((next) => groups.get(next) === "cabelo")) Object.assign(dot, { line: true, anchor });
  }
}

/** As mechas pretas: o preto do cabelo cercado de desenho por todos os lados, com cabelo em pelo menos dois deles. */
export function strandDots<T extends { at: number; line?: boolean; strand?: boolean; group: ColorPart | null }>(dots: T[], cell: ArrayLike<number>, width: number): void {
  const hair = new Set(dots.filter((dot) => dot.line || dot.group === "cabelo").map((dot) => dot.at));
  for (const dot of dots) {
    if (!dot.line) continue;
    const around = [dot.at - 1, dot.at + 1, dot.at - width, dot.at + width];
    if (around.every((next) => (cell[next] ?? -1) >= 0) && around.filter((next) => hair.has(next)).length >= 2) dot.strand = true;
  }
}

/** O preto do cabelo com a cor escolhida: a mecha (strand), o preto que acompanha qualquer cor (deep) e o contorno, que só muda com cabelo claro. */
export function hairBlackTone(dot: { color: number; deep?: boolean; strand?: boolean }, hair: number): number {
  const light = lightness(hair) >= LIGHT_HAIR;
  if (dot.strand && (dot.deep || light)) return strandTone(hair);
  return dot.deep ? deepTone(hair) : light ? darkTone(hair) : dot.color;
}

/**
 * O preto da folha que é do cabelo mas coincide com o preto da base (o contorno da cabeça raspada): o que encosta no
 * cabelo (hair) sem encostar no corpo, ou está entre dois pixels dele. O contorno do rosto encosta na pele e fica.
 */
export function coveredBlack(cell: ArrayLike<number>, hair: ReadonlySet<number>, piece: ReadonlySet<number>, width: number): number[] {
  const known = new Set(hair);
  const found: number[] = [];
  for (let size = -1; size !== found.length; ) {
    size = found.length;
    for (let at = 0; at < cell.length; at++) {
      if (cell[at] !== 0 || known.has(at)) continue;
      const x = at % width;
      const [left, right, up, down] = [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width];
      const around = [left, right, up, down] as number[];
      const between = (known.has(left!) && known.has(right!)) || (known.has(up!) && known.has(down!));
      if (!between && (!around.some((next) => known.has(next)) || around.some((next) => (cell[next] ?? -1) > 0 && !piece.has(next)))) continue;
      known.add(at);
      found.push(at);
    }
  }
  return found;
}

/** A partir de que luz (HSL) o cabelo conta como claro, para o preto dele virar um tom escuro da cor. */
export const LIGHT_HAIR = 0.5;

/** Até esta luz (HSL) uma cor de pele é o contorno dela. */
const SKIN_LINE = 0.45;

const UNDER_ORDER: PiecePart[] = ["roupa", "chapeu", "sapato", "cabelo"];
/** O cabelo atrás da roupa, o chapéu por cima do cabelo (e, nas roupas de shoesOver, o sapato por cima da roupa). */
const OVER_ORDER: PiecePart[] = ["cabelo", "sapato", "roupa", "chapeu"];
const SHOES_OVER_ORDER: PiecePart[] = ["cabelo", "roupa", "sapato", "chapeu"];
const HAIR_OVER_ORDER: PiecePart[] = ["sapato", "roupa", "cabelo", "chapeu"];

type Paint = (dot: Dot) => number;
const asDrawn: Paint = (dot) => dot.color;

export function cellImage(cell: Cell): RgbaImage {
  const data = new Uint8Array(PIXELS * 4);
  cell.forEach((color, at) => {
    if (color < 0) return;
    data.set([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff, 255], at * 4);
  });
  return { width: SIZE, height: SIZE, data };
}

/** O motor da foto de um modelo: as camadas das peças, a montagem e as cores. */
export function photoModel(spec: PhotoSpec) {
  const colorOf = (part: ColorPart, id: string) => spec.colors[part].find((color) => color.id === id);
  const skinAnchor = () => colorOf("pele", spec.look.cores.pele)!.cor;
  const eyeAnchor = () => colorOf("olhos", spec.look.cores.olhos)!.cor;
  const pieceCell = (part: PiecePart, id: string) => spec.cell(part, spec.pieces[part].findIndex((piece) => piece.id === id) + 1);

  let baseCell: Cell | undefined;
  const base = () => (baseCell ??= spec.cell("roupa", 1));

  /** A cor mais usada (fora as de pele, quase preto e quase branco, que não dizem a cor da peça; own: as de pele que são da peça). */
  function mainColor(colors: number[], own: readonly number[] = []): number | undefined {
    const count = new Map<number, number>();
    for (const color of colors) count.set(color, (count.get(color) ?? 0) + 1);
    const ranked = [...count].sort((a, b) => b[1] - a[1]);
    return (ranked.find(([color]) => (!spec.skin.has(color) || own.includes(color)) && lightness(color) > 0.12 && lightness(color) < 0.92) ?? ranked[0])?.[0];
  }

  function groupOf(part: PiecePart, id: string, at: number, color: number): ColorPart | null {
    const told = spec.dot?.(part, id, at, color, false);
    if (told !== undefined) return told;
    const [x, y] = xy(at);
    const under = base()[at]!;
    const hair = part === "cabelo" ? spec.hairs[id] : undefined;
    const regions = part === "roupa" ? spec.clothes[id]?.trechos : hair?.trechos;
    const region = regions?.find((entry) => entry.cores.includes(color) && (!entry.x || (x >= entry.x[0] && x <= entry.x[1])) && y >= entry.y[0] && y <= entry.y[1]);
    if (region) return region.parte;
    if (color === 0x000000 || hair?.fixas?.includes(color)) return null;
    if (hair?.pele?.includes(color)) return "pele";
    if (part === "roupa" && spec.clothes[id]?.pele?.includes(color)) return "pele";
    if (spec.skin.has(color) && spec.skin.has(under) && !hair?.cores?.includes(color)) return "pele";
    // a orelha entre as mechas é pele mesmo onde a careca não tinha pele; o contorno escuro da pele ali é o do cabelo
    if (part === "cabelo") return spec.skin.has(color) && lightness(color) > SKIN_LINE && !hair?.cores?.includes(color) ? "pele" : "cabelo";
    if (part === "sapato") return spec.shoes[id]?.cores.includes(color) ? "sapato" : null;
    if (part === "chapeu") return null;
    const clothes = spec.clothes[id] ?? {};
    if (clothes.fixas?.includes(color)) return null;
    if (clothes.baixo?.includes(color)) return "calca";
    if (clothes.cima?.includes(color)) return "camisa";
    return clothes.cintura !== undefined && y >= clothes.cintura && x >= spec.legs[0] && x <= spec.legs[1] ? "calca" : "camisa";
  }

  function withAnchors(dots: Omit<Dot, "anchor">[], principal: Partial<Record<ColorPart, number | undefined>>, corpo: Partial<Record<ColorPart, number | number[] | undefined>>, own?: readonly number[]): Pick<Layer, "anchors" | "bodies"> & { dots: Dot[] } {
    const anchors: Partial<Record<ColorPart, number>> = { pele: skinAnchor() };
    for (const group of new Set(dots.map((dot) => dot.group))) {
      if (!group || group === "pele") continue;
      const main = principal[group] ?? mainColor(dots.filter((dot) => dot.group === group && dot.color >= 0).map((dot) => dot.color), own);
      if (main !== undefined) anchors[group] = main;
    }
    const bodies = { ...anchors };
    const tones = (group: ColorPart) => [corpo[group] ?? []].flat();
    for (const group of Object.keys(anchors) as ColorPart[]) bodies[group] = tones(group)[0] ?? anchors[group];
    const dressed = dots.map((dot): Dot => {
      const main = dot.group ? anchors[dot.group] : undefined;
      const anchor = (dot.group && bodies[dot.group]) ?? dot.color;
      return { ...dot, anchor, ...(main !== undefined && main !== anchor ? { own: main } : {}), ...(dot.group && tones(dot.group).includes(dot.color) ? { flat: true } : {}) };
    });
    return { dots: dressed, anchors, bodies };
  }

  /**
   * Os pixels da peça que ficaram com a mesma cor da base (o contorno do alto da cabeça debaixo do cabelo da Leaf, o
   * azul da roupa de baixo debaixo da blusa dela): um pixel cercado pela peça (3 dos 4 vizinhos) é da peça também, para
   * mudar de cor junto com ela.
   */
  function adoptCovered(part: PiecePart, raw: Omit<Dot, "anchor">[], cell: Cell, own: readonly number[] = []): void {
    const groups = new Map<number, ColorPart | null>(raw.map((dot) => [dot.at, dot.group]));
    for (let changed = true; changed; ) {
      changed = false;
      for (let at = 0; at < PIXELS; at++) {
        const color = cell[at]!;
        if (groups.has(at) || color <= 0) continue;
        // a pele cercada pela peça (a orelha entre as mechas, o pescoço na gola) continua pele; o contorno dela vira cabelo
        if (spec.skin.has(color) && !own.includes(color) && lightness(color) > SKIN_LINE) continue;
        const [x, y] = xy(at);
        const around = [x > 0 ? at - 1 : -1, x < SIZE - 1 ? at + 1 : -1, y > 0 ? at - SIZE : -1, y < SIZE - 1 ? at + SIZE : -1].map((next) => (next >= 0 ? groups.get(next) : undefined));
        const piece = around.filter((group): group is ColorPart => !!group && group !== "pele");
        const group = piece.find((entry) => piece.filter((other) => other === entry).length >= 3);
        if (!group) continue;
        groups.set(at, group);
        raw.push({ at, color, group });
        changed = true;
      }
    }
  }

  /** A roupa de baixo que a roupa cobre com a mesma cor (PhotoSpec.underwear). */
  function adoptUnderwear(id: string, raw: Omit<Dot, "anchor">[], cell: Cell): void {
    const box = spec.underwear;
    if (!box) return;
    const taken = new Set(raw.map((dot) => dot.at));
    for (let at = 0; at < PIXELS; at++) {
      const [x, y] = xy(at);
      const color = cell[at]!;
      if (taken.has(at) || color <= 0 || spec.skin.has(color) || x < box.x[0] || x > box.x[1] || y < box.y[0] || y > box.y[1]) continue;
      raw.push({ at, color, group: groupOf("roupa", id, at, color) });
    }
  }

  /** O preto do cabelo (Hair.mechas), com o que coincide com o contorno da base. */
  function hairBlack(raw: Omit<Dot, "anchor">[], cell: Cell): void {
    for (const at of coveredBlack(cell, new Set(raw.filter((dot) => dot.color === 0 || dot.group === "cabelo").map((dot) => dot.at)), new Set(raw.filter((dot) => dot.group !== "pele").map((dot) => dot.at)), SIZE)) raw.push({ at, color: 0, group: null });
    for (const dot of raw) if (dot.color === 0) Object.assign(dot, { line: true, deep: true });
  }

  /** O miolo do sapato todo preto: o preto que não encosta no fundo (o contorno de fora fica preto). */
  function shoeInside(raw: Omit<Dot, "anchor">[], cell: Cell): void {
    for (const dot of raw) if (dot.color === 0 && near(dot.at).length === 4 && near(dot.at).every((next) => cell[next]! >= 0)) Object.assign(dot, { group: "sapato", flat: true });
  }

  const layers = new Map<string, Layer>();
  /** A peça (o que ela muda na base), ou undefined na primeira opção de cada linha (nenhuma roupa, careca…). */
  function pieceLayer(part: PiecePart, id: string): Layer | undefined {
    if (spec.pieces[part][0]!.id === id || !spec.pieces[part].some((piece) => piece.id === id)) return undefined;
    const key = part + "/" + id;
    let layer = layers.get(key);
    if (!layer) {
      const cell = pieceCell(part, id);
      const plain = base();
      const raw: Omit<Dot, "anchor">[] = [];
      for (let at = 0; at < PIXELS; at++) {
        const color = cell[at]!;
        if (color === plain[at]) {
          const told = color > 0 ? spec.dot?.(part, id, at, color, true) : undefined;
          if (told !== undefined) raw.push({ at, color, group: told });
          else if (part === "cabelo" && spec.hairs[id]?.iguais?.some(([x, y]) => y * SIZE + x === at)) raw.push({ at, color, group: "cabelo" });
          continue;
        }
        raw.push({ at, color, group: color < 0 ? null : groupOf(part, id, at, color) });
      }
      const hair = part === "cabelo" ? spec.hairs[id] : undefined;
      adoptCovered(part, raw, cell, hair?.cores);
      if (part === "roupa") adoptUnderwear(id, raw, cell);
      if (hair?.mechas) hairBlack(raw, cell);
      if (part === "sapato" && spec.shoes[id]?.preto) shoeInside(raw, cell);
      const principal = spec.mains?.(part, id) ?? (part === "roupa" ? { camisa: spec.clothes[id]?.principal } : part === "sapato" ? { sapato: spec.shoes[id]?.principal } : { cabelo: hair?.principal });
      const corpo = part === "roupa" ? (spec.clothes[id]?.corpo ?? {}) : part === "sapato" ? { sapato: spec.shoes[id]?.corpo } : { cabelo: hair?.corpo };
      const { dots: plainDots, anchors, bodies } = withAnchors(raw, principal, corpo, hair?.cores);
      if (part === "cabelo") hairLines(plainDots, anchors, SIZE);
      if (hair?.mechas) for (const dot of plainDots) if (dot.deep) dot.anchor = anchors.cabelo!;
      if (part === "cabelo") strandDots(plainDots, cell, SIZE);
      const dots = adjustDots(plainDots, spec.adjusts[part]?.[id], SIZE);
      layer = { under: dots.filter((dot) => dot.color < 0 || dot.group === "pele"), over: dots.filter((dot) => dot.color >= 0 && dot.group !== "pele"), anchors, bodies };
      layers.set(key, layer);
    }
    return layer;
  }

  let baseDots: Dot[] | undefined;
  function baseLayer(): Dot[] {
    if (!baseDots) {
      const plain = base();
      const box = spec.eyes.box;
      // o brilho pode ter mais de um pixel: a mancha branca pequena com pele em toda a volta
      const isShine = (from: number) => {
        const spot = [from];
        for (const at of spot) {
          if (near(at).length < 4 || spot.length > 4) return false;
          for (const next of near(at)) {
            if (spot.includes(next) || spec.skin.has(plain[next]!)) continue;
            if (plain[next] !== 0xffffff) return false;
            spot.push(next);
          }
        }
        return true;
      };
      baseDots = [];
      for (let at = 0; at < PIXELS; at++) {
        const color = plain[at]!;
        if (color < 0) continue;
        const [x, y] = xy(at);
        const eye = spec.eyes.colors.has(color) && x >= box.x[0] && x <= box.x[1] && y >= box.y[0] && y <= box.y[1];
        // o brilho branco da testa e da perna é da pele (numa pele escura ele não fica branco)
        const shine = color === 0xffffff && isShine(at);
        baseDots.push({ at, color, group: eye ? "olhos" : shine || spec.skin.has(color) ? "pele" : null, anchor: eye ? (spec.eyes.corpo ?? eyeAnchor()) : skinAnchor(), ...(eye && spec.eyes.corpo !== undefined ? { own: eyeAnchor() } : {}) });
      }
    }
    return baseDots;
  }

  /** Os ajustes de um par de peças: onde o desenho do jogo não é só a soma das peças do padrão. */
  let fits: { pair: [PiecePart, PiecePart]; dots: Dot[] }[] | undefined;

  const covers = new Map<string, ReadonlySet<number>>();
  /** PhotoSpec.hatCovers: os pixels acima da aba (até a última linha do chapéu em cada coluna; fora dele, a da coluna mais perto). */
  function hatCover(id: string): ReadonlySet<number> {
    let cover = covers.get(id);
    if (!cover) {
      const cell = pieceCell("chapeu", id);
      const plain = base();
      const brim = Array.from({ length: SIZE }, (_, x) => {
        for (let y = SIZE - 1; y >= 0; y--) if (cell[y * SIZE + x] !== plain[y * SIZE + x]) return y;
        return -1;
      });
      const left = brim.findIndex((y) => y >= 0);
      const right = brim.findLastIndex((y) => y >= 0);
      cover = new Set(Array.from({ length: PIXELS }, (_, at) => at).filter((at) => xy(at)[1] <= brim[Math.min(Math.max(xy(at)[0], left), right)]!));
      covers.set(id, cover);
    }
    return cover;
  }

  function compose(look: DressLook, paint: Paint, withFits: boolean): Cell {
    const canvas = new Int32Array(PIXELS).fill(-1);
    for (const dot of baseLayer()) canvas[dot.at] = paint(dot);
    const pieces = new Map(UNDER_ORDER.map((part) => [part, pieceLayer(part, look[part])]));
    const covered = spec.hatCovers && pieces.get("chapeu") ? hatCover(look.chapeu) : undefined;
    const loose = spec.hairs[look.cabelo]?.fora;
    const swinging = spec.hairs[look.cabelo]?.solta;
    const hidden = (at: number) => {
      const [x, y] = xy(at);
      if (swinging && x <= swinging.ate && base()[at]! < 0) return !swinging.com.includes(look.chapeu);
      return covered!.has(at) && !(loose && x >= loose.x[0] && x <= loose.x[1] && y >= loose.y[0] && y <= loose.y[1]);
    };
    const put = (part: PiecePart, dots: Dot[] | undefined) => {
      for (const dot of dots ?? []) if (part !== "cabelo" || !covered || !hidden(dot.at)) canvas[dot.at] = paint(dot);
    };
    for (const part of UNDER_ORDER) put(part, pieces.get(part)?.under);
    for (const part of spec.hairOver ? HAIR_OVER_ORDER : spec.shoesOver.has(look.roupa) ? SHOES_OVER_ORDER : OVER_ORDER) put(part, pieces.get(part)?.over);
    if (withFits && spec.fits) for (const fit of gameFits(spec.fits)) if (fit.pair.every((part) => look[part] === spec.look[part])) for (const dot of fit.dots) canvas[dot.at] = paint(dot);
    if (spec.closeGaps) {
      const gaps = Array.from(canvas.keys()).filter((at) => canvas[at]! < 0 && near(at).length === 4 && near(at).every((next) => canvas[next]! >= 0));
      for (const at of gaps) canvas[at] = 0;
    }
    return canvas;
  }

  function gameFits(pairs: NonNullable<PhotoSpec["fits"]>) {
    if (!fits) {
      const og = spec.og();
      const summed = compose(spec.look, asDrawn, false);
      const hair = pieceLayer("cabelo", spec.look.cabelo);
      const hairColors = spec.hairs[spec.look.cabelo]?.cores ?? [];
      const head: Dot[] = [];
      const body: Dot[] = [];
      for (let at = 0; at < PIXELS; at++) {
        if (og[at] === summed[at]) continue;
        const color = og[at]!;
        const told = color > 0 ? spec.dot?.("cabelo", spec.look.cabelo, at, color, false) : undefined;
        const group: ColorPart | null = color < 0 ? null : told !== undefined ? told : hairColors.includes(color) ? "cabelo" : spec.skin.has(color) && spec.skin.has(base()[at]!) ? "pele" : null;
        const dot = { at, color, group, anchor: group === "cabelo" ? (hair?.anchors.cabelo ?? color) : group === "pele" ? skinAnchor() : color };
        (xy(at)[1] < pairs.neck && !pairs.collar?.has(color) ? head : body).push(dot);
      }
      fits = [
        { pair: pairs.head, dots: head },
        { pair: pairs.body, dots: body },
      ];
    }
    return fits;
  }

  /**
   * A cor de cada pixel com as cores escolhidas: acompanha a principal da peça (relate), o miolo do sapato preto pinta
   * com a cor em si e o preto do cabelo vira um tom escuro da cor quando o cabelo é claro (e não é o da peça).
   */
  function painter(look: DressLook): Paint {
    const chosen = Object.fromEntries(Object.entries(look.cores).map(([part, id]) => [part, colorOf(part as ColorPart, id)?.cor])) as Record<ColorPart, number | undefined>;
    return (dot) => {
      if (dot.line) {
        const hair = chosen.cabelo;
        return hair === undefined || hair === dot.anchor ? dot.color : hairBlackTone(dot, hair);
      }
      const to = dot.group ? chosen[dot.group] : undefined;
      if (dot.color < 0 || to === undefined || to === (dot.own ?? dot.anchor)) return dot.color;
      return dot.flat ? to : relate(dot.color, dot.anchor, to);
    };
  }

  const composeLook = (look: DressLook): Cell => compose(look, painter(look), true);
  const photos = new Map<string, RgbaImage>();
  return {
    base,
    pieceCell,
    pieceLayer,
    /** A cor principal de cada parte da peça na folha. */
    pieceAnchors: (part: PiecePart, id: string) => pieceLayer(part, id)?.anchors ?? {},
    /** A cor da maior parte de cada parte da peça na folha (a que vira a cor escolhida). */
    pieceBodies: (part: PiecePart, id: string) => pieceLayer(part, id)?.bodies ?? {},
    composeLook,
    /** A foto de frente (64×64) com o visual, guardada pelo código. */
    photo(look: DressLook, code: string): RgbaImage {
      let photo = photos.get(code);
      if (!photo) {
        photo = cellImage(composeLook(look));
        photos.set(code, photo);
        if (photos.size > 500) photos.delete(photos.keys().next().value!);
      }
      return photo;
    },
  };
}

/** As cores de pele da folha da Leaf (as da base e as de pele que vieram junto de alguma peça). */
export const SKIN = new Set([0xffe6b4, 0xe6bd9c, 0xcd9473, 0x7b5a52, 0xe8b090, 0xc08868, 0xc09078, 0xc88870]);

/**
 * Ajustes de posição das peças em relação à folha: o chapéu Aventureiro 1 px mais alto, o Maníaco 1 px para a
 * direita e o Jovem 2 px mais comprido para a direita (as colunas depois de x andam 2 px e a coluna x se repete), com a
 * aba na cor do boné, e não cinza, e sem o ponto preto no contorno do alto.
 */
export const ADJUSTS: Partial<Record<PiecePart, Record<string, Adjust>>> = {
  chapeu: { aventureiro: { dy: -1 }, maniaco: { dx: 1 }, jovem: { stretch: { x: 33, by: 2 }, tinta: [{ y: [14, 16], de: 0xd0d0d8, para: 0xf0c878 }, { y: [8, 8], de: 0x000000, para: 0xb09058 }] } },
};

/** Roupas em que o sapato fica por cima da roupa (a saia da Sabrina desce até o pé). */
export const SHOES_OVER = new Set(["sabrina"]);

/** As cores de pele que as roupas da folha descobrem ou sombreiam (o decote, os braços, as pernas). */
const BARE_SKIN = [...SKIN];

const LEAF = photoModel({
  pieces: PIECES,
  colors: COLORS,
  look: DEFAULT_LOOK,
  cell: (part, column) => sheetCell(ROW[part], column),
  og: () => sheetCell(0, 0),
  skin: SKIN,
  eyes: { colors: new Set([0x528bb4, 0x316a8b]), box: { x: [25, 36], y: [17, 20] } },
  legs: [23, 40],
  underwear: { x: [26, 42], y: [25, 42] },
  clothes: {
    // a bolsa amarela
    leaf: { cima: [0x182952], baixo: [0xff625a, 0xc54141], fixas: [0xffc55a, 0xcd9473, 0x7b5a52], pele: [0xffe6b4, 0xe6bd9c] },
    moca: { cima: [0xa8b0c0, 0xd0d8e8, 0xffffff, 0x182952, 0x316a8b], baixo: [0x40a8d0, 0x4068a0], cintura: 35, pele: BARE_SKIN },
    // o lenço vermelho e as barras brancas da manga e do short
    aventureiro: { cintura: 35, fixas: [0xe06888, 0xb84038, 0x684848, 0x707090, 0xf8f8f8, 0xc8c8d0], pele: BARE_SKIN },
    // as alças e a renda branca da barra
    vestido: { fixas: [0xf8f8f8, 0xd5d5de], pele: BARE_SKIN },
    // o coração
    casual: { baixo: [0x88b0e0, 0x6880b0], cintura: 37, fixas: [0xc05040, 0xf87058, 0xc08868], pele: BARE_SKIN },
    // a corrente dourada do cinto
    elegante: { cima: [0xf8f8f8, 0xd0d8f0], baixo: [0x9898d8], cintura: 37, principal: 0xd0d8f0, corpo: { camisa: 0xf8f8f8 }, fixas: [0x887838, 0xc0b060, 0xe0d890], pele: BARE_SKIN },
    // as luvas e as faixas brancas
    esportivo: { cintura: 36, principal: 0xe06800, fixas: [0x404860, 0x587898, 0xc8b8b8, 0xf0e0e0, 0xd5d5de], pele: BARE_SKIN },
    banho: { cintura: 34, pele: BARE_SKIN },
    // a camisa branca debaixo do avental verde e a Poké Ball dele
    empregada: { baixo: [0xb89038, 0xe8a850], fixas: [0xd0d8e0, 0xf8f8f8, 0x8090a8, 0x786050, 0xb89068], pele: BARE_SKIN },
    artista: { cintura: 36, trechos: [{ y: [36, 63], cores: [0x586090, 0xa0a8c0, 0x303850], parte: "calca" }], corpo: { calca: 0x586090 } },
    // o zíper e a barra cinza
    descolado: { cima: [0xc83850, 0xe88060, 0xa82038, 0x785850], baixo: [0x486078], fixas: [0xd8d8e0, 0xf8f8f8, 0xa0b0b8, 0xc88870] },
    misty: { cintura: 35, pele: BARE_SKIN },
    // as flores cinza das mangas e o fio de cabelo na gola
    erika: { cintura: 33, cima: [0xd8d870, 0x989830, 0xf8f8c0], baixo: [0xb05858, 0xc86860, 0xf07870], fixas: [0x505050, 0x708098, 0xb8c0c8, 0xffffff], pele: BARE_SKIN },
    // as luvas brancas (embaixo o cinza-claro é o brilho da calça) e o contorno preto
    sabrina: { baixo: [0x506088, 0x7888b0, 0x98b0c8, 0xc8c8c8], cintura: 41, fixas: [0xf8f8f8, 0x101010], trechos: [{ y: [0, 40], cores: [0xc8c8c8], parte: null }], cima: [0xc86860, 0xa84038, 0xe8a098, 0x785850] },
    lorelei: { baixo: [0x9870c8, 0xc8a0f8], fixas: [0xffffff, 0x9090a0], pele: BARE_SKIN },
    // o avental branco e o broche
    agatha: { fixas: [0xf8f8f8, 0xc8c8d8, 0x98a098, 0xffffff, 0x585040, 0x887858, 0x705850, 0xe0e0b8, 0xb8c088] },
  },
  shoes: {
    leaf: { cores: [0xc54141, 0xd5d5de, 0xffffff], principal: 0xc54141, corpo: 0xd5d5de },
    tenis: { cores: [0xc54141, 0xd5d5de, 0xffffff], principal: 0xc54141, corpo: 0xffffff },
    sapato: { cores: [], principal: 0x383840, preto: true },
  },
  hairs: {
    leaf: { cores: [0x7b5a52, 0xcd9473], trechos: [{ x: [30, 30], y: [18, 18], cores: [0xcd9473], parte: "pele" }], fixas: [0x182952] },
    // a presilha azul
    moca: { fixas: [0x404870, 0x4068a0, 0x40a8d0], fora: { x: [37, 63], y: [8, 20] } },
    jovem: { fixas: [0x405880, 0x98b8f0] },
    elegante: { principal: 0xc0b060 },
    psiquico: { principal: 0x986090 },
    // o prendedor azul do rabo de cavalo
    misty: { principal: 0xf8b870, fixas: [0x6070f0, 0x485098], fora: { x: [37, 63], y: [0, 20] } },
    // a faixa vermelha
    erika: { fixas: [0xf07870, 0xb05858, 0xc86860, 0x684848], mechas: true },
    // o prendedor lilás da trança
    lorelei: { fixas: [0x9870c8] },
  },
  adjusts: ADJUSTS,
  shoesOver: SHOES_OVER,
  hatCovers: true,
  fits: { neck: 25, head: ["cabelo", "chapeu"], body: ["roupa", "cabelo"] },
});

export const pieceCell = LEAF.pieceCell;
export const pieceLayer = LEAF.pieceLayer;
export const pieceAnchors = LEAF.pieceAnchors;
export const pieceBodies = LEAF.pieceBodies;
/** A base da Leaf (careca, de roupa de baixo e descalça), de onde as peças saem. */
export const leafBase = LEAF.base;

/** A foto montada, como quadro de cores (para os testes compararem com a folha). */
export const composeLook = (look: LeafLook): Cell => LEAF.composeLook(look);

/** A foto de frente da Leaf (64×64) com o visual. */
export const leafPhoto = (look: LeafLook): RgbaImage => LEAF.photo(look, encodeLook(look));

/** A foto de frente da Leaf no jogo (a da batalha e a do cartão de treinador são a mesma, pixel por pixel). */
const LEAF_FRONT = /(trainers\/front\/leaf|trainer-card\/firered-leafgreen\/trainer-female)\.png$/;

export const isLeafFront = (file: string) => LEAF_FRONT.test(file.replace(/\\/g, "/"));

/**
 * "foto.png@código": a foto de frente com o visual (o que os renderizadores do bot pedem): a da Leaf com o código
 * dela, a do Red com o código "r…". Undefined se o arquivo não é a foto de frente do personagem do código ou o código
 * não vale (aí vale a foto do jogo).
 */
export function dressedPhoto(file: string): RgbaImage | undefined {
  const [base, code] = file.split("@") as [string, string | undefined];
  if (RED_CODE.test(code ?? "")) return dressedRed(file);
  const look = code !== undefined && isLeafFront(base) ? decodeLook(code) : undefined;
  return look ? leafPhoto(look) : undefined;
}
