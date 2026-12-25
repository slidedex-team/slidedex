/**
 * Acertos pequenos, no lugar, nas folhas do boneco do mapa (data/look/leaf-mapa.png e red-mapa.png): pixels que
 * ficaram com a cor errada nos quadros que não são o de frente (o de frente da Leaf é a folha do amigo e não muda).
 * Rodar de novo dá o mesmo arquivo.
 *
 * - Bicycle de frente, no Red: o guidão aparece, como na folha do jogo e na da Leaf.
 * - Chapéu da Leaf: de lado, a aba de trás tem o contorno azul do chapéu, no lugar do preto do cabelo dela.
 * - Moça, Misty e Lorelei: o braço é de pele em todos os lados, não do marrom do contorno.
 * - Sabrina: a luva aparece em todos os quadros.
 * - Tênis da Leaf: o pé que fica atrás no passo de lado tem a cor do tênis, não a da sombra dele.
 * - Cabelo Moça: o laço de trás é azul, como na foto.
 * - Cabelo Maluco: a faixa roxa e as mechas em pé da foto (a folha tinha um cabelo curto qualquer).
 * - Cabelo Raspado: a linha do cabelo na altura da testa dos outros bonecos do jogo, a costeleta e a nuca.
 * - Cabelo Erika: de costas, a ponta do cabelo tem a cor dele por dentro do contorno, sem o ponto de pele no meio.
 *
 * Uso: npx tsx tools/look/acertos-mapa.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import UPNG from "upng-js";
import { createImage, encodePng } from "../../src/modules/battle-render/image.js";
import { paths } from "../../src/shared/paths.js";
import { PIECES, RED_PIECES } from "../../src/modules/look/catalog.js";
import { MAP_FRAMES, mapRows } from "../../src/modules/look/overworld.js";

const SIZE = 32;
const BACKGROUND = 0xe7ffdf;
const SKIN = new Set([0xffd5b4, 0xf6bd94, 0xde9473, 0xffc594]);

class Sheet {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  constructor(readonly file: string) {
    const buffer = readFileSync(paths.resolve(file));
    const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
    this.width = png.width;
    this.height = png.height;
    this.data = new Uint8Array(UPNG.toRGBA8(png)[0]!);
  }
  get(row: number, frame: number, x: number, y: number): number {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return -1;
    const i = ((row * SIZE + y) * this.width + frame * SIZE + x) * 4;
    const color = (this.data[i]! << 16) | (this.data[i + 1]! << 8) | this.data[i + 2]!;
    return this.data[i + 3] && color !== BACKGROUND ? color : -1;
  }
  set(row: number, frame: number, x: number, y: number, color: number): void {
    const shown = color < 0 ? BACKGROUND : color;
    this.data.set([(shown >> 16) & 0xff, (shown >> 8) & 0xff, shown & 0xff, 0xff], ((row * SIZE + y) * this.width + frame * SIZE + x) * 4);
  }
  async save(): Promise<void> {
    const image = createImage(this.width, this.height);
    image.data.set(this.data);
    writeFileSync(paths.resolve(this.file), await encodePng(image));
  }
}

const each = (run: (x: number, y: number) => void) => {
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) run(x, y);
};
const frameOf = (name: string) => MAP_FRAMES.findIndex((frame) => frame.name === name);
const leaf = new Sheet("data/look/leaf-mapa.png");
const red = new Sheet("data/look/red-mapa.png");
const leafRow = (part: string, id: string) => 2 + mapRows(PIECES).findIndex((row) => row.part === part && row.id === id);
const redRow = (part: string, id: string) => 2 + mapRows(RED_PIECES).findIndex((row) => row.part === part && row.id === id);

// o guidão (as mãos ficam por fora dele): os mesmos pixels nas duas folhas do jogo
const BAR = new Set([0x3a3a7b, 0xb5b5d6]);
for (const name of ["bike0", "bike3", "bike4"]) {
  const frame = frameOf(name);
  each((x, y) => {
    const color = leaf.get(0, frame, x, y);
    if (y !== 24 || !BAR.has(color)) return;
    for (let row = 1; row < red.height / SIZE; row++) if (row !== redRow("roupa", "red")) red.set(row, frame, x, y, color);
  });
}

// o chapéu da Leaf: o preto só era o contorno do cabelo dela
const HAT_LINE = 0x39397b;
for (const [sheet, row] of [[leaf, leafRow("chapeu", "leaf")], [red, redRow("chapeu", "leaf")]] as const)
  MAP_FRAMES.forEach(({ name, facing }, frame) => {
    if (name === "andar0") return;
    each((x, y) => {
      const under = sheet.get(1, frame, x, y);
      if (sheet.get(row, frame, x, y) === 0 && under !== 0) sheet.set(row, frame, x, y, facing === "left" ? HAT_LINE : under);
    });
    // no surf e na corrida de lado, a folha nem tinha o contorno de trás
    if (facing === "left") each((x, y) => void (sheet.get(row, frame, x, y) === 0xb4b4d5 && sheet.get(row, frame, x + 1, y) < 0 && sheet.set(row, frame, x + 1, y, HAT_LINE)));
  });

// o contorno do ombro fica de frente e de costas, como na folha do amigo; o resto do braço é pele
for (const [id, line, shoulder] of [["moca", 0x7b4141, 24], ["misty", 0x7b4141, 24], ["lorelei", 0x943929, 25]] as const)
  MAP_FRAMES.forEach(({ name, index, facing }, frame) => {
    if (name === "andar0") return;
    const row = leafRow("roupa", id);
    each((x, y) => {
      const under = leaf.get(1, frame, x, y);
      if (leaf.get(row, frame, x, y) !== line || !SKIN.has(under)) return;
      if (index < 2 && facing !== "left" && y === shoulder && (x === 12 || x === 19)) return;
      leaf.set(row, frame, x, y, under);
    });
  });

// as mãos da Sabrina em cada quadro (a corrida tem os passos da caminhada)
const GLOVE = 0xffde4a;
const HANDS: Record<string, [number, number][]> = {
  correr0: [[11, 25], [11, 26], [20, 25], [20, 26]],
  andar1: [[11, 25], [11, 26], [20, 25], [20, 26]],
  andar2: [[15, 27], [16, 27]],
  andar3: [[10, 24], [10, 25], [19, 27], [20, 27]],
  andar4: [[21, 24], [21, 25], [12, 27], [11, 27]],
  andar5: [[11, 24], [11, 25], [19, 27], [20, 27]],
  andar6: [[20, 24], [20, 25], [12, 27], [11, 27]],
  andar7: [[11, 27], [12, 27]],
  andar8: [[15, 28], [16, 28]],
  bike0: [[11, 24], [12, 24], [19, 24], [20, 24]],
  bike1: [[10, 22], [21, 22]],
  bike2: [[12, 23], [12, 24]],
  bike3: [[11, 24], [12, 24], [19, 24], [20, 24]],
  bike4: [[11, 24], [12, 24], [19, 24], [20, 24]],
  bike5: [[10, 22], [21, 22]],
  bike6: [[10, 22], [21, 22]],
  bike7: [[12, 23], [12, 24]],
  bike8: [[12, 23], [12, 24]],
  surf0: [[10, 25], [10, 26], [21, 25], [21, 26]],
  surf1: [[10, 25], [10, 26], [21, 25], [21, 26]],
  surf2: [[15, 27], [16, 27]],
};
for (const [name, hands] of Object.entries(HANDS))
  for (const target of [name, name.replace("andar", "correr")]) {
    const frame = frameOf(target);
    for (const [x, y] of hands) {
      if (SKIN.has(leaf.get(1, frame, x, y))) leaf.set(leafRow("roupa", "sabrina"), frame, x, y, GLOVE);
      else if (target === name) console.warn("a mão da Sabrina não é pele em " + name + " " + x + "," + y);
    }
  }

// o tênis da Leaf no passo de lado e no surf de lado
const SHOE = { shade: 0x7f7f7f, main: 0xb5b5d6 };
for (const [name, dots] of [["andar7", [[17, 29], [18, 29]]], ["correr7", [[17, 29], [18, 29]]], ["surf2", [[14, 27], [14, 28], [15, 28]]]] as const)
  for (const [x, y] of dots) if (leaf.get(leafRow("sapato", "leaf"), frameOf(name), x, y) === SHOE.shade) leaf.set(leafRow("sapato", "leaf"), frameOf(name), x, y, SHOE.main);

// o laço da Lass, que na folha tinha as cores do cabelo: acha a cabeça dela em cada quadro e pinta o laço de azul
const lass = new Sheet("assets/overworld/objects/lass.png");
const BOW: Record<number, number> = { 0xac4139: 0x4068a0, 0xee7341: 0x40a8d0 };
const HAIR: Record<number, number> = { 0x4a3131: 0x4a3131, 0x836200: 0x986038 };
const lassAt = (index: number, x: number, y: number) => {
  if (x < 0 || x >= 16 || y < 0 || y >= SIZE) return -1;
  const i = (y * lass.width + index * 16 + x) * 4;
  return lass.data[i + 3] ? (lass.data[i]! << 16) | (lass.data[i + 1]! << 8) | lass.data[i + 2]! : -1;
};
MAP_FRAMES.forEach(({ facing }, frame) => {
  if (facing === "down") return;
  const row = leafRow("cabelo", "moca");
  const index = facing === "up" ? 1 : 2;
  let best = { score: 0, dx: 0, dy: 0 };
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = 4; dx <= 12; dx++) {
      let score = 0;
      each((x, y) => void (HAIR[lassAt(index, x, y)] !== undefined && leaf.get(row, frame, x + dx, y + dy) === HAIR[lassAt(index, x, y)] && score++));
      if (score > best.score) best = { score, dx, dy };
    }
  each((x, y) => {
    const bow = BOW[lassAt(index, x, y)];
    const at = leaf.get(row, frame, x + best.dx, y + best.dy);
    // abaixo do cabelo a mesma cor é a do sapato da Lass
    if (bow !== undefined && y < 24 && (at === 0xe8b090 || at === 0x986038)) leaf.set(row, frame, x + best.dx, y + best.dy, bow);
  });
});

// o Maluco: G, B e C o verde escuro, o do meio e o claro; P, Q e R a faixa roxa, a sombra e o contorno dela
const MALUCO_INK: Record<string, number> = { G: 0x3e6e22, B: 0x7bb45a, C: 0xa2d882, P: 0x9c7bcd, Q: 0x6a5aa4, R: 0x4a4a62 };
const MALUCO_TOP = 8;
const MALUCO: Record<string, string[]> = {
  down: [
    ".........G...GG.GG......",
    "........GCG.GCCGCCG.....",
    "........GCCGCCBGCBG.....",
    ".......GGCBGCCGCCBG.....",
    ".......GCCBCCBGCBG......",
    ".......GBCBCBGCCBG......",
    ".......GGBCBCBCBGG......",
    ".......RPPPPPPPPR.......",
    "......RPPPPPPPPPQR......",
    "......RQQQQQQQQQQR......",
    "......GB........BG......",
    ".......G........G.......",
  ],
  up: [
    "......GG.GG...G.........",
    ".....GCCGCCG.GCG........",
    ".....GBCGBCCGCCG........",
    ".....GBCCGCCGBCGG.......",
    "......GBCGBCCBCCG.......",
    "......GBCCGBCBCBG.......",
    "......GGBCBCBCBGG.......",
    ".......RPPPPPPPPR.......",
    "......RQPPPPPPPPPR......",
    "......RQQQQQQQQQQR......",
    "......GBBBBBBBBBBG......",
    ".......GBBBBBBBBG.......",
    ".......GBBBBBBBBG.......",
    ".......GGBBBBBBGG.......",
    "........GGGGGGGG........",
  ],
  left: [
    "..........G...GG.GG.....",
    ".........GCG.GCCGCCG....",
    ".........GCCGCCBGCBG....",
    "........GCCBGCCBCCBG....",
    ".......GCCBCCBGCCBG.....",
    ".......GCBCCBGCCBG......",
    ".......GGCBBCBCBGG......",
    ".......RPPPPPPPPPR......",
    "......RPPPPPPPPPQR......",
    "......RQQQQQQQQQQR......",
    "...........GBBBBBG......",
    "............GBBBBG......",
    "............GBBBBG......",
    "..............GBBG......",
    "..............GGG.......",
  ],
};
const firstOf = (sheet: Sheet, frame: number) => {
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (sheet.get(1, frame, x, y) >= 0) return { dx: x - 14, dy: y - 13 };
  throw new Error("quadro vazio");
};
MAP_FRAMES.forEach(({ facing }, frame) => {
  const { dx, dy } = firstOf(red, frame);
  const row = redRow("cabelo", "maluco");
  each((x, y) => red.set(row, frame, x, y, red.get(1, frame, x, y)));
  MALUCO[facing]!.forEach((line, y) => [...line].forEach((ink, x) => void (ink !== "." && red.set(row, frame, x + 4 + dx, y + MALUCO_TOP + dy, MALUCO_INK[ink]!))));
});

// o Raspado: L o contorno, S a sombra, M o cabelo e C o brilho; o que é ponto fica como na base (o rosto, a orelha, a nuca)
const RASPADO_INK: Record<string, number> = { L: 0x4a332e, S: 0x725e59, M: 0x9c7b6a, C: 0xb0907e };
const RASPADO: Record<string, string[]> = {
  down: ["....LLLL....", "..LSMMMMSL..", ".LSMCCCMMSL.", ".LSCCMMMMSL.", "LSMMMMMMMMSL", "LSMMMMMMMMSL", ".S........S.", ".S........S."],
  up: ["....LLLL....", "..LSMMMMSL..", ".LSMMMMMMSL.", ".LSMCCCCMSL.", "LSMMCCCCMMSL", "LSMMMMMMMMSL", ".SMMMMMMMMS.", ".SMMMMMMMMS.", ".SSMMMMMMSS.", "..SS....SS.."],
  left: ["....LLLL....", "..LMMMMMSL..", ".LMCCCMMMSL.", ".LMCCMMMMMSL", "..SMMMMMMMSL", "....SMMMMMSL", "......MMMMSL", "......S..MSL", ".........SS."],
};
MAP_FRAMES.forEach(({ facing }, frame) => {
  const { dx, dy } = firstOf(red, frame);
  const row = redRow("cabelo", "raspado");
  each((x, y) => red.set(row, frame, x, y, red.get(1, frame, x, y)));
  RASPADO[facing]!.forEach((line, y) => [...line].forEach((ink, x) => void (ink !== "." && red.set(row, frame, x + 10 + dx, y + 13 + dy, RASPADO_INK[ink]!))));
});

// a Erika de costas
const ERIKA = { row: 21, lines: ["...........CCCCCC...........", "............CCCC............"], color: 0x413962 };
MAP_FRAMES.forEach(({ facing }, frame) => {
  if (facing !== "up") return;
  const { dx, dy } = firstOf(leaf, frame);
  const row = leafRow("cabelo", "erika");
  ERIKA.lines.forEach((line, y) => [...line].forEach((ink, x) => void (ink === "C" && leaf.set(row, frame, x + 2 + dx, y + ERIKA.row + dy, ERIKA.color))));
  if (leaf.get(row, frame, 15 + dx, 23 + dy) === 0xde9473) leaf.set(row, frame, 15 + dx, 23 + dy, 0);
});

await leaf.save();
await red.save();
