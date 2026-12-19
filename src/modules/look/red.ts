import { readFileSync } from "node:fs";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { DEFAULT_RED_LOOK, decodeRedLook, encodeRedLook, isDefaultRedLook, RED_COLORS, RED_PIECES, type RedLook } from "./catalog.js";
import { lightness } from "./color.js";
import { mapGraphics, mapModel } from "./overworld.js";
import { ADJUSTS, cropCell, leafBase, photoModel, pieceCell as leafPiece, type Cell } from "./render.js";

/**
 * O Red com o visual escolhido. A foto de frente sai da folha do Red (data/look/red-folha.png, desenhada por um amigo
 * do dono do projeto) com o mesmo motor da Leaf (render.ts): as roupas e os cabelos são da folha, os chapéus são os da
 * Leaf postos na cabeça do Red (1 px mais alto) e o sapato do Red é o da foto do jogo, posto nos pés da base. Com o
 * visual do jogo, a foto é a do jogo, pixel por pixel.
 *
 * O boneco do mapa sai da folha data/look/red-mapa.png (um primeiro rascunho gerado por tools/look/red-mapa.ts, para o
 * amigo melhorar à mão), com o mesmo motor do mapa da Leaf (overworld.ts). Com o visual do jogo, os desenhos do jogo.
 */

export const RED_FRONT = /(trainers\/front\/red|trainer-card\/firered-leafgreen\/trainer-male)\.png$/;
const MAP_SHEET = /overworld\/objects\/red_(normal|bike|surf)\.png$/;
const PHOTO_FILE = "assets/battle/firered-leafgreen/trainers/front/red.png";

/** A folha do Red: a linha das roupas e a dos cabelos, cada desenho com 46 px de largura. */
export const RED_SHEET = {
  file: "data/look/red-folha.png",
  area: { left: 9, width: 46, background: 0xe7ffdf },
  /** Onde começa o quadro de cada roupa (da 3ª em diante a folha anda 1 px a mais) e o de cada cabelo. */
  roupas: [63, 109, 156, 202, 248, 294, 340, 386, 432, 478, 524, 570, 616],
  cabelos: [63, 109, 155, 201, 247, 293, 339],
  rows: { roupa: 14, cabelo: 99 },
  /** Os chapéus da Leaf sobem 1 px na cabeça do Red. */
  hatDy: -1,
  /** O sapato do Red sai da foto do jogo (das linhas 58 em diante, abaixo da barra da calça), 1 px mais alto, no pé da base. */
  shoes: { from: 58, dy: -1 },
} as const;

const decoded = new Map<string, RgbaImage>();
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

function gameCell(): Cell {
  const { data } = original(PHOTO_FILE);
  const cell = new Int32Array(64 * 64).fill(-1);
  for (let at = 0; at < cell.length; at++) if (data[at * 4 + 3]) cell[at] = (data[at * 4]! << 16) | (data[at * 4 + 1]! << 8) | data[at * 4 + 2]!;
  return cell;
}

const redBase = () => cropCell(RED_SHEET.file, RED_SHEET.roupas[0]!, RED_SHEET.rows.roupa, RED_SHEET.area);

/**
 * Os furos de 1 pixel do desenho (um pixel com a cor do fundo cercado pela peça, como no cabelo do Red, junto do olho)
 * ficam com o pixel da base ou, onde a base também é vazia, com o vizinho mais escuro (o contorno).
 */
export function fillHoles(cell: Cell): Cell {
  const base = redBase();
  const holes: number[] = [];
  for (let at = 0; at < cell.length; at++) {
    const x = at % 64;
    if (cell[at]! >= 0 || x === 0 || x === 63 || at < 64 || at >= cell.length - 64) continue;
    if ([at - 1, at + 1, at - 64, at + 64].every((next) => cell[next]! >= 0)) holes.push(at);
  }
  for (const at of holes) {
    const around = [at - 1, at + 1, at - 64, at + 64].map((next) => cell[next]!);
    cell[at] = base[at]! >= 0 ? base[at]! : around.reduce((dark, color) => (lightness(color) < lightness(dark) ? color : dark));
  }
  return cell;
}

/** O quadro de cada peça do Red: a folha (roupas e cabelos), o chapéu da Leaf na cabeça dele e o sapato da foto do jogo. */
function redCell(part: keyof typeof RED_PIECES, column: number): Cell {
  if (part === "roupa") return fillHoles(cropCell(RED_SHEET.file, RED_SHEET.roupas[column - 1]!, RED_SHEET.rows.roupa, RED_SHEET.area));
  if (part === "cabelo") return fillHoles(cropCell(RED_SHEET.file, RED_SHEET.cabelos[column - 1]!, RED_SHEET.rows.cabelo, RED_SHEET.area));
  const cell = redBase();
  if (part === "chapeu" && column > 1) {
    const hat = leafPiece("chapeu", RED_PIECES.chapeu[column - 1]!.id);
    const under = leafBase();
    for (let at = 0; at < hat.length; at++) {
      const y = Math.floor(at / 64) + RED_SHEET.hatDy;
      if (hat[at] !== under[at] && y >= 0) cell[y * 64 + (at % 64)] = hat[at]!;
    }
  }
  if (part === "sapato" && column > 1) {
    const game = gameCell();
    for (let at = RED_SHEET.shoes.from * 64; at < game.length; at++) if (game[at]! >= 0) cell[at + RED_SHEET.shoes.dy * 64] = game[at]!;
  }
  return cell;
}

let model: ReturnType<typeof photoModel> | undefined;
/** O motor da foto com as regras das peças do Red (criado no primeiro uso: render.ts e red.ts se importam). */
export function redModel() {
  return (model ??= photoModel({
    pieces: RED_PIECES,
    colors: RED_COLORS,
    look: DEFAULT_RED_LOOK,
    cell: redCell,
    og: gameCell,
    skin: new Set([0xffe6b4, 0xe6bd9c, 0xcd9473, 0x7b5a52]),
    eyes: { colors: new Set([0x528bb4]), box: { x: [26, 36], y: [17, 20] } },
    legs: [20, 44],
    clothes: {
      red: { cima: [0xc54141, 0xff625a], baixo: [0x7bbdde, 0x528bb4], cintura: 38, principal: 0xc54141, fixas: [0xbd9c5a, 0xffc55a, 0xd5d5de, 0xffffff, 0x7b5a52], fixasEmCima: [0x182952, 0x316a8b] },
      jovem: { cima: [0x317b9c, 0x62a4de, 0x295a83, 0xffffff, 0xd5d5de], baixo: [0xf6cd7b, 0xcdac52, 0xb4945a] },
      descolado: { cintura: 38 },
      lutador: { cintura: 38, fixas: [0x313952] },
      magico: { cima: [0xbdc5cd, 0xffffff], baixo: [0x6a5aa4, 0x9c7bcd], cintura: 38, fixas: [0xcd6a41, 0x6a4a4a, 0x674848, 0x281c1c, 0x6b4b4b] },
      cientista: { cima: [0x838b94, 0xd5ded5, 0xb4bdc5, 0xffffff], baixo: [0x5a628b, 0x394162, 0x838bac, 0x182952], principal: 0xffffff, fixas: [0xac7bac, 0xe6acde] },
      casual: { cima: [0xd5ded5, 0xffffff, 0xb4bdc5, 0x838b94], baixo: [0x316a8b, 0x182952, 0x528bb4, 0x7bbdde], principal: 0xffffff },
      rocket: { cintura: 38, baixo: [0x182952], fixas: [0xa44a41, 0xd5625a, 0xf66a62] },
      banho: { baixo: [0x3173ac, 0x62a4de, 0xffffff], pele: [0xffe6b4, 0xe6bd9c, 0xcd9473, 0x7b5a52] },
      brock: { cima: [0x4a4a52, 0x7b8383], baixo: [0x7b9c62, 0xacc58b, 0x5a734a], fixas: [0xe6a452, 0xac6a18] },
      giovanni: { cintura: 38, cima: [0x94a4ac, 0xd5d5de], fixas: [0xa45273] },
      rival: { cima: [0x314152, 0x6a7b83, 0xc5cdb4, 0x838b94], baixo: [0x9c6aac, 0xcd8bff, 0x313939], cintura: 38 },
    },
    shoes: { red: { cores: [0xc54141, 0x182952, 0x316a8b, 0xd5d5de], principal: 0xc54141 } },
    hairs: { red: { cores: [0x7b5a52, 0x6a4a4a], sombra: [] }, raspado: { cores: [0x7b5a52, 0xcd9473], sombra: [] } },
    adjusts: { chapeu: ADJUSTS.chapeu! },
    shoesOver: new Set(),
    tame: true,
  }));
}

/** A foto de frente do Red com o visual (com o visual do jogo, a foto do jogo). */
export function redPhoto(look: RedLook): RgbaImage {
  if (isDefaultRedLook(look)) return original(PHOTO_FILE);
  return redModel().photo(look, encodeRedLook(look));
}

/** O boneco do mapa: a folha data/look/red-mapa.png (gerada por tools/look/red-mapa.ts), com o motor do mapa da Leaf. */
export const RED_MAP_FILE = "data/look/red-mapa.png";
const RED_BAG = new Set([0xbd9c39, 0xffde5a]);
/** O azul-marinho da jaqueta do Red (acima da cintura; embaixo ele é a sombra do jeans) e a camiseta branca por baixo dela. */
const RED_NAVY = 0x39397b;
const RED_SHIRT = new Set([0xb4b4d5, 0xeeeeff]);
/** O contorno das mãos do Red. */
const HAND_LINE = 0x7b4141;

let mapEngine: ReturnType<typeof mapModel> | undefined;
export function redMapModel() {
  return (mapEngine ??= mapModel({
    file: RED_MAP_FILE,
    pieces: RED_PIECES,
    colors: RED_COLORS,
    look: DEFAULT_RED_LOOK,
    photoAnchors: (part, id) => redModel().pieceAnchors(part, id),
    skin: new Set([0xffd5b4, 0xf6bd94, 0xde9473, 0xffc594]),
    skinMain: 0xffd5b4,
    faceLines: new Set([0x7b4141, 0x7b4242]),
    /** A cueca da base. */
    waistColor: 0xc8c8dc,
    /** O contorno das mãos fica; na roupa do Red, a mochila, a camiseta e o azul-marinho da jaqueta também (como na foto). */
    clothes: (id, color, below) => (color === HAND_LINE || (id === "red" && (RED_BAG.has(color) || RED_SHIRT.has(color) || (color === RED_NAVY && !below))) ? null : undefined),
    shoesOver: new Set(),
    graphics: mapGraphics("red"),
    code: (look) => encodeRedLook(look as RedLook),
    tame: true,
  }));
}

/** A tira do boneco do mapa do Red (red_normal, red_bike ou red_surf) com o visual (com o visual do jogo, a do jogo). */
export function redMapStrip(file: string, look: RedLook): RgbaImage | undefined {
  const path = file.replace(/\\/g, "/");
  if (!MAP_SHEET.test(path)) return undefined;
  if (isDefaultRedLook(look)) return original(path);
  return redMapModel().mapStrip(path, look);
}

/** "red.png@código" ou "red_normal.png@código": o Red com o visual. Undefined se não é desenho do Red ou o código não vale. */
export function dressedRed(file: string): RgbaImage | undefined {
  const [base, code] = file.split("@") as [string, string | undefined];
  const look = decodeRedLook(code);
  if (!look) return undefined;
  if (RED_FRONT.test(base.replace(/\\/g, "/"))) return redPhoto(look);
  return redMapStrip(base, look);
}
