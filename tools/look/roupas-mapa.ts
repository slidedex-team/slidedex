/**
 * Desenha no lugar, na folha do mapa do Red (data/look/red-mapa.png), as linhas das roupas dele (menos a do Red e o
 * Banho), e preenche o chapéu Elegante nas duas folhas (data/look/leaf-mapa.png e red-mapa.png). O resto das folhas
 * não muda. Rodar de novo dá o mesmo arquivo; um acerto feito à mão numa dessas linhas se perde.
 *
 * - Só a roupa do Red tem mochila. Cada outra roupa é o corpo do boneco do jogo que se veste assim (Youngster,
 *   Cooltrainer, Black Belt, Scientist, Rocket, Giovanni e Bill), em todos os passos, com as cores da foto.
 * - Na Bicycle e no surf, que esses bonecos não têm, a roupa é pintada em cima do corpo da base.
 * - O chapéu Elegante é o do Bug Catcher: de costas e de lado a folha só tinha o contorno e a fita dele.
 *
 * Uso: npx tsx tools/look/roupas-mapa.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import UPNG from "upng-js";
import { createImage, encodePng } from "../../src/modules/battle-render/image.js";
import { paths } from "../../src/shared/paths.js";
import { RED_PIECES } from "../../src/modules/look/catalog.js";
import { MAP_FRAMES, MAP_ROWS, mapRows, type MapCell } from "../../src/modules/look/overworld.js";

const SIZE = 32;
const PIXELS = SIZE * SIZE;
const BASE_ROW = 1;
const BACKGROUND = 0xe7ffdf;
const LEAF = "data/look/leaf-mapa.png";
const RED = "data/look/red-mapa.png";

function load(file: string) {
  const buffer = readFileSync(paths.resolve(file));
  const png = UPNG.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
  return { width: png.width, height: png.height, data: new Uint8Array(UPNG.toRGBA8(png)[0]!) };
}
type Sheet = ReturnType<typeof load>;

function read(sheet: Sheet, x0: number, y0: number, width: number, dx = 0): MapCell {
  const cell = new Int32Array(PIXELS).fill(-1);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < width; x++) {
      const i = ((y0 + y) * sheet.width + x0 + x) * 4;
      const color = (sheet.data[i]! << 16) | (sheet.data[i + 1]! << 8) | sheet.data[i + 2]!;
      if (sheet.data[i + 3] && color !== BACKGROUND) cell[y * SIZE + x + dx] = color;
    }
  return cell;
}
const cellOf = (sheet: Sheet, row: number, frame: number) => read(sheet, frame * SIZE, row * SIZE, SIZE);
function write(sheet: Sheet, row: number, frame: number, cell: MapCell): void {
  cell.forEach((color, at) => {
    const i = ((row * SIZE + Math.floor(at / SIZE)) * sheet.width + frame * SIZE + (at % SIZE)) * 4;
    const shown = color < 0 ? BACKGROUND : color;
    sheet.data.set([(shown >> 16) & 0xff, (shown >> 8) & 0xff, shown & 0xff, 0xff], i);
  });
}

const npcs = new Map<string, Sheet>();
/** O quadro n de um boneco do jogo (16×32), no meio de um quadro de 32×32. */
function npcFrame(name: string, index: number): MapCell {
  let sheet = npcs.get(name);
  if (!sheet) npcs.set(name, (sheet = load("assets/overworld/objects/" + name + ".png")));
  return read(sheet, index * 16, 0, 16, 8);
}

/** As cores de uma roupa: a principal, a clara e a escura da camisa e da calça (as da foto), e os enfeites. */
interface Shades {
  main: number;
  light: number;
  dark: number;
}
interface Outfit {
  npc: string;
  /** O que cada cor do boneco do jogo vira. */
  cores: Record<number, number>;
  camisa: Shades;
  calca: Shades;
  /** Manga comprida (na Bicycle e no surf, o braço inteiro é da roupa) e calça curta. */
  manga?: boolean;
  curta?: boolean;
  /** O peito de frente: as 4 colunas do meio nas 3 linhas abaixo do queixo ("." fica como está). */
  peito?: [string, string, string];
  enfeites?: Record<string, number>;
  /** A capa do Mágico: o lado de fora e a dobra. */
  capa?: { main: number; dark: number };
}

const WHITE: Shades = { main: 0xffffff, light: 0xffffff, dark: 0xb4bdc5 };
const BILL = (camisa: Shades, calca: Shades, middle = camisa.dark) => ({ 0xa48bee: camisa.main, 0x6a52bd: middle, 0x413962: camisa.dark, 0x836200: calca.main, 0xd5ac20: calca.light, 0x4a3131: calca.dark });
const JEANS: Shades = { main: 0x316a8b, light: 0x528bb4, dark: 0x182952 };
const BROCK: [Shades, Shades] = [{ main: 0x4a4a52, light: 0x7b8383, dark: 0x2c2c33 }, { main: 0x7b9c62, light: 0xacc58b, dark: 0x5a734a }];
const RIVAL: [Shades, Shades] = [{ main: 0x314152, light: 0x6a7b83, dark: 0x1e2935 }, { main: 0x9c6aac, light: 0xcd8bff, dark: 0x735283 }];

const OUTFITS: Record<string, Outfit> = {
  jovem: {
    npc: "youngster",
    camisa: { main: 0x317b9c, light: 0x62a4de, dark: 0x295a83 },
    calca: { main: 0xf6cd7b, light: 0xf6cd7b, dark: 0xb4945a },
    cores: { 0xa48bee: 0x317b9c, 0x6a52bd: 0x317b9c, 0x413962: 0x295a83, 0x836200: 0xf6cd7b, 0x4a3131: 0xb4945a },
    curta: true,
    peito: ["....", "WWWW", "LLLL"],
    enfeites: { W: 0xeeeeff, L: 0x62a4de },
  },
  descolado: {
    npc: "cooltrainer_m",
    camisa: { main: 0xcd3952, light: 0xee8362, dark: 0xac2039 },
    calca: { main: 0xcd3952, light: 0xee8362, dark: 0xac2039 },
    cores: { 0xee7341: 0xcd3952, 0xac4139: 0xcd3952, 0x413962: 0xac2039, 0x4a3131: 0x6a1828, 0x6a52bd: 0xac2039 },
    manga: true,
    peito: ["..W.", "..W.", "..W."],
    enfeites: { W: 0xeeeeff },
  },
  lutador: {
    npc: "black_belt",
    camisa: { main: 0xcdbdbd, light: 0xf6e6e6, dark: 0x94837b },
    calca: { main: 0xcdbdbd, light: 0xf6e6e6, dark: 0x94837b },
    cores: { 0xffffff: 0xcdbdbd, 0xc5c5d5: 0x94837b, 0x8b8b94: 0x94837b, 0x4a4a5a: 0x6a5a52 },
    peito: ["....", "....", "...."],
  },
  magico: {
    npc: "scientist",
    camisa: { main: 0x4a4a62, light: 0x7b7b94, dark: 0x30303f },
    calca: { main: 0x6a5aa4, light: 0x6a5aa4, dark: 0x463b70 },
    cores: { 0xffffff: 0x4a4a62, 0xc5c5d5: 0x4a4a62, 0x8b8b94: 0x4a4a62, 0x4a4a5a: 0x30303f, 0x7b7341: 0x4a4a62 },
    manga: true,
    peito: [".TT.", ".WW.", "...."],
    enfeites: { T: 0x9c7bcd, W: 0xbdc5cd },
    capa: { main: 0x9c7bcd, dark: 0x7b62b4 },
  },
  cientista: {
    npc: "scientist",
    camisa: { main: 0xffffff, light: 0xffffff, dark: 0xb4bdc5 },
    calca: { main: 0x5a628b, light: 0x838bac, dark: 0x394162 },
    cores: { 0xffffff: 0xffffff, 0xc5c5d5: 0xd5ded5, 0x8b8b94: 0xb4bdc5, 0x4a4a5a: 0x838b94, 0x7b7341: 0xac7bac },
    manga: true,
    peito: [".TT.", ".TT.", ".tt."],
    enfeites: { T: 0xe6acde, t: 0xac7bac },
  },
  casual: { npc: "bill", camisa: WHITE, calca: JEANS, cores: { ...BILL(WHITE, JEANS, 0xd5ded5), 0x413962: 0x838b94 } },
  rocket: {
    npc: "rocket_m",
    camisa: { main: 0x39394a, light: 0x52526a, dark: 0x23232e },
    calca: { main: 0x52526a, light: 0x7b7b94, dark: 0x39394a },
    cores: { 0x4a4a5a: 0x39394a, 0x8b8b94: 0x39394a, 0x393918: 0x23232e, 0xe66a4a: 0xf66a62, 0x943929: 0xd5625a, 0x521000: 0xd5625a, 0xc5c5d5: 0xb4b4c5, 0xffffff: 0xcdcdde },
    manga: true,
    peito: ["RrrR", "RRRr", "R..R"],
    enfeites: { R: 0xf66a62, r: 0xd5625a },
  },
  brock: { npc: "bill", camisa: BROCK[0], calca: BROCK[1], cores: BILL(...BROCK, BROCK[0].main), peito: ["OOOO", "OooO", "...."], enfeites: { O: 0xe6a452, o: 0xac6a18 } },
  giovanni: {
    npc: "giovanni",
    camisa: { main: 0x4a5252, light: 0x62737b, dark: 0x313939 },
    calca: { main: 0x4a5252, light: 0x62737b, dark: 0x313939 },
    cores: { 0x8b8b94: 0x4a5252, 0x4a4a5a: 0x313939, 0x393918: 0x1f2525, 0xffffff: 0xd5d5de, 0xc5c5d5: 0xd5d5de },
    manga: true,
    peito: [".WW.", ".WW.", "H..."],
    enfeites: { W: 0xd5d5de, H: 0xa45273 },
  },
  rival: { npc: "bill", camisa: RIVAL[0], calca: RIVAL[1], cores: BILL(...RIVAL), peito: ["....", "....", "BBBB"], enfeites: { B: 0xc5cdb4 } },
};

const SKIN = new Set([0xffd5b4, 0xf6bd94, 0xde9473, 0xffc594]);
/** O contorno dos braços e do rosto dos bonecos do jogo. */
const ARM_LINE = 0x7b4141;

/** O pescoço (a primeira linha do corpo) e os pés de cada quadro, pela base da Leaf (a do Red é ela com corpo de menino). */
function lines(leaf: Sheet, frame: number) {
  const base = cellOf(leaf, BASE_ROW, frame);
  const row = (at: number) => Math.floor(at / SIZE);
  return { neck: row(base.findIndex((color, at) => color === 0x413962 && row(at) >= 18)), feet: row(base.findLastIndex((color) => color >= 0)) - 1 };
}

/** A capa, a camisa branca e a calça do Mágico no lugar do jaleco do Scientist: de costas é tudo capa; de lado, as costas. */
function magician(outfit: Outfit, facing: string, x: number, below: boolean, drawn: number): number {
  const { main, dark } = outfit.capa!;
  const fold = drawn === 0xffffff || drawn === 0xc5c5d5 ? main : dark;
  if (facing === "up") return fold;
  if (facing === "left") {
    if (x >= 17) return fold;
    if (below) return outfit.calca.main;
    return x >= 14 ? 0xbdc5cd : outfit.cores[drawn]!;
  }
  if (below) return x >= 13 && x <= 18 ? outfit.calca.main : fold;
  return x >= 13 && x <= 18 ? outfit.cores[drawn]! : 0xbdc5cd;
}

/** A roupa andando: o corpo do boneco do jogo, do ombro até antes dos pés. */
function walking(outfit: Outfit, id: string, leaf: Sheet, base: MapCell, frame: number): MapCell {
  const { index, facing } = MAP_FRAMES[frame]!;
  const { camisa, calca } = outfit;
  const { neck, feet } = lines(leaf, frame);
  const npc = npcFrame(outfit.npc, index);
  const cell = base.slice();
  const shirt = new Set<number>();
  // de frente e de costas, no passo a mão de trás sobe até a altura do queixo
  const top = index >= 3 && facing !== "left" ? neck - 4 : neck - 2;
  for (let at = top * SIZE; at < feet * SIZE; at++) {
    const x = at % SIZE;
    const y = Math.floor(at / SIZE);
    const color = npc[at]!;
    const mapped = outfit.cores[color];
    // acima do ombro só entra a mão levantada, com a luva ou a manga (o contorno preto dali é o da cabeça do outro boneco)
    if (y < neck - 2 && color !== ARM_LINE && !SKIN.has(color) && !((id === "rocket" || id === "giovanni") && mapped !== undefined)) continue;
    // no alto só entram os ombros, em volta da cabeça da base
    if (y < neck && (base[at]! >= 0 || !(mapped !== undefined || color === 0 || color === ARM_LINE || SKIN.has(color)))) continue;
    if (color <= 0 || color === ARM_LINE || SKIN.has(color)) {
      cell[at] = color;
      continue;
    }
    const below = y >= neck + 3;
    cell[at] = mapped === undefined ? outfit.calca.dark : outfit.capa ? magician(outfit, facing, x, below, color) : mapped;
    // o jaleco vai até o joelho e, de frente, é aberto
    if (id === "cientista" && mapped !== undefined && (y === neck + 4 || (facing === "down" && below && (x === 15 || x === 16)))) cell[at] = calca.main;
    // o marrom do Youngster é a barra do short e, da cintura para cima, a dobra da camiseta
    if (id === "jovem" && !below && mapped === calca.dark) cell[at] = camisa.dark;
    // a calça do uniforme Rocket é mais clara que a blusa
    if (id === "rocket" && below && (mapped === camisa.main || mapped === camisa.dark)) cell[at] = mapped === camisa.main ? calca.main : calca.dark;
    if (mapped !== undefined) shirt.add(at);
  }
  if (facing === "down") chest(outfit, cell, neck, (at) => shirt.has(at));
  // a parte laranja do colete do Brock vai até as costas
  if (id === "brock" && facing !== "down") for (const at of shirt) if (Math.floor(at / SIZE) === neck || (facing === "up" && Math.floor(at / SIZE) === neck + 1)) if (at % SIZE >= 13 && at % SIZE <= 18) cell[at] = outfit.enfeites![Math.floor(at / SIZE) === neck ? "O" : "o"]!;
  return cell;
}

function chest(outfit: Outfit, cell: MapCell, top: number, can: (at: number) => boolean): void {
  outfit.peito?.forEach((row, dy) => {
    for (let i = 0; i < 4; i++) {
      const at = (top + dy) * SIZE + 14 + i;
      if (row[i] !== "." && can(at)) cell[at] = outfit.enfeites![row[i]!]!;
    }
  });
}

/** A roupa na Bicycle e no surf, em cima do corpo da base: os braços, o tronco e as pernas de cada quadro. */
function sitting(outfit: Outfit, id: string, base: MapCell, frame: number): MapCell {
  const { kind, facing, name } = MAP_FRAMES[frame]!;
  const cell = base.slice();
  const { camisa, calca, manga, curta, capa } = outfit;
  const put = (x: number, y: number, color: number) => {
    const at = y * SIZE + x;
    if (base[at]! > 0) cell[at] = color;
  };
  const arm = capa ? 0xbdc5cd : camisa.main;
  const back = capa?.main ?? camisa.main;
  const fold = capa?.dark ?? camisa.dark;
  if (kind === "bike" && facing === "down") {
    // o guidão fica na frente do peito: da camisa só se vê a manga
    for (const x of [11, 12, 19, 20]) put(x, 23, arm);
  } else if (kind === "bike" && facing === "up") {
    for (let y = 22; y <= 24; y++) for (let x = 12; x <= 19; x++) if (SKIN.has(base[y * SIZE + x]!) || base[y * SIZE + x] === ARM_LINE) put(x, y, x === 12 || x === 19 ? (y === 24 ? fold : arm) : x === 13 || x === 18 ? fold : back);
    if (id === "brock") for (let x = 14; x <= 17; x++) put(x, 23, outfit.enfeites!.O!);
  } else if (kind === "bike") {
    // de lado: o braço vai até o guidão, na frente do tronco
    const dx = name === "bike7" ? -1 : 0;
    for (let y = 22; y <= 24; y++)
      for (let x = 12 + dx; x <= 20; x++) {
        const color = base[y * SIZE + x]!;
        if (!SKIN.has(color) && color !== ARM_LINE) continue;
        const next = base[y * SIZE + x + 1]!;
        if (y > 22 && x < 15 + dx) {
          if (manga ? x > 12 + dx || y === 23 : x === 14 + dx && y === 23) put(x, y, arm);
        } else put(x, y, next <= 0 ? fold : y === 22 && x === 15 + dx ? camisa.dark : capa && x >= 17 + dx ? back : camisa.main);
      }
    if (id === "brock") for (let x = 16; x <= 17; x++) put(x + dx, 22, outfit.enfeites!.O!);
    for (let y = 25; y <= 26; y++) for (let x = 14; x <= 19; x++) if (SKIN.has(base[y * SIZE + x]!) || base[y * SIZE + x] === 0xc8c8dc || base[y * SIZE + x] === 0xf6f6ff) if (!(curta && y === 26 && SKIN.has(base[y * SIZE + x]!))) put(x, y, x === 16 + dx ? calca.dark : calca.main);
  } else if (facing === "left") {
    for (const [x, y] of [[13, 24], [14, 24], [15, 24], [12, 25], [13, 25], [13, 26], [14, 26]] as const) put(x, y, x === 13 && y === 24 ? camisa.dark : camisa.main);
    for (const [x, y] of [[15, 25], [16, 25]] as const) put(x, y, arm);
    if (manga) for (const [x, y] of [[16, 26], [17, 26]] as const) put(x, y, arm);
    if (capa) for (const [x, y] of [[15, 24], [16, 25], [17, 26]] as const) put(x, y, x === 17 ? fold : back);
    if (id === "brock") put(14, 24, outfit.enfeites!.O!);
    for (let x = 12; x <= 14; x++) put(x, 27, calca.main);
    for (let x = curta ? 14 : 13; x <= 16; x++) put(x, 28, x === 16 ? calca.dark : calca.main);
  } else {
    const up = facing === "up";
    for (let x = 12; x <= 19; x++) if (base[24 * SIZE + x]! > 0) put(x, 24, x === 12 || x === 19 ? (up ? fold : camisa.dark) : up ? back : camisa.main);
    for (let y = 25; y <= 26; y++) for (let x = 12; x <= 19; x++) put(x, y, x === 12 || x === 19 ? (up ? fold : camisa.dark) : up ? back : camisa.main);
    for (const [x, y] of manga ? [[10, 24], [10, 25], [11, 25]] : [[11, 25]]) {
      put(x!, y!, arm);
      put(31 - x!, y!, arm);
    }
    for (let x = 11; x <= 20; x++) if (!(curta && !up && (x === 14 || x === 17))) put(x, 27, x === 11 || x === 20 ? calca.dark : calca.main);
    if (up && capa) for (let x = 12; x <= 19; x++) put(x, 27, x === 12 || x === 19 ? fold : back);
    if (!up) chest(outfit, cell, 24, (at) => base[at]! > 0 && Math.floor(at / SIZE) >= 25);
    else if (id === "brock") for (let x = 13; x <= 18; x++) put(x, 25, outfit.enfeites!.O!);
  }
  return cell;
}

/** O chapéu Elegante inteiro (as 8 linhas de cima, até a aba), no lugar do contorno que a folha tem. */
function strawHat(sheet: Sheet, row: number, front: MapCell, frame: number): void {
  if (MAP_FRAMES[frame]!.facing === "down") return;
  const cell = cellOf(sheet, row, frame);
  const top = (drawn: MapCell) => drawn.findIndex((color) => color >= 0);
  const shift = top(cell) - top(front);
  const from = Math.floor(top(front) / SIZE);
  for (let at = from * SIZE; at < (from + 8) * SIZE; at++) if (front[at]! >= 0) cell[at + shift] = front[at]!;
  write(sheet, row, frame, cell);
}

const leaf = load(LEAF);
const red = load(RED);
const rowsRed = mapRows(RED_PIECES);
for (const [id, outfit] of Object.entries(OUTFITS)) {
  const row = 2 + rowsRed.findIndex((entry) => entry.part === "roupa" && entry.id === id);
  MAP_FRAMES.forEach(({ kind }, frame) => {
    const base = cellOf(red, BASE_ROW, frame);
    write(red, row, frame, kind === "andar" || kind === "correr" ? walking(outfit, id, leaf, base, frame) : sitting(outfit, id, base, frame));
  });
}
for (const [sheet, rows] of [[leaf, MAP_ROWS], [red, rowsRed]] as const) {
  const row = 2 + rows.findIndex((entry) => entry.part === "chapeu" && entry.id === "elegante");
  const front = cellOf(sheet, row, 0);
  MAP_FRAMES.forEach((_, frame) => strawHat(sheet, row, front, frame));
}
for (const [file, sheet] of [[LEAF, leaf], [RED, red]] as const) {
  const image = createImage(sheet.width, sheet.height);
  image.data.set(sheet.data);
  writeFileSync(paths.resolve(file), await encodePng(image));
  console.log(file, sheet.width + "x" + sheet.height);
}
