import { readFileSync } from "node:fs";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { DEFAULT_RED_LOOK, decodeRedLook, encodeRedLook, isDefaultRedLook, RED_COLORS, RED_PIECES, type ColorPart, type PiecePart, type RedLook } from "./catalog.js";
import { lightness } from "./color.js";
import { MAP_FRAMES, mapGraphics, mapModel, type MapDotRule, type MapSpec } from "./overworld.js";
import { RED_BACK, redBackStrip } from "./redBack.js";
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

/** As roupas do Red que deixam a canela de fora: nelas o sapato tem a meia e o cano, que a barra da calça esconde nas outras. */
const BARE_LEGS = new Set(["nada", "banho", "jovem"]);
/** O sapato do Red com a canela de fora (só no motor da foto: na lista e no código ele é o mesmo sapato). */
const ANKLE_SHOE = "red-canela";
/** A meia e o tênis inteiros, da linha 55 em diante e da coluna 20 à 43 (o ponto apaga o pé da base; o espaço fica como está). */
const ANKLE_ROWS = [
  "   gllhg        ghlhg   ",
  "   ahlha       .ahhha.  ",
  "  adeeda       adeefea. ",
  " adfffea       aeefffea.",
  "aedeeeea       ahhhhhhha",
  "ahhhhha.        aaaaaaa.",
  ".aaaaa.                 ",
];
const ANKLE_INK: Record<string, number> = { ".": -1, a: 0x000000, d: 0x316a8b, e: 0x182952, f: 0xc54141, g: 0x7b5a52, h: 0xd5d5de, l: 0xffffff };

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
  if (part === "sapato" && column > RED_PIECES.sapato.length) {
    ANKLE_ROWS.forEach((line, row) => [...line].forEach((ink, x) => ink !== " " && (cell[(55 + row) * 64 + 20 + x] = ANKLE_INK[ink]!)));
  } else if (part === "sapato" && column > 1) {
    const game = gameCell();
    for (let at = RED_SHEET.shoes.from * 64; at < game.length; at++) if (game[at]! >= 0) cell[at + RED_SHEET.shoes.dy * 64] = game[at]!;
  }
  return cell;
}

/** As cores de pele que a folha tem junto das roupas, onde a base não tem pele. */
const SKIN_EDGE = [0x7b5a52, 0xcd9473, 0xe6bd9c, 0xc59473];

let model: ReturnType<typeof photoModel> | undefined;
/** O motor da foto com as regras das peças do Red (criado no primeiro uso: render.ts e red.ts se importam). */
export function redModel() {
  return (model ??= photoModel({
    pieces: { ...RED_PIECES, sapato: [...RED_PIECES.sapato, { id: ANKLE_SHOE, nome: "Red" }] },
    colors: RED_COLORS,
    look: DEFAULT_RED_LOOK,
    cell: redCell,
    og: gameCell,
    skin: new Set([0xffe6b4, 0xe6bd9c, 0xcd9473, 0x7b5a52]),
    eyes: { colors: new Set([0x528bb4]), box: { x: [26, 36], y: [17, 20] } },
    legs: [20, 44],
    clothes: {
      red: { cima: [0xc54141, 0xff625a], baixo: [0x7bbdde, 0x528bb4], cintura: 38, principal: 0xc54141, fixas: [0xbd9c5a, 0xffc55a, 0xd5d5de, 0xffffff, 0x7b5a52], trechos: [{ y: [0, 37], cores: [0x182952, 0x316a8b], parte: null }], pele: [0xcd9473] },
      // o letreiro branco e a barra da camiseta
      jovem: { cima: [0x317b9c, 0x62a4de, 0x295a83], baixo: [0xf6cd7b, 0xcdac52, 0xb4945a], fixas: [0xffffff, 0xd5d5de], pele: SKIN_EDGE },
      // o zíper e as listras brancas do agasalho
      descolado: { cintura: 38, fixas: [0xdedee6, 0xa4b4bd], pele: SKIN_EDGE },
      // a faixa preta e a bola presa nela
      lutador: { cintura: 38, fixas: [0x313952], pele: SKIN_EDGE, trechos: [{ x: [23, 27], y: [37, 39], cores: [0xff625a, 0xc54141, 0xf6e6e6, 0x5a4131], parte: null }] },
      // só o colete e a calça mudam: ficam a camisa e a luva brancas, a gravata, a gola e a capa
      magico: {
        baixo: [0x6a5aa4, 0x9c7bcd],
        cintura: 38,
        fixas: [0xcd6a41, 0x6a4a4a, 0x674848, 0x281c1c, 0x6b4b4b, 0xbdc5cd, 0xffffff],
        trechos: [
          { x: [0, 27], y: [0, 28], cores: [0x7b7b94, 0x4a4a62], parte: null },
          { x: [0, 63], y: [0, 26], cores: [0x4a4a62], parte: null },
          { x: [38, 63], y: [0, 37], cores: [0x4a4a62], parte: null },
          { x: [0, 63], y: [0, 37], cores: [0x6a5aa4, 0x9c7bcd], parte: null },
          { x: [45, 63], y: [38, 63], cores: [0x4a4a62, 0x6a5aa4, 0x9c7bcd], parte: null },
          { x: [27, 33], y: [38, 39], cores: [0x4a4a62], parte: "camisa" },
        ],
      },
      // o corpo do jaleco (os dois tons do meio) tem a cor escolhida, e a barra branca fica mais clara; ficam a blusa rosa e a camisa branca
      cientista: {
        cima: [0x838b94, 0xd5ded5, 0xb4bdc5, 0xffffff],
        baixo: [0x5a628b, 0x394162, 0x838bac, 0x182952],
        principal: 0xffffff,
        fixas: [0xac7bac, 0xe6acde],
        pele: SKIN_EDGE,
        trechos: [
          { x: [34, 36], y: [37, 38], cores: [0xd5ded5], parte: null },
          { x: [0, 63], y: [0, 36], cores: [0x5a628b, 0x394162], parte: "camisa" },
          { x: [0, 32], y: [37, 49], cores: [0x5a628b, 0x394162], parte: "camisa" },
        ],
        corpo: { camisa: [0xd5ded5, 0xb4bdc5] },
      },
      casual: { cima: [0xd5ded5, 0xffffff, 0xb4bdc5, 0x838b94], baixo: [0x316a8b, 0x182952, 0x528bb4, 0x7bbdde], principal: 0xffffff, pele: SKIN_EDGE, corpo: { camisa: 0xd5ded5 } },
      // o "R", o cinto e as luvas
      rocket: { cintura: 38, baixo: [0x182952], fixas: [0xa44a41, 0xd5625a, 0xf66a62, 0xb4b4c5, 0xcdcdde] },
      banho: { baixo: [0x3173ac, 0x62a4de], pele: [0xffe6b4, 0xe6bd9c, 0xcd9473, 0x7b5a52, 0xffffff] },
      // a parte laranja do colete
      brock: { cima: [0x4a4a52, 0x7b8383], baixo: [0x7b9c62, 0xacc58b, 0x5a734a], fixas: [0xe6a452, 0xac6a18], pele: SKIN_EDGE },
      // a gola e o lenço do bolso
      giovanni: { cintura: 38, fixas: [0xa45273, 0x94a4ac, 0xd5d5de] },
      // o bolso claro e as munhequeiras roxas
      rival: { cima: [0x314152, 0x6a7b83], baixo: [0x9c6aac, 0xcd8bff, 0x313939], cintura: 38, fixas: [0xc5cdb4, 0x838b94], trechos: [{ y: [0, 37], cores: [0x735283], parte: null }] },
    },
    // o sapato é azul-marinho; o detalhe vermelho e a ponta branca ficam
    shoes: { red: { cores: [0x182952, 0x316a8b], principal: 0x182952 }, [ANKLE_SHOE]: { cores: [0x182952, 0x316a8b], principal: 0x182952 } },
    hairs: {
      // as mechas claras na diagonal são o brilho do cabelo; da linha 15 para baixo essa cor é a testa
      red: { cores: [0x7b5a52, 0x6a4a4a], trechos: [{ y: [0, 14], cores: [0xe6bd9c], parte: "cabelo" }], pele: [0xc58b6a, 0xe6bd9c] },
      // a faixa vermelha e o avesso das pontas soltas dela
      lutador: { fixas: [0xc54141, 0xff625a, 0x6a5a52], pele: [0xdeac94, 0xac836a, 0x7b5a52], fora: { x: [39, 63], y: [0, 30] } },
      descolado: { pele: [0x7b5a52] },
      // a faixa roxa
      maluco: { fixas: [0x9c7bcd, 0x6a5aa4, 0x4a4a62] },
      raspado: { cores: [0x7b5a52], iguais: [[29, 9], [30, 9], [31, 9], [32, 9], [33, 9], [34, 9], [35, 9], [28, 10], [36, 10], [27, 11], [37, 11], [27, 12]] },
      jacinto: { pele: [0x7b5a52] },
    },
    adjusts: { chapeu: ADJUSTS.chapeu! },
    shoesOver: new Set(),
    hatCovers: true,
  }));
}

/** A foto de frente do Red com o visual (com o visual do jogo, a foto do jogo). */
export function redPhoto(look: RedLook): RgbaImage {
  if (isDefaultRedLook(look)) return original(PHOTO_FILE);
  return redModel().photo(look.sapato === "red" && BARE_LEGS.has(look.roupa) ? { ...look, sapato: ANKLE_SHOE } : look, encodeRedLook(look));
}

/** O boneco do mapa: a folha data/look/red-mapa.png (gerada por tools/look/red-mapa.ts), com o motor do mapa da Leaf. */
export const RED_MAP_FILE = "data/look/red-mapa.png";
/** As cores do Red do jogo no mapa: a jaqueta, a camiseta, o jeans e o azul-marinho. */
const JACKET = { main: 0xc53939, light: 0xff6a4a, dark: 0x6a2929 };
const SHIRT = { top: 0xb4b4d5, bottom: 0xeeeeff };
const JEANS = 0x73a4c5;
const NAVY = 0x39397b;
/** O contorno da cabeça e do rosto (o das duas folhas do jogo). */
const MALUCO_BAND: ReadonlySet<number> = new Set([0x9c7bcd, 0x6a5aa4, 0x4a4a62]);
const HEAD_LINES: ReadonlySet<number> = new Set([0x7b4141, 0x7b4242]);
/** A pele no mapa. */
const MAP_SKIN: ReadonlySet<number> = new Set([0xffd5b4, 0xf6bd94, 0xde9473, 0xffc594]);
/** A cueca da base (a cor da cintura e a borda escura) e o branco que brilha na careca. */
const BRIEFS = { main: 0xc8c8dc, edge: 0x6a6a7b, light: 0xf6f6ff };
const SHINE = 0xffffff;
/** O calção no mapa: tem a cor escolhida, e a borda escura da cueca é a sombra dele. */
const TRUNKS = { main: 0x3173ac, shade: 0x24557f };
/** O Raspado no mapa: o que cada tom da folha vale perto da cor da foto (o cabelo, a sombra e o brilho; o contorno já é o dela). */
const SHAVED: Record<number, number> = { 0x9c7b6a: 0x7b5a52, 0x725e59: 0x6a4a42, 0xb0907e: 0x8e6b61 };
/** A linha da base e a da roupa do Red na folha do mapa, e o lado de cada quadro. */
const BASE_ROW = 1;
const RED_ROW = 2;
const MAP_SIZE = 32;

/**
 * As cores de cada roupa na folha do mapa (as da foto; tools/look/roupas-mapa.ts), da camisa e da calça. Uma cor que
 * está nas duas é da calça da cintura para baixo; as que não estão em nenhuma são os enfeites, que não mudam. Só a
 * roupa do Red (o desenho do jogo, clothesDot) tem mochila.
 */
const CLOTHES: Record<string, { camisa: number[]; calca: number[] }> = {
  jovem: { camisa: [0x317b9c, 0x62a4de, 0x295a83], calca: [0xf6cd7b, 0xb4945a] },
  descolado: { camisa: [0xcd3952, 0xac2039, 0x6a1828], calca: [0xcd3952, 0xac2039, 0x6a1828] },
  lutador: { camisa: [0xcdbdbd, 0x94837b, 0x6a5a52], calca: [0xcdbdbd, 0x94837b, 0x6a5a52] },
  magico: { camisa: [0x4a4a62, 0x30303f], calca: [0x6a5aa4, 0x463b70] },
  cientista: { camisa: [0xffffff, 0xd5ded5, 0xb4bdc5, 0x838b94], calca: [0x5a628b, 0x394162] },
  casual: { camisa: [0xffffff, 0xd5ded5, 0xb4bdc5, 0x838b94], calca: [0x316a8b, 0x528bb4, 0x182952] },
  rocket: { camisa: [0x39394a, 0x23232e], calca: [0x52526a, 0x39394a] },
  brock: { camisa: [0x4a4a52, 0x2c2c33], calca: [0x7b9c62, 0xacc58b, 0x5a734a] },
  giovanni: { camisa: [0x4a5252, 0x313939, 0x1f2525], calca: [0x4a5252, 0x313939, 0x1f2525] },
  rival: { camisa: [0x314152, 0x1e2935], calca: [0x9c6aac, 0xcd8bff, 0x735283] },
};

/** O pé no pedal (Bicycle) e na frente do corpo (surf), que na folha está na linha das roupas: quadro/coluna/linha. */
const FEET = new Set(["bike2/14/28", "bike2/15/28", "bike2/16/28", "bike3/11/26", "bike3/12/26", "bike4/16/26", "bike4/17/26", "bike5/11/25", "bike6/17/25", "bike7/14/29", "bike7/15/29", "bike7/16/29", "bike8/13/27", "bike8/14/28", "bike8/15/28", "surf2/11/26", "surf2/11/27", "surf2/12/27"]);
const wearsShoes = (look: { sapato: string }) => look.sapato === "red";
const barefoot = (look: { sapato: string }) => !wearsShoes(look);
const wearsRed = (look: { roupa: string }) => look.roupa === "red";

/** A mesma tinta nas duas folhas do jogo (a Bicycle da base é a da Leaf, com uma unidade de diferença em cada canal). */
const sameInk = (a: number, b: number) => b >= 0 && [16, 8, 0].every((shift) => Math.abs(((a >> shift) & 0xff) - ((b >> shift) & 0xff)) <= 2);

const waists = new Map<number, number>();
/** A linha mais alta da cueca da base no quadro. */
function waistOf(frame: number): number {
  let row = waists.get(frame);
  if (row === undefined) {
    const index = redMapModel().cell(BASE_ROW, frame).indexOf(BRIEFS.main);
    waists.set(frame, (row = index < 0 ? MAP_SIZE : Math.floor(index / MAP_SIZE)));
  }
  return row;
}

/** A linha dos pés no quadro, onde a roupa acaba. */
const footTop = (frame: number) => Math.floor(redMapModel().cell(BASE_ROW, frame).findLastIndex((color) => color >= 0) / MAP_SIZE) - 1;

/** O pé no pedal e na frente do corpo, que com o sapato tem a cor dele. */
function footDot(frame: number, at: number): MapDotRule | undefined {
  if (!FEET.has(MAP_FRAMES[frame]!.name + "/" + (at % MAP_SIZE) + "/" + Math.floor(at / MAP_SIZE))) return undefined;
  const color = redMapModel().cell(RED_ROW, frame)[at]!;
  return color > 0 && color !== redMapModel().cell(BASE_ROW, frame)[at] ? { group: color === NAVY ? "sapato" : null, color, when: wearsShoes } : undefined;
}

/** Um pixel das outras roupas: a parte da cor dele. */
function dressDot(id: string, frame: number, at: number, color: number): MapDotRule | undefined {
  if (MAP_SKIN.has(color)) return undefined;
  const { camisa, calca } = CLOTHES[id]!;
  const { kind, facing } = MAP_FRAMES[frame]!;
  // de frente no surf, a cueca da base começa uma linha acima da calça
  const legs = Math.floor(at / MAP_SIZE) >= waistOf(frame) + (kind === "surf" && facing === "down" ? 1 : 0);
  if (calca.includes(color) && (legs || !camisa.includes(color))) return { group: "calca" };
  return { group: camisa.includes(color) ? "camisa" : null };
}

/** Um pixel da roupa do Red no mapa (o desenho do jogo). */
function clothesDot(frame: number, at: number): MapDotRule | undefined {
  const { cell } = redMapModel();
  const red = cell(RED_ROW, frame);
  const drawn = red[at]!;
  const under = cell(BASE_ROW, frame)[at]!;
  if (drawn <= 0 || drawn === under || MAP_SKIN.has(drawn)) return undefined;
  const { kind, facing } = MAP_FRAMES[frame]!;
  const x = at % MAP_SIZE;
  const y = Math.floor(at / MAP_SIZE);
  // a Bicycle (as rodas, o quadro e o guidão) não é roupa
  if (kind === "bike" && (sameInk(drawn, under) || (facing === "left" && (drawn === SHIRT.top || drawn === SHIRT.bottom)))) return { group: null, color: drawn };
  // de lado no surf, o azul-marinho da coluna 16 em diante é a manga
  const leg = drawn === NAVY && y >= waistOf(frame) && !(kind === "surf" && facing === "left" && x >= 16);
  // onde só a sombra da calça aparece (de costas, andando), ela é que tem a cor escolhida
  if (leg && !red.includes(JEANS)) return { group: "calca", as: JEANS };
  if (drawn === JEANS || leg) return { group: "calca" };
  // de lado, da jaqueta quase só se vê a parte escura
  if (drawn === JACKET.dark && facing === "left") return { group: "camisa", as: JACKET.main };
  if (drawn === JACKET.main || drawn === JACKET.light || drawn === JACKET.dark) return { group: "camisa" };
  return { group: null };
}

/** As regras do Red no mapa, pixel por pixel (o que não está aqui segue as regras do motor). */
function mapDot(part: PiecePart, id: string, frame: number, at: number, color: number, same: boolean): MapDotRule | undefined {
  const foot = part === "roupa" && id !== "banho" ? footDot(frame, at) : undefined;
  if (foot) return foot;
  // no surf de lado, a folha dos pés traz o fundo da mochila
  if (part === "sapato" && color === 0 && !same && MAP_FRAMES[frame]!.name === "surf2" && at % MAP_SIZE >= 17) return { group: null, when: wearsRed };
  if (color <= 0) return undefined;
  if (part === "roupa" && id === "banho") {
    if (same) return color === BRIEFS.edge ? { group: "calca", as: TRUNKS.shade, repaint: true } : undefined;
    return { group: "calca", as: TRUNKS.main, repaint: true };
  }
  if (part === "roupa") {
    if (!same) return id === "red" ? clothesDot(frame, at) : dressDot(id, frame, at, color);
    // descalço, a ponta da cueca que sobra atrás do pé, num passo de lado, é da calça
    if ((color === BRIEFS.main || color === BRIEFS.edge || color === BRIEFS.light) && at >= footTop(frame) * MAP_SIZE) return { group: "calca", color: mapMains("roupa", id)!.calca!, when: barefoot };
    return undefined;
  }
  if (part === "cabelo" && id === "raspado") {
    return same ? undefined : { group: "cabelo", as: SHAVED[color] ?? color, repaint: true };
  }
  // as pontas soltas da faixa do Lutador
  if (part === "cabelo" && id === "lutador" && color === 0x51535a) return { group: null };
  // a faixa roxa do Maluco
  if (part === "cabelo" && id === "maluco" && MALUCO_BAND.has(color)) return { group: null };
  // no Jacinto as duas cores do mapa são quase iguais: a de baixo fica mais escura, como na foto
  if (part === "cabelo" && id === "jacinto" && color === 0x316a8b) return { group: "cabelo", as: 0x24597a };
  if (part === "sapato" && !same && !MAP_SKIN.has(color)) {
    // num passo de costas a folha do jogo mostra ali a barra do jeans, que as outras roupas não têm
    if (color === NAVY || color === JEANS) return { group: "sapato", color: NAVY };
    // no surf, a folha dos pés traz um pedaço da mochila e da jaqueta
    return color === JACKET.main ? { group: null } : { group: null, when: wearsRed };
  }
  return undefined;
}

/** A cor de cada peça no mapa que vira a escolhida: a do meio da peça, não o contorno escuro (que o desenho usa mais). */
function mapMains(part: PiecePart, id: string): Partial<Record<ColorPart, number>> | undefined {
  if (part === "roupa") return id === "red" ? { camisa: JACKET.main, calca: JEANS } : redModel().pieceAnchors(part, id);
  if (part === "sapato") return { sapato: NAVY };
  if (part === "cabelo") return id === "jacinto" ? { cabelo: 0x24729f } : redModel().pieceAnchors(part, id);
  return undefined;
}

const mapRules = (): MapSpec["rules"] => Object.fromEntries((Object.keys(RED_PIECES) as PiecePart[]).map((part) => [part, Object.fromEntries(RED_PIECES[part].map((piece) => [piece.id, { principal: mapMains(part, piece.id) }]))]));

let mapEngine: ReturnType<typeof mapModel> | undefined;
export function redMapModel() {
  return (mapEngine ??= mapModel({
    file: RED_MAP_FILE,
    pieces: RED_PIECES,
    colors: RED_COLORS,
    look: DEFAULT_RED_LOOK,
    photoAnchors: (part, id) => redModel().pieceAnchors(part, id),
    skin: MAP_SKIN,
    skinMain: 0xffd5b4,
    faceLines: HEAD_LINES,
    /** A cueca da base. */
    waistColor: BRIEFS.main,
    rules: mapRules(),
    dot: mapDot,
    shoesOver: new Set(),
    napes: { red: { shade: 0x3a2e2e, main: 0x6a4a4a } },
    tucked: new Set(["lutador", "descolado", "maluco", "jacinto"]),
    graphics: mapGraphics("red"),
    code: (look) => encodeRedLook(look as RedLook),
  }));
}

/** A tira do boneco do mapa do Red (red_normal, red_bike ou red_surf) com o visual (com o visual do jogo, a do jogo). */
export function redMapStrip(file: string, look: RedLook): RgbaImage | undefined {
  const path = file.replace(/\\/g, "/");
  if (!MAP_SHEET.test(path)) return undefined;
  if (isDefaultRedLook(look)) return original(path);
  return redMapModel().mapStrip(path, look);
}

/** "red.png@código", "red-back.png@código" ou "red_normal.png@código": o Red com o visual. Undefined se não é desenho do Red ou o código não vale. */
export function dressedRed(file: string): RgbaImage | undefined {
  const [base, code] = file.split("@") as [string, string | undefined];
  const look = decodeRedLook(code);
  if (!look) return undefined;
  const path = base.replace(/\\/g, "/");
  if (RED_FRONT.test(path)) return redPhoto(look);
  if (RED_BACK.test(path)) return redBackStrip(look);
  return redMapStrip(base, look);
}
