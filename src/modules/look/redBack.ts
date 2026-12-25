import { readFileSync } from "node:fs";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { DEFAULT_RED_LOOK, encodeRedLook, isDefaultRedLook, RED_COLORS, RED_PIECES, type ColorPart, type PiecePart, type RedLook } from "./catalog.js";
import { redModel } from "./red.js";
import { cropCell, photoModel, type Cell, type Clothes, type Hair } from "./render.js";

/**
 * O Red de costas com o visual escolhido: os 5 quadros de 64×64 do arremesso da Poké Ball na batalha (red-back.png). O
 * corpo é cortado na cintura, então só entram a roupa, o cabelo e o chapéu (do sapato nada aparece).
 *
 * A folha data/look/red-costas.png tem um quadro do arremesso por coluna e uma peça por linha: a base (careca e sem
 * roupa) e, na ordem do catálogo, as roupas, os cabelos e os chapéus, cada um vestido na base. Dá para corrigir
 * qualquer quadro direto no PNG. O motor é o da foto de frente (render.ts), um por quadro, com as mesmas cores
 * principais, para a mesma escolha dar a mesma cor na frente e nas costas. Com o visual do jogo, o desenho do jogo.
 */
export const RED_BACK = /trainers\/red-back\.png$/;
const GAME_FILE = "assets/battle/firered-leafgreen/trainers/red-back.png";
const SIZE = 64;

export const RED_BACK_SHEET = {
  file: "data/look/red-costas.png",
  frames: 5,
  /** As linhas da folha: a base e as peças (menos a primeira de cada parte, que é a própria base). */
  rows: [undefined, ...(["roupa", "cabelo", "chapeu"] as const).flatMap((part) => RED_PIECES[part].slice(1).map((piece) => ({ part, id: piece.id })))],
} as const;

const AREA = { left: 0, width: SIZE, background: -2 };

/** O quadro de uma peça na folha (sem peça, ou com a primeira opção: a base). */
export function redBackCell(frame: number, part?: PiecePart, id?: string): Cell {
  const row = part ? RED_BACK_SHEET.rows.findIndex((entry) => entry?.part === part && entry.id === id) : 0;
  return cropCell(RED_BACK_SHEET.file, frame * SIZE, Math.max(row, 0) * SIZE, AREA);
}

/** A pele de costas no desenho do jogo: a luz, a sombra e as duas linhas. */
const SKIN = [0xffe6b4, 0xdebd9c, 0x8b624a, 0x5a4129];
/** A última linha da cabeça em cada quadro. */
const NECK = [40, 43, 41, 39, 45];
/** Onde ficam as duas linhas da íris (o marrom do jogo) em cada quadro. */
const EYES = [
  { x: [48, 48], y: [33, 34] },
  { x: [41, 41], y: [37, 38] },
  { x: [45, 45], y: [34, 35] },
  { x: [37, 37], y: [32, 33] },
  { x: [38, 38], y: [38, 39] },
] as const;

const CLOTHES: Record<string, Clothes> = {
  // a mochila, a gola branca e as mangas azuis ficam
  red: { corpo: { camisa: 0xcd624a, calca: 0x73a4c5 }, fixas: [0xdeb46a, 0xffde6a, 0xc5c5de, 0xeeeeff, 0x39397b, 0x5a62bd], pele: [0xffe6b4, 0xdebd9c] },
  jovem: { fixas: [0xffffff, 0xd5d5de] },
  descolado: { fixas: [0xdedee6, 0xa4b4bd] },
  lutador: { fixas: [0x313952, 0xff625a, 0xc54141, 0x5a4131] },
  // só o colete muda: ficam a camisa e a luva brancas, a gravata e a capa
  magico: { fixas: [0xcd6a41, 0x6a4a4a, 0x674848, 0x281c1c, 0x6b4b4b, 0xbdc5cd, 0xffffff, 0x7b7b94, 0x6a5aa4, 0x9c7bcd] },
  cientista: { fixas: [0xac7bac, 0xe6acde], corpo: { camisa: [0xd5ded5, 0xb4bdc5] } },
  casual: { corpo: { camisa: 0xd5ded5 } },
  // o "R", o cinto e as luvas
  rocket: { fixas: [0xa44a41, 0xd5625a, 0xf66a62, 0xb4b4c5, 0xcdcdde] },
  brock: { fixas: [0xe6a452, 0xac6a18] },
  giovanni: { fixas: [0xa45273, 0x94a4ac, 0xd5d5de] },
  rival: { fixas: [0xc5cdb4, 0x838b94, 0x735283] },
};

const HAIRS: Record<string, Hair> = {
  // as cores do jogo de costas: o castanho das mechas e o da sombra
  red: { cores: [0x8b624a, 0x5a4129], corpo: 0x8b624a },
  lutador: { fixas: [0xc54141, 0xff625a] },
  maluco: { fixas: [0x9c7bcd, 0x6a5aa4, 0x4a4a62] },
  raspado: { cores: [0x7b5a52, 0x6a4a42] },
};
/** As pontas da faixa do Lutador e a mecha do Jacinto, atrás da cabeça (até esta coluna no quadro 0). */
const SWINGING: Record<string, { ate: number; com: string[] }> = { lutador: { ate: 29, com: ["red", "aventureiro"] }, jacinto: { ate: 29, com: [] } };

/** A cabeça é a mesma nos quadros 0, 2, 3 e 4, só muda de lugar; a do quadro 1 é outra. */
const HEAD: Record<number, readonly [number, number]> = { 0: [0, 0], 1: [-8, 4], 2: [-3, 1], 3: [-11, -1], 4: [-10, 5] };

/** O quadril, que só aparece no quadro 3, embaixo do braço: é a única parte da calça que se vê. */
const isHip = (frame: number, x: number, y: number) => frame === 3 && ((y === 62 && x <= 7) || (y === 63 && x <= 9));
const LINES = new Set([0x8b624a, 0x5a4129]);
const BAG = new Set([0xdeb46a, 0xffde6a, 0xcd624a, 0xff735a]);
const GLOVE = new Set([0xb4b4c5, 0xcdcdde]);
const around = (at: number) => [at - 65, at - 64, at - 63, at - 1, at + 1, at + 63, at + 64, at + 65];
const beside = (at: number) => [at - 64, at - 1, at + 1, at + 64];

/** No cabelo do Red (as cores dele são as da linha da pele), o que é orelha, nuca e rosto. */
function isFace(frame: number, x: number, y: number): boolean {
  if (frame === 1) return (y >= 32 && x >= 41) || (y >= 34 && x >= 38) || (y >= 38 && x >= 36) || (y >= 42 && x <= 25);
  const [dx, dy] = HEAD[frame]!;
  const [hx, hy] = [x - dx, y - dy];
  return (hy >= 27 && hx >= 50) || (hy >= 29 && hx >= 45) || (hy >= 31 && hx >= 43) || (hy >= 37 && hx >= 42) || (hy === 38 && hx === 38) || (hy >= 40 && hx <= 36);
}

/** De que parte é um pixel que a cor sozinha não diz. */
function dotOf(frame: number, part: PiecePart, id: string, at: number, color: number, same: boolean): ColorPart | null | undefined {
  if (color <= 0) return undefined;
  const cell = redBackCell(frame, part, id);
  const [x, y] = [at % SIZE, Math.floor(at / SIZE)];
  const light = color === 0xffe6b4 || color === 0xdebd9c;
  if (part === "roupa") {
    if (id === "red" && LINES.has(color)) {
      // as costuras da mochila são do mesmo marrom do contorno do braço
      if (around(at).some((next) => BAG.has(cell[next]!)) && !beside(at).some((next) => cell[next] === 0xffe6b4 || cell[next] === 0xdebd9c)) return null;
      return same ? undefined : "pele";
    }
    if (same || SKIN.includes(color)) return undefined;
    if (id === "banho") return "calca";
    if (isHip(frame, x, y)) return CLOTHES[id]?.fixas?.includes(color) ? null : "calca";
    if (id === "magico" && (color === 0x4a4a62 || color === 0x7b7b94)) {
      // nos quadros 0 a 2 é a dobra da capa; nos outros, o colete fica entre a manga e a gravata
      const vest = frame === 3 ? x >= 13 && x <= 33 && y >= 45 : frame === 4 && x >= 14 && x <= 34 && y >= 51;
      return vest && !beside(at).some((next) => cell[next] === 0x9c7bcd || cell[next] === 0xcd6a41) ? "camisa" : null;
    }
    // as linhas dos dedos da luva
    if (id === "rocket" && !GLOVE.has(color) && around(at).filter((next) => GLOVE.has(cell[next]!)).length >= 4) return null;
    return CLOTHES[id]?.fixas?.includes(color) ? null : "camisa";
  }
  if (part === "cabelo") {
    if (id === "red") {
      const [left, top] = HEAD[frame]!;
      // a mão erguida dos quadros 2 e 3 fica na altura da cabeça, com a mesma cor de contorno
      if (same) return LINES.has(color) && y - top <= 26 && x - left >= 16 && x - left <= 56 ? "cabelo" : undefined;
      // as mechas claras são o brilho do cabelo
      if (light) return y - top <= 23 ? "cabelo" : "pele";
      return LINES.has(color) && isFace(frame, x, y) ? "pele" : undefined;
    }
    if (same) return undefined;
    // a sombra das pontas da faixa, fora da cabeça
    if (id === "lutador" && color === 0x6a5a52 && redBackCell(frame)[at]! < 0 && beside(at).some((next) => cell[next] === 0xc54141 || cell[next] === 0xff625a)) return null;
    return SKIN.includes(color) ? "pele" : undefined;
  }
  if (part === "chapeu") {
    if (light) return same ? undefined : "pele";
    if (id === "red" && LINES.has(color) && around(at).some((next) => cell[next]! > 0 && !SKIN.includes(cell[next]!))) return null;
  }
  return undefined;
}

let models: ReturnType<typeof photoModel>[] | undefined;
/** O motor de cada quadro (criados no primeiro uso, como o da foto de frente). */
export function redBackModels() {
  return (models ??= Array.from({ length: RED_BACK_SHEET.frames }, (_, frame) =>
    photoModel({
      pieces: RED_PIECES,
      colors: RED_COLORS,
      look: DEFAULT_RED_LOOK,
      cell: (part, column) => redBackCell(frame, part, RED_PIECES[part][column - 1]!.id),
      og: () => cropCell(GAME_FILE, 0, frame * SIZE, AREA),
      skin: new Set(SKIN),
      eyes: { colors: new Set([0x8b624a, 0x5a4129]), box: EYES[frame]!, corpo: 0x8b624a },
      mains: (part, id) => redModel().pieceAnchors(part, id),
      legs: [0, SIZE - 1],
      clothes: CLOTHES,
      shoes: {},
      hairs: { ...HAIRS, ...Object.fromEntries(Object.entries(SWINGING).map(([id, { ate, com }]) => [id, { ...HAIRS[id], solta: { ate: ate + HEAD[frame]![0], com } }])) },
      dot: (...args) => dotOf(frame, ...args),
      adjusts: {},
      shoesOver: new Set(),
      hairOver: true,
      hatCovers: true,
      closeGaps: true,
      fits: { neck: NECK[frame]! + 1, head: ["cabelo", "chapeu"], body: ["roupa", "cabelo"], collar: new Set([0xc5c5de, 0xeeeeff, 0x39397b]) },
    }),
  ));
}

const strips = new Map<string, RgbaImage>();
/** A folha do Red de costas (64×320, um quadro embaixo do outro) com o visual; o sapato não muda nada. */
export function redBackStrip(look: RedLook): RgbaImage {
  const worn: RedLook = { ...look, sapato: DEFAULT_RED_LOOK.sapato, cores: { ...look.cores, sapato: DEFAULT_RED_LOOK.cores.sapato } };
  const code = encodeRedLook(worn);
  let strip = strips.get(code);
  if (!strip) {
    if (isDefaultRedLook(worn)) {
      const buffer = readFileSync(paths.resolve(GAME_FILE));
      const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
      strip = { width: png.width, height: png.height, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
    } else {
      const data = new Uint8Array(SIZE * SIZE * 4 * RED_BACK_SHEET.frames);
      redBackModels().forEach((model, frame) => data.set(model.photo(worn, code).data, frame * SIZE * SIZE * 4));
      strip = { width: SIZE, height: SIZE * RED_BACK_SHEET.frames, data };
    }
    strips.set(code, strip);
    if (strips.size > 200) strips.delete(strips.keys().next().value!);
  }
  return strip;
}
