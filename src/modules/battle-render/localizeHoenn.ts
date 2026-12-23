import { blit, cropImage, fillRect, setPixel, type Rgb, type RgbaImage } from "./image.js";

// Os rótulos em inglês desenhados nos gráficos do Emerald, refeitos em português no mesmo lugar e com as mesmas cores.

/** Letras de 3x5 (o N com 4 colunas e o M e o W com 5, para não se confundirem). */
export const LETTERS_3X5: Record<string, string[]> = {
  A: [".#.", "#.#", "###", "#.#", "#.#"],
  B: ["##.", "#.#", "##.", "#.#", "##."],
  C: [".##", "#..", "#..", "#..", ".##"],
  D: ["##.", "#.#", "#.#", "#.#", "##."],
  E: ["###", "#..", "##.", "#..", "###"],
  F: ["###", "#..", "##.", "#..", "#.."],
  G: [".##", "#..", "#.#", "#.#", ".##"],
  H: ["#.#", "#.#", "###", "#.#", "#.#"],
  I: ["#", "#", "#", "#", "#"],
  J: ["..#", "..#", "..#", "#.#", ".#."],
  K: ["#.#", "#.#", "##.", "#.#", "#.#"],
  L: ["#..", "#..", "#..", "#..", "###"],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#"],
  N: ["#..#", "##.#", "#.##", "#..#", "#..#"],
  O: [".#.", "#.#", "#.#", "#.#", ".#."],
  P: ["##.", "#.#", "##.", "#..", "#.."],
  Q: [".#.", "#.#", "#.#", ".#.", "..#"],
  R: ["##.", "#.#", "##.", "#.#", "#.#"],
  S: [".##", "#..", ".#.", "..#", "##."],
  T: ["###", ".#.", ".#.", ".#.", ".#."],
  U: ["#.#", "#.#", "#.#", "#.#", "###"],
  V: ["#.#", "#.#", "#.#", "#.#", ".#."],
  W: ["#...#", "#...#", "#.#.#", "##.##", "#...#"],
  X: ["#.#", "#.#", ".#.", "#.#", "#.#"],
  Z: ["###", "..#", ".#.", "#..", "###"],
  " ": ["..", "..", "..", "..", ".."],
};

const at = (image: RgbaImage, x: number, y: number): Rgb => {
  const i = (y * image.width + x) * 4;
  return [image.data[i]!, image.data[i + 1]!, image.data[i + 2]!];
};

export function wordWidth(letters: Record<string, string[]>, word: string): number {
  return [...word].reduce((sum, letter) => sum + (letters[letter]?.[0]!.length ?? 0) + 1, -1);
}

/** Escreve uma palavra com letras de bitmap: uma cor por linha e, se houver, o contorno em volta. */
export function paintWord(image: RgbaImage, letters: Record<string, string[]>, word: string, left: number, top: number, rows: Rgb[], outline?: Rgb): void {
  const cells = new Set<string>();
  let x = left;
  for (const letter of word) {
    const glyph = letters[letter];
    if (!glyph) continue;
    glyph.forEach((row, gy) => [...row].forEach((cell, gx) => cell === "#" && cells.add(x + gx + "," + (top + gy))));
    x += glyph[0]!.length + 1;
  }
  const points = [...cells].map((cell) => cell.split(",").map(Number) as [number, number]);
  if (outline) for (const [px, py] of points) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!cells.has(px + dx + "," + (py + dy))) setPixel(image, px + dx, py + dy, outline);
  for (const [px, py] of points) setPixel(image, px, py, rows[py - top]!);
}

/** MONEY (sprite da caixa de dinheiro, letras das linhas 4 a 8 com contorno) vira DINHEIRO. */
function repaintMoney(image: RgbaImage): void {
  const outline = at(image, 3, 4);
  const [light, mid, dark] = [at(image, 4, 4), at(image, 4, 6), at(image, 4, 8)];
  image.data.fill(0);
  paintWord(image, LETTERS_3X5, "DINHEIRO", 2, 4, [light, light, mid, mid, dark], outline);
}

/** As letras de 5x9 das abas da Pokédex. */
const LETTERS_5X9: Record<string, string[]> = {
  A: [".###.", "#...#", "#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  Á: ["...#.", ".###.", "#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  E: ["#####", "#....", "#....", "#....", "####.", "#....", "#....", "#....", "#####"],
  G: [".###.", "#...#", "#....", "#....", "#..##", "#...#", "#...#", "#...#", ".###."],
  H: ["#...#", "#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#", "#...#"],
  I: ["###", ".#.", ".#.", ".#.", ".#.", ".#.", ".#.", ".#.", "###"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#.#.#", "#...#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "##..#", "#.#.#", "#.#.#", "#.#.#", "#..##", "#..##", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  R: ["####.", "#...#", "#...#", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
};

/** As letras de 4x7 da busca, de SEEN e OWN e do aviso de área desconhecida. */
const LETTERS_4X7: Record<string, string[]> = {
  A: [".##.", "#..#", "#..#", "#..#", "####", "#..#", "#..#"],
  B: ["###.", "#..#", "#..#", "###.", "#..#", "#..#", "###."],
  C: [".##.", "#..#", "#...", "#...", "#...", "#..#", ".##."],
  D: ["###.", "#..#", "#..#", "#..#", "#..#", "#..#", "###."],
  E: ["####", "#...", "#...", "###.", "#...", "#...", "####"],
  F: ["####", "#...", "#...", "###.", "#...", "#...", "#..."],
  G: [".##.", "#..#", "#...", "#.##", "#..#", "#..#", ".##."],
  H: ["#..#", "#..#", "#..#", "####", "#..#", "#..#", "#..#"],
  I: ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"],
  K: ["#..#", "#..#", "#.#.", "##..", "#.#.", "#..#", "#..#"],
  L: ["#...", "#...", "#...", "#...", "#...", "#...", "####"],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#", "#...#", "#...#"],
  N: ["#..#", "##.#", "##.#", "#.##", "#.##", "#..#", "#..#"],
  O: [".##.", "#..#", "#..#", "#..#", "#..#", "#..#", ".##."],
  P: ["###.", "#..#", "#..#", "###.", "#...", "#...", "#..."],
  R: ["###.", "#..#", "#..#", "###.", "##..", "#.#.", "#..#"],
  S: [".##.", "#..#", "#...", ".##.", "...#", "#..#", ".##."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#..#", "#..#", "#..#", "#..#", "#..#", "#..#", ".##."],
  V: ["#...#", "#...#", "#...#", ".#.#.", ".#.#.", "..#..", "..#.."],
  Z: ["####", "...#", "..#.", "..#.", ".#..", "#...", "####"],
  é: ["..#.", ".#..", ".##.", "#..#", "####", "#...", ".###"],
  " ": ["..", "..", "..", "..", "..", "..", ".."],
};

/** Uma palavra de uma cor com a sombra do jogo (à direita, embaixo e na diagonal). */
function paintShaded(image: RgbaImage, letters: Record<string, string[]>, word: string, left: number, top: number, color: Rgb, shadow: Rgb): void {
  const rows = Array<Rgb>(letters[word[0]!]!.length);
  for (const [dx, dy] of [[1, 1], [0, 1], [1, 0]] as const) paintWord(image, letters, word, left + dx, top + dy, rows.fill(shadow));
  paintWord(image, letters, word, left, top, rows.fill(color));
}

/** O rótulo no meio de [left, left + width), com as cores tiradas do que estava lá: o fundo, a letra e a sombra dela. */
function relabelAt(image: RgbaImage, letters: Record<string, string[]>, word: string, area: { left: number; width: number; top: number; height: number }, textTop: number, inkAt: [number, number]): void {
  const back = at(image, area.left, area.top);
  const color = at(image, ...inkAt);
  const shadow = at(image, inkAt[0] + 1, inkAt[1]);
  fillRect(image, area.left, area.top, area.width, area.height, back);
  paintShaded(image, letters, word, area.left + Math.floor((area.width - wordWidth(letters, word)) / 2), textTop, color, shadow);
}

/** AREA, CRY e SIZE viram ÁREA, GRITO e TAMANHO; o CANCEL sai (no Discord é um botão da mensagem). */
function repaintDexTabs(image: RgbaImage): void {
  const tab = (left: number, word: string, ink: [number, number]) => relabelAt(image, LETTERS_5X9, word, { left, width: 46, top: 4, height: 10 }, 4, ink);
  tab(13, "ÁREA", [24, 6]);
  tab(69, "GRITO", [83, 7]);
  tab(125, "TAMANHO", [140, 10]);
  fillRect(image, 172, 0, 68, 16, at(image, 0, 8));
}

function repaintDexSearch(image: RgbaImage, base: string): void {
  const label = (left: number, top: number, word: string, ink: [number, number]) => relabelAt(image, LETTERS_4X7, word, { left, width: 30, top, height: 8 }, top, ink);
  label(5, 4, "BUSCAR", [5, 6]);
  label(53, 4, "TROCAR", [53, 6]);
  fillRect(image, 96, 0, 40, 14, at(image, 0, 0));
  label(5, 20, "NOME", [8, 20]);
  label(5, 36, "COR", [5, 38]);
  label(5, 52, "TIPO", [10, 54]);
  label(5, 68, "ORDEM", [5, 70]);
  if (base.includes("national")) label(5, 84, "MODO", [8, 84]);
}

/** SEEN e OWN (com o risco embaixo) viram VISTOS e PEGOS. */
function repaintDexCount(image: RgbaImage, base: string): void {
  const [color, shadow] = [at(image, 20, 14), at(image, 20, 15)];
  image.data.fill(0, 0, image.width * 14 * 4);
  const word = base === "own.png" ? "PEGOS" : "VISTOS";
  paintShaded(image, LETTERS_4X7, word, Math.floor((image.width - wordWidth(LETTERS_4X7, word)) / 2), 6, color, shadow);
}

/** NATIONAL vira NACIONAL: só a quarta letra muda. */
function repaintNational(image: RgbaImage): void {
  const [color, shadow] = [at(image, 0, 4), at(image, 1, 4)];
  for (let y = 4; y < 12; y++) image.data.fill(0, (y * image.width + 9) * 4, (y * image.width + 13) * 4);
  paintShaded(image, { C: [".##", "#..", "#..", "#..", "#..", "#..", ".##"] }, "C", 9, 4, color, shadow);
}

function repaintAreaUnknown(image: RgbaImage): void {
  const [back, color, shadow] = [at(image, 10, 8), at(image, 8, 13), at(image, 9, 13)];
  fillRect(image, 6, 7, 72, 19, back);
  const line = (word: string, top: number) => {
    const left = 4 + Math.floor((78 - wordWidth(LETTERS_4X7, word)) / 2);
    paintShaded(image, LETTERS_4X7, word, left, top, color, shadow);
    return left;
  };
  const left = line("AREA", 9);
  setPixel(image, left + 2, 7, color);
  setPixel(image, left + 3, 7, shadow);
  line("DESCONHECIDA", 18);
}

/** O botão A ▶ do grito é do GBA (no Discord é o botão Grito da mensagem). */
const eraseCryButton = (image: RgbaImage): void => fillRect(image, 88, 72, 48, 16, at(image, 84, 70));

/** COOL, BEAUTY, CUTE, SMART e TOUGH em volta do pentágono do PokéNav (letras de 7 linhas com contorno claro). */
function repaintConditionGraph(image: RgbaImage): void {
  const [back, color, outline, soft] = [at(image, 100, 62), at(image, 103, 65), at(image, 102, 64), at(image, 101, 64)];
  const same = (a: Rgb, b: Rgb) => a.every((value, i) => value === b[i]);
  // o que o rótulo antigo cobria do pentágono e dos círculos continua coberto pelo novo
  const erase = (left: number, top: number, width: number, height: number) => {
    for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) if ([color, outline, soft].some((ink) => same(at(image, x, y), ink))) setPixel(image, x, y, back);
  };
  erase(144, 41, 26, 9);
  erase(101, 64, 31, 9);
  erase(178, 64, 33, 9);
  erase(108, 124, 32, 9);
  erase(172, 124, 26, 9);
  const mark = (rows: string[], left: number, top: number) => paintWord(image, { "^": rows }, "^", left, top, rows.map(() => color), outline);
  const word = (text: string, left: number, top: number) => paintWord(image, LETTERS_4X7, text, left, top, Array<Rgb>(7).fill(color), outline);
  word("ESTILO", 143, 42);
  mark(["..#.", ".#.."], 121, 72);
  word("FORCA", 106, 65);
  word("BELEZA", 180, 65);
  mark([".##.", "#..#"], 137, 124);
  word("INTELIGENCIA", 103, 127);
  word("FOFURA", 169, 127);
}

/** As cores do mapa da cidade: CENTRO POKéMON, GINÁSIO e CONCURSO; POKé MART e BATTLE TENT ficam como no jogo. */
function repaintCityLegend(image: RgbaImage): void {
  for (const [row, word] of [[0, "CENTRO POKéMON"], [2, "GINASIO"], [4, "CONCURSO"]] as const) {
    const color = at(image, 9, row * 8 + 1);
    for (let y = row * 8; y < row * 8 + 8; y++) image.data.fill(0, (y * image.width + 14) * 4, (y + 1) * image.width * 4);
    paintWord(image, LETTERS_4X7, word, 14, row * 8 + 1, Array<Rgb>(7).fill(color));
    if (word === "GINASIO") setPixel(image, 14 + wordWidth(LETTERS_4X7, "GIN") + 3, row * 8, color);
  }
}

/** COOL, BEAUTY, CUTE, SMART e TOUGH dos golpes no Contest. */
function repaintContestCategories(image: RgbaImage): void {
  const white: Rgb = [255, 255, 255];
  for (const [row, word] of ["ESTILO", "BELEZA", "FOFURA", "INTELIG", "FORCA"].entries()) {
    const top = row * 16;
    const back = at(image, 1, top + 1);
    let shadow: Rgb | undefined;
    for (let y = top + 1; !shadow && y < top + 15; y++) for (let x = 1; !shadow && x < 39; x++) if ([back, white].every((known) => known.some((value, i) => value !== at(image, x, y)[i]))) shadow = at(image, x, y);
    fillRect(image, 1, top + 1, 38, 14, back);
    const left = Math.floor((40 - wordWidth(LETTERS_4X7, word) - (word === "INTELIG" ? 2 : 0)) / 2);
    paintShaded(image, LETTERS_4X7, word, left, top + 4, white, shadow!);
    if (word === "INTELIG") setPixel(image, left + wordWidth(LETTERS_4X7, word) + 1, top + 10, white);
    if (word === "FORCA") paintWord(image, { ",": [".#", "#."] }, ",", left + wordWidth(LETTERS_4X7, "FOR") + 2, top + 11, [white, white]);
  }
}

/** APPEAL e JAM na escolha do golpe. */
function repaintContestChoice(image: RgbaImage): void {
  for (const [top, word] of [[88, "APELO"], [96, "ATRAP"]] as const) {
    fillRect(image, 136, top, 32, 8, at(image, 137, top + (top === 96 ? 0 : 1)));
    paintWord(image, LETTERS_3X5, word, 139, top + 2, Array<Rgb>(5).fill([255, 255, 255]));
  }
  setPixel(image, 159, 102, [255, 255, 255]);
}

function repaintNextTurn(image: RgbaImage): void {
  const [back, ink] = [at(image, 0, 1), at(image, 0, 7)];
  fillRect(image, 0, 1, 48, 6, back);
  paintWord(image, LETTERS_3X5, "PROXIMA VEZ", 2, 2, Array<Rgb>(5).fill(ink));
}

function repaintApplause(image: RgbaImage): void {
  const [back, ink] = [at(image, 6, 16), at(image, 9, 7)];
  fillRect(image, 5, 7, 45, 7, back);
  paintWord(image, LETTERS_4X7, "APLAUSO", 10, 7, Array<Rgb>(7).fill(ink));
}

/** As letras de até 6x11 do título do resultado dos Contests (as do Emerald, com o D, o F e o Z no mesmo traço). */
const LETTERS_6X11: Record<string, string[]> = {
  A: [".###.", "##.##", "##.##", "##.##", "##.##", "##.##", "#####", "##.##", "##.##", "##.##", "##.##"],
  B: ["####.", "##.##", "##.##", "##.##", "##.##", "####.", "##.##", "##.##", "##.##", "##.##", "####."],
  C: [".###.", "##.##", "##.##", "##...", "##...", "##...", "##...", "##...", "##.##", "##.##", ".###."],
  D: ["####.", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "####."],
  E: ["#####", "##...", "##...", "##...", "##...", "####.", "##...", "##...", "##...", "##...", "#####"],
  F: ["#####", "##...", "##...", "##...", "##...", "####.", "##...", "##...", "##...", "##...", "##..."],
  G: [".###.", "##..#", "##..#", "##...", "##...", "##.##", "##..#", "##..#", "##..#", "##..#", ".###."],
  I: ["##", "##", "##", "##", "##", "##", "##", "##", "##", "##", "##"],
  L: ["##...", "##...", "##...", "##...", "##...", "##...", "##...", "##...", "##...", "##...", "#####"],
  N: ["##..##", "##..##", "###.##", "###.##", "######", "##.###", "##.###", "##..##", "##..##", "##..##", "##..##"],
  O: [".###.", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", ".###."],
  R: ["####.", "##.##", "##.##", "##.##", "##.##", "##.##", "####.", "##.#.", "##.##", "##.##", "##.##"],
  S: [".###.", "##.##", "##.##", "##...", "###..", ".###.", "..###", "...##", "##.##", "##.##", ".###."],
  T: ["######", "..##..", "..##..", "..##..", "..##..", "..##..", "..##..", "..##..", "..##..", "..##..", "..##.."],
  U: ["##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", "##.##", ".###."],
  Z: ["#####", "...##", "...##", "..###", "..##.", ".###.", ".##..", "###..", "##...", "##...", "#####"],
  " ": ["...", "...", "...", "...", "...", "...", "...", "...", "...", "...", "..."],
};

/** COOL CONTEST e as outras no alto do resultado; o Rank fica como no jogo. */
function repaintContestTitle(image: RgbaImage, base: string): void {
  const [, category] = base.split("title-");
  const word = { cool: "ESTILO", beauty: "BELEZA", cute: "FOFURA", smart: "INTELIGENCIA", tough: "FORCA" }[category!.split("-")[0]!]!;
  const back = at(image, 0, 0);
  const white: Rgb = [255, 255, 255];
  const shadow = [...Array(70).keys()].map((x) => at(image, 40 + x, 21)).find((color) => color.some((value, i) => value !== back[i]))!;
  const text = "CONCURSO DE " + word;
  const width = wordWidth(LETTERS_6X11, text);
  // LINK é mais curto que os Ranks
  const link = category!.includes("-link");
  const from = link ? 80 : 112;
  fillRect(image, from, 7, 240 - from, 17, back);
  let left = link ? 88 : 118;
  if (left + width > 236) {
    // INTELIGÊNCIA não cabe: o laço e o Rank andam para a esquerda
    left = 236 - width;
    const label = cropImage(image, 24, 7, 88, 17);
    fillRect(image, 24, 7, 88, 17, back);
    blit(image, label, 8, 7);
  }
  paintShaded(image, LETTERS_6X11, text, left, 10, white, shadow);
  const letter = (before: string) => left + wordWidth(LETTERS_6X11, "CONCURSO DE " + before) + 1;
  if (word === "INTELIGENCIA") paintShaded(image, { "^": ["..#..", ".#.#."] }, "^", letter("INTELIG"), 7, white, shadow);
  if (word === "FORCA") paintShaded(image, { ",": ["..#.", ".##."] }, ",", letter("FOR"), 21, white, shadow);
}

const REPAINT: [RegExp, (image: RgbaImage, base: string) => void][] = [
  [/assets\/bag\/emerald\/money-label\.png$/, repaintMoney],
  [/assets\/hoenn\/dex\/\w+-(main|submenu)-(on|off)\.png$/, repaintDexTabs],
  [/assets\/hoenn\/dex\/search-(hoenn|national)-\d\.png$/, repaintDexSearch],
  [/assets\/hoenn\/dex\/(seen|own)\.png$/, repaintDexCount],
  [/assets\/hoenn\/dex\/national-label\.png$/, repaintNational],
  [/assets\/hoenn\/dex\/area-unknown\.png$/, repaintAreaUnknown],
  [/assets\/hoenn\/dex\/\w+-cry\.png$/, eraseCryButton],
  [/assets\/hoenn\/(pokenav\/graph(-search)?|pokeblock\/use)\.png$/, repaintConditionGraph],
  [/assets\/hoenn\/pokenav\/legend\.png$/, repaintCityLegend],
  [/assets\/hoenn\/contest\/categories\.png$/, repaintContestCategories],
  [/assets\/hoenn\/contest\/choose\.png$/, repaintContestChoice],
  [/assets\/hoenn\/contest\/results-title-\w+-\w+\.png$/, repaintContestTitle],
  [/assets\/hoenn\/contest\/next-turn\.png$/, repaintNextTurn],
  [/assets\/hoenn\/contest\/applause\.png$/, repaintApplause],
];

export function localizeHoennImage(name: string, image: RgbaImage): void {
  for (const [pattern, repaint] of REPAINT) if (pattern.test(name)) repaint(image, name.slice(name.lastIndexOf("/") + 1));
}
