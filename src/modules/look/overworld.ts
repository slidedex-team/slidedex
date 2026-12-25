import { readFileSync } from "node:fs";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import { blit, createImage, type RgbaImage } from "../battle-render/image.js";
import { COLORS, decodeLook, DEFAULT_LOOK, encodeLook, PIECE_PARTS, PIECES, RED_CODE, type ColorPart, type DressLook, type LeafLook, type LookColor, type LookPiece, type PiecePart } from "./catalog.js";
import { colorDistance, hslOf, lightness, relate } from "./color.js";
import { dressedRed } from "./red.js";
import { coveredBlack, hairBlackTone, pieceAnchors, pieceBodies, SHOES_OVER, strandDots } from "./render.js";

/**
 * O boneco do mapa com o visual: as mesmas peças e cores da foto (catalog.ts), desenhadas em todos os quadros que o
 * jogo usa para o jogador no mapa (andar, correr, Bicycle e surf, nas quatro direções; a direita é a esquerda
 * espelhada, como no jogo). O motor (mapModel) é o mesmo para a Leaf e para o Red (red.ts).
 *
 * A arte da Leaf fica em duas folhas:
 * - data/look/leaf-mapa-frente.png: a folha do amigo do dono, só de frente e parada, na mesma ordem da folha da foto
 *   (a 1ª coluna de cada linha é a Leaf do jogo). O teste confere que cada boneco dela sai idêntico, pixel por pixel.
 * - data/look/leaf-mapa.png: todos os quadros (colunas, na ordem de MAP_FRAMES) de cada peça (linhas, na ordem de
 *   MAP_ROWS), cada quadro de 32×32 com a Leaf inteira vestida com a peça, como na folha da foto. A coluna "andar0" é
 *   a folha do amigo; as outras foram desenhadas a partir dos bonecos do jogo (docs/personagem.md). Dá para corrigir
 *   qualquer quadro direto no PNG.
 *
 * Como na foto, cada peça é o que muda da base (careca, de roupa de baixo e descalço) no mesmo quadro, e cada pixel
 * tem uma parte de cor. A cor principal de cada parte da peça no mapa vira a cor escolhida, e as outras cores
 * acompanham (color.ts); com a cor da própria peça, nada muda.
 */

export type MapKind = "andar" | "correr" | "bike" | "surf";
export type MapFacing = "down" | "up" | "left";

export interface MapFrame {
  name: string;
  kind: MapKind;
  /** O quadro na ordem do jogo: 0 de frente, 1 de costas, 2 de lado; 3-4, 5-6 e 7-8 os dois passos de cada lado. */
  index: number;
  facing: MapFacing;
  width: 16 | 32;
}

const FACINGS: MapFacing[] = ["down", "up", "left", "down", "down", "up", "up", "left", "left"];
const kindFrames = (kind: MapKind, count: number, width: 16 | 32): MapFrame[] =>
  Array.from({ length: count }, (_, index) => ({ name: kind + index, kind, index, facing: FACINGS[index]!, width }));

/** Os 30 quadros, na ordem das colunas da folha: andar (9), correr (9), Bicycle (9) e surf (3). */
export const MAP_FRAMES: MapFrame[] = [...kindFrames("andar", 9, 16), ...kindFrames("correr", 9, 16), ...kindFrames("bike", 9, 32), ...kindFrames("surf", 3, 16)];

/** As linhas de uma folha do mapa: o desenho do jogo, a base e as peças (menos a primeira de cada parte, que é a própria base). */
export const mapRows = (pieces: Record<PiecePart, LookPiece[]>): { part: PiecePart; id: string }[] => PIECE_PARTS.flatMap((part) => pieces[part].slice(1).map((piece) => ({ part, id: piece.id })));

/** As linhas da folha da Leaf. */
export const MAP_ROWS = mapRows(PIECES);

export const MAP_SHEET = {
  file: "data/look/leaf-mapa.png",
  front: "data/look/leaf-mapa-frente.png",
  /** Cada quadro da folha completa: 32×32 (os de 16 px de largura ficam no meio, a partir de x = 8). */
  cell: 32,
  background: 0xe7ffdf,
  /** Na folha do amigo: o og em x = 7, a opção n em x = 30 + 16·(n − 1), e a linha r em y = −6 + 32·r (o quadro de 16×32 do jogo). */
  frontOg: 7,
  frontFirst: 30,
  frontStep: 16,
  frontTop: -6,
} as const;

const SIZE = MAP_SHEET.cell;
const PIXELS = SIZE * SIZE;
const OG_ROW = 0;
const BASE_ROW = 1;

export type MapCell = Int32Array;

function decode(file: string): { width: number; height: number; data: Uint8Array } {
  const buffer = readFileSync(paths.resolve(file));
  const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
  return { width: png.width, height: png.height, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
}

const sheets = new Map<string, ReturnType<typeof decode>>();
const sheetOf = (file: string) => {
  let sheet = sheets.get(file);
  if (!sheet) sheets.set(file, (sheet = decode(file)));
  return sheet;
};

/** Um quadro de 32×32 de uma folha (cor RGB ou −1), a partir de (x0, y0). */
function crop(file: string, x0: number, y0: number, width: number, height: number, dx = 0): MapCell {
  const { width: sheetWidth, height: sheetHeight, data } = sheetOf(file);
  const cell = new Int32Array(PIXELS).fill(-1);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sx = x0 + x;
      const sy = y0 + y;
      if (sx < 0 || sy < 0 || sx >= sheetWidth || sy >= sheetHeight) continue;
      const i = (sy * sheetWidth + sx) * 4;
      const color = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
      if (data[i + 3] && color !== MAP_SHEET.background) cell[y * SIZE + x + dx] = color;
    }
  return cell;
}

const frameAt = (frame: number) => MAP_FRAMES[frame]!;

/** Um quadro de uma folha do mapa: linha (0 o desenho do jogo, 1 a base, depois as peças) e quadro (MAP_FRAMES). */
export const sheetFrame = (file: string, row: number, frame: number): MapCell => crop(file, frame * SIZE, row * SIZE, SIZE, SIZE);

/** O quadro da folha completa da Leaf: linha (0 a Leaf do jogo, 1 a base, depois MAP_ROWS) e quadro (MAP_FRAMES). */
export const mapCell = (row: number, frame: number): MapCell => sheetFrame(MAP_SHEET.file, row, frame);

/** O boneco da folha do amigo (linha 0 a 3, coluna 0 o og, 1 em diante as peças), no mesmo lugar do quadro andar0. */
export function frontCell(row: number, column: number): MapCell {
  const x0 = column === 0 ? MAP_SHEET.frontOg : MAP_SHEET.frontFirst + MAP_SHEET.frontStep * (column - 1);
  return crop(MAP_SHEET.front, x0, MAP_SHEET.frontTop + 32 * row, 16, 32, 8);
}

/** Até esta distância (colorDistance) a cor principal da peça no mapa e a da foto contam como a mesma cor. */
export const SAME_COLOR = 0.08;

/** Quantas linhas, do alto do cabelo para baixo, são a cabeça: o que não encosta nelas não é cabelo (hairDots). */
const HEAD_HEIGHT = 12;

interface MapDot {
  at: number;
  color: number;
  group: ColorPart | null;
  /** A cor principal da parte na peça no mapa (vira a cor escolhida). */
  anchor: number;
  /** A cor principal da parte na foto (com ela escolhida, a peça fica com a cor própria). */
  photo: number;
  /** O desenho da peça no mapa tem outra cor que a da foto (a Misty é loira no mapa e ruiva na foto): a cor da foto que vale no lugar. Num enfeite (sem parte de cor), é a cor que aparece. */
  repaint?: number;
  line?: boolean;
  /** O preto que muda com qualquer cor de cabelo (Hair.mechas). */
  deep?: boolean;
  /** O preto de dentro do cabelo (strandDots). */
  strand?: boolean;
  /** A cor que entra na conta no lugar da do pixel. */
  as?: number;
  /** O pixel só aparece com alguns visuais (o pedaço da mochila que a folha tem no quadro dos pés). */
  when?: (look: DressLook) => boolean;
  /** Acerto do cabelo debaixo do chapéu da Leaf: vale com o cabelo e o chapéu dela, mesmo com outra roupa. */
  head?: boolean;
}

interface MapLayer {
  under: MapDot[];
  over: MapDot[];
}

/** As regras de uma peça no mapa, quando a conta automática (a cor mais usada de frente, a cintura) não basta. */
export interface MapRule {
  /** A cor do desenho do mapa que vira a cor escolhida (nos lados em que ela quase não aparece, a mais usada ali). */
  principal?: Partial<Record<ColorPart, number>>;
  /** As cores que são sempre da camisa ou sempre da calça, em qualquer altura. */
  cima?: number[];
  baixo?: number[];
  /** Os enfeites: ficam como no desenho. */
  fixas?: number[];
  /** As partes que com a cor própria ficam como o amigo desenhou, mesmo que a principal da foto seja a sombra (as blusas brancas). */
  desenho?: ColorPart[];
  /** Todo o preto do cabelo é a sombra dele, como na foto (Hair.mechas). */
  mechas?: boolean;
  /** Os enfeites que no mapa têm outra cor que a da foto: a do desenho e a que aparece. */
  tinta?: Record<number, number>;
}

/** O que um modelo diz de um pixel da peça no mapa (MapSpec.dot): a parte, a cor do desenho e a que entra na conta. */
export interface MapDotRule {
  group: ColorPart | null;
  color?: number;
  as?: number;
  /** Pinta mesmo com a cor da própria peça. */
  repaint?: boolean;
  /** A cor da foto que aparece no lugar da do desenho, num pixel que não muda com cor nenhuma. */
  tint?: number;
  when?: (look: DressLook) => boolean;
}

/**
 * O chapéu Elegante no mapa é o do Bug Catcher: a palha dele tem as cores da pele e a fita é verde. Ele inteiro (as 8
 * linhas até a aba) é chapéu, não pele, e sai com as cores da foto (a palha amarelada e a fita vermelha). O que a folha
 * tem abaixo da aba é o cabelo do Bug Catcher, que não é desenhado.
 */
const STRAW_HAT = { id: "elegante", rows: 8 };
const STRAW: Record<number, number> = { 0xffd5b4: 0xd5c583, 0xf6bd94: 0xbdac6a, 0xde9473: 0x8b7b41, 0xa48320: 0x6a5a31, 0x525220: 0x413118, 0x204110: 0x9c2929, 0x398b00: 0xde5a41 };

const strawTop = (cell: MapCell) => Math.floor(cell.findIndex((color) => color >= 0) / SIZE);

function strawDot(cell: MapCell, at: number): MapDotRule | undefined {
  const color = cell[at]!;
  return color < 0 ? undefined : { group: null, color, tint: STRAW[color] };
}

/** Os outros chapéus com outra cor que a da foto: o boné Jovem é amarelo no boneco do Youngster e bege na foto. */
const HAT_TINTS: Record<string, Record<number, number>> = { jovem: { 0xffde4a: 0xf0c878, 0xd5ac20: 0xc8a850, 0x836200: 0x785850 } };

/** A borda dos bonés que são o do Youngster, de frente e de costas: no desenho ela tem o cabelo castanho dele no meio e nos cantos. */
const CAP = { colors: new Set([0xffde4a, 0xd5ac20, 0xe88040, 0x836200, 0x4a3131]), corner: 0x4a3131, edges: { jovem: 0x785850, maniaco: 0x836200 } as Record<string, number> };

function capEdge(id: string, cell: MapCell, facing: MapFacing): (at: number) => number | undefined {
  if (facing === "left" || CAP.edges[id] === undefined) return () => undefined;
  const widths = Array.from({ length: SIZE }, (_, y) => cell.subarray(y * SIZE, (y + 1) * SIZE).filter((color) => CAP.colors.has(color)).length);
  const last = widths.findLastIndex((width) => width >= 8);
  return (at) => {
    const y = Math.floor(at / SIZE);
    return CAP.colors.has(cell[at]!) && (y === last || (y === last - 1 && cell[at] === CAP.corner)) ? CAP.edges[id] : undefined;
  };
}

/**
 * O cabelo curto debaixo de um chapéu, em cada lado, a partir da linha 19 do quadro parado (a cabeça é a mesma em todos
 * os quadros, só muda de lugar): M a cor do cabelo, S a sombra dela e K o contorno. O desenho da peça foi feito sem chapéu, e o que
 * sobra dele embaixo da aba, de costas e de lado, são pontos soltos.
 */
const TUCKED_ROW = 19;
const TUCKED: Record<MapFacing, string[]> = {
  down: ["...........MM......MM...........", "...........MS......SM...........", "...........S........S..........."],
  up: ["...........SMMMMMMMMS...........", "...........SMMMMMMMMS...........", "...........SSMMMMMMSS...........", "............SSSSSSSS............"],
  left: ["...............SMMMMSK..........", "................SMMMSK..........", "..................SMSK..........", "..................SSK..........."],
};
/** As cores do cabelo do Red no mapa, que dão a relação entre a cor e a sombra. */
const TUCKED_SHADES = { main: 0x6a4a4a, shade: 0x3a2e2e };
/** O primeiro pixel da cabeça da base no quadro parado. */
const HEAD = { x: 14, y: 13 };

/** As regras do boneco do mapa de um modelo (a Leaf, o Red). */
export interface MapSpec {
  /** A folha completa (a linha 0 é o desenho do jogo, a 1 a base, depois as peças na ordem de mapRows). */
  file: string;
  pieces: Record<PiecePart, LookPiece[]>;
  colors: Record<ColorPart, LookColor[]>;
  look: DressLook;
  /** A cor principal de cada parte da peça na foto. */
  photoAnchors(part: PiecePart, id: string): Partial<Record<ColorPart, number>>;
  /** A cor da maior parte de cada parte da peça na foto (sem ela, a principal). */
  photoBodies?(part: PiecePart, id: string): Partial<Record<ColorPart, number>>;
  rules?: Partial<Record<PiecePart, Record<string, MapRule>>>;
  /**
   * As cores da roupa de baixo da base (abaixo da linha row): a roupa cobre tudo, e o que ficou com a mesma cor dela (o
   * branco e o roxo do peito nas blusas do amigo) é da roupa, para mudar de cor junto.
   */
  underwear?: { colors: ReadonlySet<number>; row: number };
  /** A distância a partir da qual a cor do mapa conta como outra cor que a da foto (SAME_COLOR). */
  sameColor?: number;
  /** A pele no mapa (a da base e a dos braços e rostos das peças). A principal é a mais clara, como na foto. */
  skin: ReadonlySet<number>;
  skinMain: number;
  /** Contornos do rosto (dos bonecos de onde vieram os cabelos): não são cabelo, menos no cabelo do jogo. */
  faceLines: ReadonlySet<number>;
  /** A roupa de baixo da base: a linha mais alta dela em cada quadro é a cintura (a roupa abaixo dela é a parte de baixo). */
  waistColor: number;
  /** A folha tem, em volta dos cabelos, pontos soltos do corpo dos bonecos de onde eles vieram, que não são desenhados (hairDots). */
  looseHair?: boolean;
  /** A regra de um pixel da peça, quando a cor dele não basta para dizer a parte (rules): vale antes das outras (same: o pixel é igual ao da base, e sem regra não é da peça). */
  dot?(part: PiecePart, id: string, frame: number, at: number, color: number, same: boolean): MapDotRule | undefined;
  shoesOver: ReadonlySet<string>;
  /** Os quadros dos arquivos do jogo, na ordem de cada arquivo. */
  graphics: Record<string, string[]>;
  code(look: DressLook): string;
  /** Os acertos do desenho do jogo (só a Leaf tem). */
  fits?: boolean;
  /**
   * Cabelos que na nuca são quase todos da cor da sombra: debaixo do chapéu, que esconde o resto, o miolo da nuca sai na
   * cor do cabelo e a sombra fica só na borda.
   */
  napes?: Record<string, { shade: number; main: number }>;
  /** Os cabelos curtos, que debaixo de um chapéu têm o desenho de TUCKED. */
  tucked?: ReadonlySet<string>;
  /** Os de tucked com fios espetados na testa, que debaixo do chapéu também não aparecem de frente. */
  spiky?: ReadonlySet<string>;
  /** As cores do desenho do jogo para os acertos (a Leaf: o cabelo, a blusa, a saia e o sapato dela). */
  fitColors?: { hair: ReadonlySet<number>; top: ReadonlySet<number>; skirt: ReadonlySet<number>; shoes: ReadonlySet<number> };
}

/** O motor do boneco do mapa de um modelo: as camadas das peças em cada quadro, a montagem e as cores. */
export function mapModel(spec: MapSpec) {
  const rows = mapRows(spec.pieces);
  const rowOf = (part: PiecePart, id: string) => 2 + rows.findIndex((row) => row.part === part && row.id === id);
  const colorOf = (part: ColorPart, id: string) => spec.colors[part].find((color) => color.id === id);
  const own = spec.look;

  const cells = new Map<string, MapCell>();
  function cached(row: number, frame: number): MapCell {
    const key = row + "/" + frame;
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = sheetFrame(spec.file, row, frame)));
    return cell;
  }

  const waists = new Map<number, number>();
  function waist(frame: number): number {
    let row = waists.get(frame);
    if (row === undefined) {
      const base = cached(BASE_ROW, frame);
      const index = base.findIndex((color) => color === spec.waistColor);
      row = index < 0 ? SIZE : Math.floor(index / SIZE);
      waists.set(frame, row);
    }
    return row;
  }

  const isBlackish = (color: number) => lightness(color) <= 0.12 || lightness(color) >= 0.92;

  /** A cor mais usada entre as da parte (tirando quase preto e quase branco, que não dizem a cor da peça). */
  function mainOf(colors: number[]): number | undefined {
    const count = new Map<number, number>();
    for (const color of colors) count.set(color, (count.get(color) ?? 0) + 1);
    const ranked = [...count].sort((a, b) => b[1] - a[1]);
    return (ranked.find(([color]) => !isBlackish(color)) ?? ranked[0])?.[0];
  }

  /** Em cada roupa, as cores que no quadro de frente ficam só acima da cintura (camisa) ou só abaixo (calça). */
  const sides = new Map<string, Map<number, "camisa" | "calca" | "ambas">>();
  function sideOf(id: string, color: number): "camisa" | "calca" | "ambas" {
    let side = sides.get(id);
    if (!side) {
      side = new Map();
      const cell = cached(rowOf("roupa", id), 0);
      const base = cached(BASE_ROW, 0);
      const line = waist(0);
      for (let at = 0; at < PIXELS; at++) {
        const value = cell[at]!;
        if (value < 0 || value === base[at]) continue;
        const here = Math.floor(at / SIZE) >= line ? "calca" : "camisa";
        const before = side.get(value);
        side.set(value, before === undefined || before === here ? here : "ambas");
      }
      sides.set(id, side);
    }
    return side.get(color) ?? "camisa";
  }

  function groupOf(part: PiecePart, id: string, frame: number, at: number, color: number): ColorPart | null {
    if (color === 0) return null;
    if (spec.skin.has(color)) return "pele";
    const rule = spec.rules?.[part]?.[id];
    if (part === "chapeu" || rule?.fixas?.includes(color)) return null;
    if (rule?.cima?.includes(color)) return "camisa";
    if (rule?.baixo?.includes(color)) return "calca";
    if (part === "cabelo") return (spec.faceLines.has(color) && id !== own.cabelo) || ornament(id, color) ? null : "cabelo";
    if (part === "sapato") return "sapato";
    const side = sideOf(id, color);
    if (side !== "ambas") return side;
    return Math.floor(at / SIZE) >= waist(frame) ? "calca" : "camisa";
  }

  const hairMains = new Map<string, number>();
  /** A cor mais usada do cabelo no quadro de frente (sem preto, pele e contorno do rosto). */
  function hairMain(id: string): number {
    let main = hairMains.get(id);
    if (main === undefined) {
      const cell = cached(rowOf("cabelo", id), 0);
      const base = cached(BASE_ROW, 0);
      const colors = [...cell].filter((color, at) => color > 0 && color !== base[at] && !spec.skin.has(color) && (id === own.cabelo || !spec.faceLines.has(color)));
      main = mainOf(colors) ?? 0;
      hairMains.set(id, main);
    }
    return main;
  }

  /**
   * Os enfeites do cabelo (a faixa vermelha da Erika, que no mapa vem com o boneco dela): uma cor bem saturada longe da
   * matiz do cabelo não é cabelo e fica como está (girar a matiz dela junto com a do cabelo dá cores sem sentido).
   */
  function ornament(id: string, color: number): boolean {
    const [hue, saturation] = hslOf(color);
    const [mainHue, mainSaturation] = hslOf(hairMain(id));
    if (saturation < 0.35) return false;
    if (mainSaturation < 0.15) return true;
    return Math.abs(((hue - mainHue + 540) % 360) - 180) > 70;
  }

  /** A parte de cor como na foto: uma parte que a peça não tem na foto acompanha a que ela tem (o vestido é todo camisa). */
  function photoGroup(part: PiecePart, id: string, group: ColorPart | null): ColorPart | null {
    if (!group || group === "pele") return group;
    const anchors = spec.photoAnchors(part, id);
    if (anchors[group] !== undefined) return group;
    if (group === "calca" && anchors.camisa !== undefined) return "camisa";
    if (group === "camisa" && anchors.calca !== undefined) return "calca";
    return null;
  }

  const mapAnchors = new Map<string, Partial<Record<ColorPart, number>>>();
  /** O quadro parado do mesmo lado e do mesmo jeito (a pé, correndo, de Bicycle, no surf): a cor principal é contada nele, para os passos não piscarem. */
  const standing = (frame: number) => frame - frameAt(frame).index + (frameAt(frame).facing === "down" ? 0 : frameAt(frame).facing === "up" ? 1 : 2);

  /** A cor principal de cada parte da peça no mapa, em cada lado (de lado o cabelo da Leaf é quase todo da cor da sombra). */
  function anchorsOf(part: PiecePart, id: string, frame: number): Partial<Record<ColorPart, number>> {
    const view = standing(frame);
    const key = part + "/" + id + "/" + view;
    let anchors = mapAnchors.get(key);
    if (!anchors) {
      anchors = { pele: spec.skinMain };
      const cell = cached(rowOf(part, id), view);
      const base = cached(BASE_ROW, view);
      const byGroup = new Map<ColorPart, number[]>();
      for (let at = 0; at < PIXELS; at++) {
        const color = cell[at]!;
        const dot = spec.dot?.(part, id, view, at, color, color === base[at]);
        if (!dot && (color < 0 || color === base[at])) continue;
        const group = dot ? dot.group : photoGroup(part, id, groupOf(part, id, view, at, color));
        if (!group || group === "pele") continue;
        byGroup.set(group, [...(byGroup.get(group) ?? []), dot?.as ?? dot?.color ?? color]);
      }
      const principal = spec.rules?.[part]?.[id]?.principal;
      for (const [group, colors] of byGroup) {
        const main = principal?.[group];
        anchors[group] = main !== undefined && colors.filter((color) => color === main).length >= 2 ? main : mainOf(colors)!;
      }
      mapAnchors.set(key, anchors);
    }
    return anchors;
  }

  const photoSkin = () => colorOf("pele", own.cores.pele)!.cor;

  /**
   * Os pixels do quadro que são da peça: nos quadros de costas e de lado, o cabelo veio de um boneco inteiro do jogo e
   * sobraram pontos soltos do corpo dele (a calça laranja da Erika, as mãos do Psíquico), que não são cabelo.
   */
  function hairDots(dots: MapDot[]): MapDot[] {
    const byAt = new Map(dots.map((dot) => [dot.at, dot]));
    const head = Math.min(...dots.map((dot) => Math.floor(dot.at / SIZE))) + HEAD_HEIGHT;
    const kept = new Set(dots.filter((dot) => Math.floor(dot.at / SIZE) < head).map((dot) => dot.at));
    for (const at of kept) for (const next of [at - 1, at + 1, at - SIZE, at + SIZE]) if (byAt.has(next)) kept.add(next);
    return dots.filter((dot) => kept.has(dot.at));
  }

  const layers = new Map<string, MapLayer>();
  /** A peça num quadro: o que muda da base, com a parte de cor de cada pixel. */
  function mapLayer(part: PiecePart, id: string, frame: number): MapLayer | undefined {
    if (spec.pieces[part][0]!.id === id || !spec.pieces[part].some((piece) => piece.id === id)) return undefined;
    const key = part + "/" + id + "/" + frame;
    let layer = layers.get(key);
    if (!layer) {
      const cell = cached(rowOf(part, id), frame);
      const base = cached(BASE_ROW, frame);
      const anchors = anchorsOf(part, id, frame);
      // se o desenho do mapa é de outra cor que a da foto, é de todos os lados: quem diz é o quadro de frente
      const front = anchorsOf(part, id, 0);
      const photo = spec.photoAnchors(part, id);
      const bodies = spec.photoBodies?.(part, id) ?? photo;
      const drawn = spec.rules?.[part]?.[id]?.desenho;
      let dots: MapDot[] = [];
      const straw = part === "chapeu" && id === STRAW_HAT.id ? (strawTop(cell) + STRAW_HAT.rows) * SIZE : undefined;
      const tints = part === "chapeu" ? HAT_TINTS[id] : spec.rules?.[part]?.[id]?.tinta;
      const edge = part === "chapeu" ? capEdge(id, cell, frameAt(frame).facing) : undefined;
      for (let at = 0; at < (straw ?? PIXELS); at++) {
        const color = cell[at]!;
        const rule = part === "chapeu" && id === STRAW_HAT.id ? strawDot(cell, at) : spec.dot?.(part, id, frame, at, color, color === base[at]);
        if (rule) {
          const { group, color: shade = color, repaint, tint, ...rest } = rule;
          const anchor = group === "pele" ? spec.skinMain : ((group && anchors[group]) ?? shade);
          const shown = group === "pele" ? photoSkin() : ((group && photo[group]) ?? -1);
          dots.push({ at, color: shade, group, anchor, photo: shown, ...(repaint ? { repaint: shown } : tint !== undefined ? { repaint: tint } : {}), ...rest });
          continue;
        }
        const under = color === base[at];
        const row = Math.floor(at / SIZE);
        if (under && !(part === "roupa" && spec.underwear?.colors.has(color) && row >= spec.underwear.row)) continue;
        const kept = under && spec.rules?.roupa?.[id]?.fixas?.includes(color);
        const group = color < 0 || kept ? null : photoGroup(part, id, under ? (row >= waist(frame) ? "calca" : "camisa") : groupOf(part, id, frame, at, color));
        const anchor = group === "pele" ? spec.skinMain : group ? (anchors[group] ?? color) : color;
        const shown = group === "pele" ? photoSkin() : group ? (photo[group] ?? -1) : -1;
        const body = group && group !== "pele" ? bodies[group] : undefined;
        const tint = group ? undefined : (edge?.(at) ?? tints?.[color]);
        const repaint = id !== own[part] && group && body !== undefined && !drawn?.includes(group) && colorDistance(front[group] ?? anchor, body) > (spec.sameColor ?? SAME_COLOR);
        dots.push({ at, color, group, anchor, photo: shown, ...(repaint ? { repaint: body } : tint !== undefined ? { repaint: tint } : {}) });
      }
      if (part === "cabelo" && spec.looseHair) dots = hairDots(dots);
      if (part === "cabelo" && photo.cabelo !== undefined) {
        const hair = new Set(dots.filter((dot) => dot.group === "cabelo").map((dot) => dot.at));
        for (const dot of dots) {
          const x = dot.at % SIZE;
          if (dot.color === 0 && [x > 0 ? dot.at - 1 : -1, x < SIZE - 1 ? dot.at + 1 : -1, dot.at - SIZE, dot.at + SIZE].some((next) => hair.has(next))) Object.assign(dot, { line: true, photo: photo.cabelo });
        }
        if (spec.rules?.cabelo?.[id]?.mechas) {
          const black = coveredBlack(cell, new Set(dots.filter((dot) => dot.color === 0 || dot.group === "cabelo").map((dot) => dot.at)), new Set(dots.filter((dot) => dot.group !== "pele").map((dot) => dot.at)), SIZE);
          dots.push(...black.map((at): MapDot => ({ at, color: 0, group: null, anchor: 0, photo: photo.cabelo! })));
          for (const dot of dots) if (dot.color === 0) Object.assign(dot, { line: true, deep: true, photo: photo.cabelo });
        }
        strandDots(dots, cell, SIZE);
      }
      layer = { under: dots.filter((dot) => dot.color < 0 || dot.group === "pele"), over: dots.filter((dot) => dot.color >= 0 && dot.group !== "pele") };
      layers.set(key, layer);
    }
    return layer;
  }

  const baseDots = new Map<number, MapDot[]>();
  function baseLayer(frame: number): MapDot[] {
    let dots = baseDots.get(frame);
    if (!dots) {
      dots = [];
      const base = cached(BASE_ROW, frame);
      for (let at = 0; at < PIXELS; at++) {
        const color = base[at]!;
        if (color < 0) continue;
        // o brilho branco da careca também é pele
        const skin = spec.skin.has(color) || (color === 0xffffff && [at - SIZE, at + SIZE].every((next) => spec.skin.has(base[next]!)));
        dots.push({ at, color, group: skin ? "pele" : null, anchor: skin ? spec.skinMain : color, photo: skin ? photoSkin() : -1 });
      }
      baseDots.set(frame, dots);
    }
    return dots;
  }

  const hats = new Map<string, (at: number) => boolean>();
  /**
   * O cabelo que cabe debaixo do chapéu: na altura da copa e da aba, só o que o chapéu cobre (os fios espetados não
   * passam por cima dele nem pelos lados); na altura da pala, até a largura do chapéu; abaixo dele, todo.
   */
  function underHat(id: string, frame: number): (at: number) => boolean {
    const key = id + "/" + frame;
    let fits = hats.get(key);
    if (!fits) {
      const spans = new Map<number, [number, number]>();
      for (const { at } of mapLayer("chapeu", id, frame)?.over ?? []) {
        const x = at % SIZE;
        const y = Math.floor(at / SIZE);
        const [left, right] = spans.get(y) ?? [x, x];
        spans.set(y, [Math.min(left, x), Math.max(right, x)]);
      }
      const widest = Math.max(0, ...[...spans.values()].map(([left, right]) => right - left));
      const sides = [Math.min(...[...spans.values()].map(([left]) => left)), Math.max(...[...spans.values()].map(([, right]) => right))] as const;
      const last = Math.max(-1, ...spans.keys());
      const brim = Math.max(-1, ...[...spans].filter(([, [left, right]]) => right - left >= widest - 2).map(([y]) => y));
      fits = (at) => {
        const y = Math.floor(at / SIZE);
        const span = y > brim ? sides : spans.get(y);
        // logo abaixo da aba, os fios que saem para os lados passariam dela
        if (y === last + 1 && last >= 0) return at % SIZE >= sides[0] && at % SIZE <= sides[1];
        return y > last || (span !== undefined && at % SIZE >= span[0] && at % SIZE <= span[1]);
      };
      hats.set(key, fits);
    }
    return fits;
  }

  /** O cabelo curto debaixo do chapéu (TUCKED), no lugar da cabeça do quadro. */
  function tuckedDots(frame: number): MapDot[] {
    const first = cached(BASE_ROW, frame).findIndex((color) => color >= 0);
    const dx = (first % SIZE) - HEAD.x;
    const dy = Math.floor(first / SIZE) - HEAD.y;
    return TUCKED[frameAt(frame).facing].flatMap((row, y) =>
      [...row].flatMap((ink, x): MapDot[] => (ink === "." ? [] : ink === "K" ? [{ at: (TUCKED_ROW + y + dy) * SIZE + x + dx, color: 0, group: null, anchor: 0, photo: -1 }] : [{ at: (TUCKED_ROW + y + dy) * SIZE + x + dx, color: ink === "M" ? TUCKED_SHADES.main : TUCKED_SHADES.shade, group: "cabelo", anchor: TUCKED_SHADES.main, photo: -1 }])),
    );
  }

  const ears = new Map<string, Map<number, MapDot | undefined>>();
  /** A orelha que o cabelo mostra do lado de fora da cabeça: debaixo do chapéu ela não aparece, e no lugar fica o contorno. */
  function hiddenEars(id: string, frame: number): ReadonlyMap<number, MapDot | undefined> {
    const key = id + "/" + frame;
    let hidden = ears.get(key);
    if (!hidden) {
      hidden = new Map();
      const base = cached(BASE_ROW, frame);
      const layer = frameAt(frame).facing === "left" ? undefined : mapLayer("cabelo", id, frame);
      // a cabeça vai de 2 colunas antes do primeiro pixel dela a 9 depois
      const left = (base.findIndex((color) => color >= 0) % SIZE) - 4;
      const outside = (at: number) => at % SIZE <= left || at % SIZE >= left + 11;
      for (const dot of layer?.under ?? []) if (dot.color >= 0 && outside(dot.at) && !spec.skin.has(base[dot.at]!)) hidden.set(dot.at, base[dot.at]! < 0 ? { ...dot, color: 0, group: null, anchor: 0, photo: -1 } : undefined);
      for (const at of [...hidden.keys()]) for (const next of [at - 1, at + 1, at - SIZE - 1, at - SIZE + 1, at + SIZE - 1, at + SIZE + 1]) if (base[next]! < 0 && outside(next) && !hidden.has(next)) hidden.set(next, undefined);
      ears.set(key, hidden);
    }
    return hidden;
  }

  type Paint = (dot: MapDot) => number;

  const UNDER_ORDER: PiecePart[] = ["roupa", "chapeu", "sapato", "cabelo"];
  /** De frente o cabelo comprido fica atrás da roupa; de costas e de lado, por cima dela (cai nas costas). O chapéu fica por cima de tudo. */
  function overOrder(look: DressLook, facing: MapFacing): PiecePart[] {
    const body: PiecePart[] = spec.shoesOver.has(look.roupa) ? ["roupa", "sapato"] : ["sapato", "roupa"];
    return facing === "down" ? ["cabelo", ...body, "chapeu"] : [...body, "cabelo", "chapeu"];
  }

  function compose(look: DressLook, frame: number, paint: Paint, withFits: boolean): MapCell {
    const canvas = new Int32Array(PIXELS).fill(-1);
    for (const dot of baseLayer(frame)) canvas[dot.at] = paint(dot);
    const pieces = new Map(UNDER_ORDER.map((part) => [part, mapLayer(part, look[part], frame)]));
    const hat = underHat(look.chapeu, frame);
    const covered = look.chapeu !== spec.pieces.chapeu[0]!.id;
    const facing = frameAt(frame).facing;
    const tucked = covered && spec.tucked?.has(look.cabelo);
    const ear = covered ? hiddenEars(look.cabelo, frame) : undefined;
    const shows = (part: PiecePart, dot: MapDot) => (!dot.when || dot.when(look)) && (part !== "cabelo" || (hat(dot.at) && !ear?.has(dot.at) && !(tucked && (facing !== "down" || spec.spiky?.has(look.cabelo)))));
    for (const part of UNDER_ORDER) for (const dot of pieces.get(part)?.under ?? []) if (shows(part, dot)) canvas[dot.at] = paint(dot);
    // o contorno marrom da cabeça que aparece ao lado do boné vira o contorno dele
    if (covered && facing !== "left" && look.cabelo !== spec.pieces.cabelo[0]!.id) for (const dot of baseLayer(frame)) if (spec.faceLines.has(dot.color) && dot.at < (Math.floor(baseLayer(frame)[0]!.at / SIZE) + TUCKED_ROW - HEAD.y) * SIZE) canvas[dot.at] = 0;
    for (const [at, line] of ear ?? []) if (line && hat(at) && !tucked) canvas[at] = paint(line);
    const nape = covered ? spec.napes?.[look.cabelo] : undefined;
    const hair = new Set(nape ? pieces.get("cabelo")?.over.map((dot) => dot.at) : []);
    const lit = (part: PiecePart, dot: MapDot) => (nape && part === "cabelo" && dot.color === nape.shade && [dot.at - 1, dot.at + 1, dot.at + SIZE].every((next) => hair.has(next)) ? { ...dot, color: nape.main } : dot);
    for (const part of overOrder(look, facing)) {
      if (part === "cabelo" && tucked) for (const dot of tuckedDots(frame)) if (hat(dot.at)) canvas[dot.at] = paint(dot);
      for (const dot of pieces.get(part)?.over ?? []) if (shows(part, dot)) canvas[dot.at] = paint(lit(part, dot));
    }
    if (withFits && spec.fits && look.cabelo === own.cabelo && look.chapeu === own.chapeu) {
      const all = PIECE_PARTS.every((part) => look[part] === own[part]);
      for (const dot of gameFits(frame)) if (all || dot.head) canvas[dot.at] = paint(dot);
    }
    return canvas;
  }

  const fits = new Map<number, MapDot[]>();
  /**
   * Onde o desenho do jogo não é só a soma das peças dele (o cabelo amassado pelo chapéu, a bolsa...): entra com as
   * quatro peças do jogo; o do cabelo debaixo do chapéu (acima da cintura, cabelo, pele, contorno ou vazio) entra com
   * o cabelo e o chapéu do jogo, como o acerto do par na foto.
   */
  function gameFits(frame: number): MapDot[] {
    let dots = fits.get(frame);
    if (!dots) {
      dots = [];
      const colors = spec.fitColors!;
      const og = cached(OG_ROW, frame);
      const summed = compose(own, frame, (dot) => dot.color, false);
      const line = waist(frame);
      for (let at = 0; at < PIXELS; at++) {
        const color = og[at]!;
        if (color === summed[at]) continue;
        const y = Math.floor(at / SIZE);
        const group: ColorPart | null =
          color < 0 ? null
          : spec.skin.has(color) ? "pele"
          : colors.hair.has(color) ? "cabelo"
          : colors.top.has(color) ? "camisa"
          : colors.skirt.has(color) && y >= line - 1 ? "calca"
          : colors.shoes.has(color) && y >= line ? "sapato"
          : null;
        const part: PiecePart = group === "cabelo" ? "cabelo" : group === "sapato" ? "sapato" : "roupa";
        const anchor = group === "pele" ? spec.skinMain : group ? (anchorsOf(part, own[part], frame)[group] ?? color) : color;
        const head = y < line && (color <= 0 || colors.hair.has(color) || spec.skin.has(color));
        dots.push({ at, color, group, anchor, photo: group === "pele" ? photoSkin() : group ? (spec.photoAnchors(part, own[part])[group] ?? -1) : -1, ...(head ? { head } : {}) });
      }
      fits.set(frame, dots);
    }
    return dots;
  }

  /**
   * As cores escolhidas no mapa: com a cor da própria peça (a principal dela na foto), nada muda; com outra, a cor
   * principal da peça no mapa vira a escolhida e as outras acompanham. O preto do cabelo vira um tom escuro da cor
   * quando o cabelo é claro, como na foto.
   */
  function mapPainter(look: DressLook): Paint {
    const chosen = Object.fromEntries(Object.entries(look.cores).map(([part, id]) => [part, colorOf(part as ColorPart, id)?.cor])) as Record<ColorPart, number | undefined>;
    return (dot) => {
      if (dot.line) {
        const hair = chosen.cabelo;
        return hair === undefined || hair === dot.photo ? dot.color : hairBlackTone(dot, hair);
      }
      if (!dot.group) return dot.repaint ?? dot.color;
      const to = chosen[dot.group];
      if (dot.color < 0 || to === undefined) return dot.color;
      const color = dot.as ?? dot.color;
      if (to === dot.photo) return dot.repaint === undefined ? dot.color : relate(color, dot.anchor, dot.repaint);
      return relate(color, dot.anchor, to);
    };
  }

  /** O quadro do mapa montado (32×32, como na folha), para os testes. */
  const composeMap = (look: DressLook, frame: number): MapCell => compose(look, frame, mapPainter(look), true);

  /** O quadro como imagem, do tamanho do quadro do jogo (16×32 ou 32×32). */
  function mapFrameImage(look: DressLook, frame: number): RgbaImage {
    const { width } = frameAt(frame);
    const cell = composeMap(look, frame);
    const image = createImage(width, SIZE);
    const dx = width === 16 ? 8 : 0;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < width; x++) {
        const color = cell[y * SIZE + x + dx]!;
        if (color >= 0) image.data.set([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff, 255], (y * width + x) * 4);
      }
    return image;
  }

  const strips = new Map<string, RgbaImage>();
  /** A tira de quadros com o visual, no mesmo formato do arquivo do jogo (o mapa recorta dela como recorta do original). */
  function mapStrip(file: string, look: DressLook): RgbaImage | undefined {
    const names = spec.graphics[file.replace(/\\/g, "/")];
    if (!names) return undefined;
    const key = file + "@" + spec.code(look);
    let strip = strips.get(key);
    if (!strip) {
      const frames = names.map((name) => mapFrameImage(look, MAP_FRAMES.findIndex((frame) => frame.name === name)));
      strip = createImage(frames.reduce((sum, frame) => sum + frame.width, 0), SIZE);
      let x = 0;
      for (const frame of frames) {
        blit(strip, frame, x, 0);
        x += frame.width;
      }
      strips.set(key, strip);
      if (strips.size > 300) strips.delete(strips.keys().next().value!);
    }
    return strip;
  }

  return { rows, cell: cached, mapLayer, composeMap, mapFrameImage, mapStrip };
}

/** Os arquivos do boneco no jogo e a ordem dos quadros em cada um (o surf tem também a corrida e dois passos). */
export const mapGraphics = (who: "green" | "red"): Record<string, string[]> => ({
  ["assets/overworld/objects/" + who + "_normal.png"]: MAP_FRAMES.filter((frame) => frame.kind === "andar").map((frame) => frame.name),
  ["assets/overworld/objects/" + who + "_bike.png"]: MAP_FRAMES.filter((frame) => frame.kind === "bike").map((frame) => frame.name),
  ["assets/overworld/objects/" + who + "_surf.png"]: ["surf0", "surf1", "surf2", "correr0", "correr3", "correr4", "correr1", "correr5", "correr6", "correr2", "correr7", "correr8", "andar3", "andar4"],
});

/** Os arquivos do boneco da Leaf no jogo. */
export const MAP_GRAPHICS = mapGraphics("green");

const LEAF_TOP = new Set([0x3a3a7b, 0x4242d6, 0x73a5c5, 0x39397b, 0x4141d5, 0x73a4c5]);
/** A bolsa amarela, que fica sempre amarela (como na foto). */
const LEAF_BAG = new Set([0xbd9c3a, 0xffde5a, 0xbd9c39]);
const LEAF_SKIRT = new Set([0xc53a3a, 0xc53939]);
/** O contorno dos braços e do rosto dos bonecos de onde vieram as roupas. */
const ARM_LINE = 0x7b4141;

/** As regras das peças da Leaf no mapa: a cor do desenho que vira a escolhida e os enfeites que ficam. */
export const LEAF_MAP_RULES: Partial<Record<PiecePart, Record<string, MapRule>>> = {
  roupa: {
    // a blusa desce até a saia; a bolsa fica amarela
    leaf: { cima: [...LEAF_TOP], baixo: [...LEAF_SKIRT], fixas: [...LEAF_BAG] },
    moca: { principal: { camisa: 0xd0d8e8, calca: 0x6a52bd }, desenho: ["camisa"] },
    aventureiro: { principal: { camisa: 0x83cd31, calca: 0x398b00 } },
    // as alças brancas
    vestido: { fixas: [0xd0d8e8] },
    casual: { principal: { camisa: 0xffffff }, desenho: ["camisa", "calca"] },
    elegante: { principal: { camisa: 0xffffff }, desenho: ["camisa"] },
    esportivo: { principal: { camisa: 0xe06800, calca: 0xe06800 } },
    banho: { principal: { camisa: 0xd86870, calca: 0xd86870 } },
    // a camisa branca debaixo do avental
    empregada: { principal: { camisa: 0x78c868 }, fixas: [0xd0d8e8, 0x393918] },
    artista: { principal: { camisa: 0xffffff }, desenho: ["camisa"] },
    descolado: { principal: { camisa: 0xee7341 }, cima: [0xee7341, 0xac4139, ARM_LINE] },
    // as luvas, amarelas no boneco da Sabrina e brancas na foto; a barriga é da cor da calça, como na foto
    sabrina: { principal: { camisa: 0xee7341, calca: 0x413962 }, baixo: [0x413962, 0x6a52bd], fixas: [0xffde4a], tinta: { 0xffde4a: 0xf8f8f8 } },
    // o contorno dos braços
    lorelei: { principal: { camisa: 0x4a4a5a }, fixas: [0x943929, 0x521000, 0x393918] },
    // o avental branco
    agatha: { fixas: [0xc5c5d5, 0xffffff] },
  },
  // o laço azul da Moça
  cabelo: { erika: { mechas: true }, moca: { fixas: [0x4068a0, 0x40a8d0] } },
};

let leafModel: ReturnType<typeof mapModel> | undefined;
/** O modelo da Leaf, montado no primeiro uso (render.ts, red.ts e este arquivo se importam). */
const LEAF = () => (leafModel ??= mapModel({
  file: MAP_SHEET.file,
  pieces: PIECES,
  colors: COLORS,
  look: DEFAULT_LOOK,
  photoAnchors: pieceAnchors,
  photoBodies: pieceBodies,
  rules: LEAF_MAP_RULES,
  sameColor: 0.04,
  underwear: { colors: new Set([0x413962, 0xa48bee, 0x6a52bd, 0xffffff]), row: 20 },
  skin: new Set([0xffd5b4, 0xf6bd94, 0xde9473, 0xffc594]),
  skinMain: 0xffd5b4,
  faceLines: new Set([0x7b4141, 0x7b4242]),
  /** A calcinha da base. */
  waistColor: 0x6a52bd,
  // o contorno dos braços não é roupa; na jaqueta do Descolado essa cor é a manga (menos nas duas pontas do queixo, na linha 23)
  // o canto do rosto da Erika é a ponta da mecha: tem a cor do cabelo, não o dourado do desenho
  dot: (part, id, _frame, at, color, same) =>
    part === "roupa" && !same && color === ARM_LINE && !(id === "descolado" && Math.floor(at / SIZE) > 23) ? { group: null }
    : part === "cabelo" && id === "erika" && color === 0x836200 ? { group: "cabelo", as: 0x413962, repaint: true }
    : undefined,
  looseHair: true,
  tucked: new Set(["aventureiro", "jovem", "descolado", "curtinho", "artista", "psiquico", "misty"]),
  spiky: new Set(["psiquico", "misty"]),
  shoesOver: SHOES_OVER,
  graphics: MAP_GRAPHICS,
  code: (look) => encodeLook(look as LeafLook),
  fits: true,
  fitColors: { hair: new Set([0x7b4242, 0xad7b42, 0x6b2929, 0x7b4141, 0xac7b41, 0x6a2929]), top: LEAF_TOP, skirt: LEAF_SKIRT, shoes: new Set([0xb5b5d6, 0xb4b4d5]) },
}));

export const mapLayer = (...args: Parameters<ReturnType<typeof mapModel>["mapLayer"]>) => LEAF().mapLayer(...args);
/** O quadro do mapa da Leaf montado (32×32, como na folha), para os testes. */
export const composeMap = (look: LeafLook, frame: number): MapCell => LEAF().composeMap(look, frame);
export const mapFrameImage = (look: LeafLook, frame: number): RgbaImage => LEAF().mapFrameImage(look, frame);
export const leafMapStrip = (file: string, look: LeafLook): RgbaImage | undefined => LEAF().mapStrip(file, look);

/** "green_normal.png@código" (ou red_…@r…): a tira do boneco do mapa com o visual. Undefined se o arquivo não é o boneco do personagem do código ou o código não vale. */
export function dressedMapSheet(file: string): RgbaImage | undefined {
  const [base, code] = file.split("@") as [string, string | undefined];
  if (RED_CODE.test(code ?? "")) return dressedRed(file);
  const look = code !== undefined ? decodeLook(code) : undefined;
  return look ? leafMapStrip(base, look) : undefined;
}
