import type { FontFace } from "./font.js";
import { localizeHoennImage } from "./localizeHoenn.js";
import { setPixel, type Rgb, type RgbaImage } from "./image.js";

// Gráficos do FireRed que trazem texto em inglês desenhado (e não escrito com a fonte): os selos de status
// (PSN, PAR, SLP, FRZ, BRN, FNT), a etiqueta "HP" da barra de vida e o glifo "Lv" da fonte. Aqui eles são
// redesenhados em português na hora de carregar, no mesmo tamanho e com as mesmas cores do jogo.

/** Letras de 4x6 dos selos de status (o mesmo desenho das letras do jogo, com 1 pixel entre elas). */
const TINY: Record<string, string[]> = {
  A: [".##.", "#..#", "#..#", "####", "#..#", "#..#"],
  C: [".###", "#...", "#...", "#...", "#...", ".###"],
  D: ["###.", "#..#", "#..#", "#..#", "#..#", "###."],
  E: ["####", "#...", "###.", "#...", "#...", "####"],
  N: ["#..#", "##.#", "#.##", "#..#", "#..#", "#..#"],
  O: [".##.", "#..#", "#..#", "#..#", "#..#", ".##."],
  P: ["###.", "#..#", "#..#", "###.", "#...", "#..."],
  Q: [".##.", "#..#", "#..#", "#..#", "#.#.", ".#.#"],
  R: ["###.", "#..#", "#..#", "###.", "#.#.", "#..#"],
  S: [".###", "#...", ".##.", "...#", "...#", "###."],
  U: ["#..#", "#..#", "#..#", "#..#", "#..#", ".##."],
  V: ["#..#", "#..#", "#..#", "#..#", ".##.", ".##."],
};

/** Abreviações de status em português: envenenado, paralisado, dormindo, congelado, queimado e desmaiado. */
export const STATUS_PT = { psn: "ENV", par: "PAR", slp: "DOR", frz: "CON", brn: "QUE", fnt: "DES" } as const;

/** Ordem dos quadros da folha de status da equipe e do resumo (PSN, PAR, SLP, FRZ, BRN, PKRS, FNT). */
const SHEET_FRAMES: (keyof typeof STATUS_PT | null)[] = ["psn", "par", "slp", "frz", "brn", null, "fnt"];

const pixel = (image: RgbaImage, x: number, y: number): Rgb => {
  const at = (y * image.width + x) * 4;
  return [image.data[at]!, image.data[at + 1]!, image.data[at + 2]!];
};
const alpha = (image: RgbaImage, x: number, y: number) => image.data[(y * image.width + x) * 4 + 3]!;
const same = (a: Rgb, b: Rgb) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/**
 * Um selo de status (badge de 8 linhas a partir de top): acha a cor de fundo do selo e a das letras, apaga as
 * letras e escreve a palavra nova onde começava a antiga.
 */
function repaintBadge(image: RgbaImage, top: number, word: string): void {
  const counts = new Map<string, { color: Rgb; count: number }>();
  let left = image.width;
  let right = -1;
  for (let x = 0; x < image.width; x++)
    for (let y = top + 1; y <= top + 6; y++) {
      if (!alpha(image, x, y)) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  if (right < 0) return;
  // a imagem pode ser opaca além do selo (a cor 0 da paleta): o selo vai até a última quina da borda na linha de cima
  const corner = pixel(image, left, top + 1);
  for (let x = right; x > left; x--)
    if (same(pixel(image, x, top + 1), corner)) {
      right = x;
      break;
    }
  // o fundo do selo é a cor mais comum na linha do meio, de ponta a ponta
  for (let x = left; x <= right; x++) {
    const color = pixel(image, x, top + 3);
    const entry = counts.get(color.join()) ?? { color, count: 0 };
    entry.count++;
    counts.set(color.join(), entry);
  }
  const fill = [...counts.values()].sort((a, b) => b.count - a.count)[0]!.color;
  const edge = pixel(image, left, top + 1);
  let ink: Rgb | undefined;
  let start = image.width;
  for (let y = top + 1; y <= top + 6; y++)
    for (let x = left + 1; x < right; x++) {
      const color = pixel(image, x, y);
      if (same(color, fill) || same(color, edge)) continue;
      ink ??= color;
      start = Math.min(start, x);
      setPixel(image, x, y, fill);
    }
  if (!ink) return;
  [...word].forEach((letter, index) => {
    const glyph = TINY[letter];
    if (!glyph) return;
    glyph.forEach((row, gy) => [...row].forEach((cell, gx) => cell === "#" && setPixel(image, start + index * 5 + gx, top + 1 + gy, ink!)));
  });
}

/** A etiqueta "HP" (letras de 5x5 com hastes de 2 pixels, as duas linhas de cima mais claras) vira "PS". */
const MINI_PS = ["##### #####", "##.## ##...", "##### #####", "##... ...##", "##... #####"];

function repaintHpLabel(image: RgbaImage): void {
  const isLight = (x: number, y: number) => {
    const color = pixel(image, x, y);
    return alpha(image, x, y) > 0 && color[0] >= 240 && color[2] <= 120;
  };
  // a primeira linha das letras: o topo do H ("##.##") na cor clara das letras
  for (let y = 0; y < image.height - 4; y++)
    for (let x = 0; x < image.width - 10; x++) {
      if (!isLight(x, y) || !isLight(x + 1, y) || isLight(x + 2, y) || !isLight(x + 3, y) || !isLight(x + 4, y)) continue;
      const light = pixel(image, x, y);
      const back = pixel(image, x + 2, y);
      const dark = pixel(image, x, y + 2);
      MINI_PS.forEach((row, gy) => [...row].forEach((cell, gx) => cell !== " " && setPixel(image, x + gx, y + gy, cell === "#" ? (gy < 2 ? light : dark) : back)));
      return;
    }
}

/** A etiqueta do Emerald tem 4 linhas (duas claras, uma média e uma escura) e hastes de 3 pixels à esquerda. */
const MINI_PS_EMERALD = ["##### .####", "###.# ###..", "##### ..###", "###.. ####."];

function repaintHpLabelEmerald(image: RgbaImage): void {
  const [x, y] = [3, 2];
  const light = pixel(image, x, y);
  if (light[0] < 240) return;
  const rows = [light, light, pixel(image, x, y + 2), pixel(image, x, y + 3)];
  const back = pixel(image, x + 3, y);
  MINI_PS_EMERALD.forEach((row, gy) => [...row].forEach((cell, gx) => cell !== " " && setPixel(image, x + gx, y + gy, cell === "#" ? rows[gy]! : back)));
}

/** Letras grossas de 5x6 (hastes de 2 pixels) do "PKMN DATA" do PC. */
const BOLD: Record<string, string[]> = {
  A: ["..#..", ".###.", "##.##", "#####", "##.##", "##.##"],
  D: ["####.", "##.##", "##.##", "##.##", "##.##", "####."],
  O: [".###.", "##.##", "##.##", "##.##", "##.##", ".###."],
  S: [".####", "##...", ".###.", "...##", "...##", "####."],
};

/**
 * "PKMN DATA" (aceso em cima, apagado embaixo) vira "DADOS": as cores de cada linha saem da haste do D de DATA
 * (x 35, linhas 6 a 11), o contorno de volta dela e o fundo da coluna 0.
 */
function repaintPkmnData(image: RgbaImage): void {
  for (let frame = 0; frame + 16 <= image.height; frame += 16) {
    const rows = Array.from({ length: 6 }, (_, y) => pixel(image, 35, frame + 6 + y));
    const outline = pixel(image, 34, frame + 6);
    const background = pixel(image, 0, frame + 6);
    for (let y = frame + 4; y < frame + 14; y++) for (let x = 3; x < 61; x++) setPixel(image, x, y, background);
    const word = "DADOS";
    const left = Math.floor((image.width - (word.length * 6 - 1)) / 2);
    const ink = (x: number, y: number) => {
      const glyph = BOLD[word[Math.floor(x / 6)]!];
      return y >= 0 && y < 6 && x >= 0 && x % 6 < 5 && x < word.length * 6 && glyph?.[y]?.[x % 6] === "#";
    };
    for (let y = -1; y <= 6; y++)
      for (let x = -1; x <= word.length * 6; x++) {
        if (ink(x, y)) setPixel(image, left + x, frame + 6 + y, rows[y]!);
        else if ([-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => ink(x + dx, y + dy)))) setPixel(image, left + x, frame + 6 + y, outline);
      }
  }
}

/** Letras de 3x5 do painel da máquina caça-níqueis (o N ganha uma coluna para não virar um "n"). */
const SLOT_LETTERS: Record<string, string[]> = {
  A: [".#.", "#.#", "#.#", "###", "#.#"],
  C: [".##", "#..", "#..", "#..", ".##"],
  F: ["###", "#..", "###", "#..", "#.."],
  G: [".##", "#..", "#.#", "#.#", ".##"],
  H: ["#.#", "#.#", "###", "#.#", "#.#"],
  I: ["#", "#", "#", "#", "#"],
  N: ["#..#", "##.#", "#.##", "#..#", "#..#"],
  O: ["###", "#.#", "#.#", "#.#", "###"],
  S: ["###", "#..", "###", "..#", "###"],
};

/** CREDIT e PAYOUT, brancos em caixas pretas (x 81-110 e 129-158, linhas 17 a 21), viram FICHAS e GANHO. */
function repaintSlotPanel(image: RgbaImage): void {
  for (const [left, right, word] of [[81, 110, "FICHAS"], [129, 158, "GANHO"]] as const) {
    let ink: Rgb | undefined;
    for (let y = 17; y <= 21 && !ink; y++) for (let x = left; x <= right && !ink; x++) if (alpha(image, x, y) && pixel(image, x, y)[0] > 200) ink = pixel(image, x, y);
    if (!ink) continue;
    const back = pixel(image, left, 17);
    for (let y = 17; y <= 21; y++) for (let x = left; x <= right; x++) setPixel(image, x, y, back);
    const glyphs = [...word].map((letter) => SLOT_LETTERS[letter]!);
    const width = glyphs.reduce((sum, glyph) => sum + glyph[0]!.length + 1, -1);
    let x = left + Math.floor((right - left + 1 - width) / 2);
    for (const glyph of glyphs) {
      glyph.forEach((row, gy) => [...row].forEach((cell, gx) => cell === "#" && setPixel(image, x + gx, 17 + gy, ink!)));
      x += glyph[0]!.length + 1;
    }
  }
}

/** O "Lv." da caixinha de nível da troca (letras de 3 linhas): o L vira um N e o "v." fica. */
function repaintTradeLevel(image: RgbaImage): void {
  const ink = pixel(image, 32, 5);
  const back = pixel(image, 31, 5);
  if (same(ink, back)) return;
  const N = ["##.#", "#.##", "#..#"];
  for (let y = 5; y <= 7; y++) for (let x = 31; x <= 34; x++) setPixel(image, x, y, N[y - 5]![x - 31] === "#" ? ink : back);
}

/** "THE END" dos créditos (traços de 4 pixels, 20 linhas a partir da 66) vira "FIM", centralizado. */
function repaintTheEnd(image: RgbaImage): void {
  const ink = pixel(image, 42, 66);
  const back = pixel(image, 0, 0);
  if (same(ink, back)) return;
  for (let y = 66; y < 86; y++) for (let x = 0; x < image.width; x++) setPixel(image, x, y, back);
  const fill = (x0: number, y0: number, width: number, height: number) => {
    for (let y = y0; y < y0 + height; y++) for (let x = x0; x < x0 + width; x++) setPixel(image, x, y, ink);
  };
  const left = image.width / 2 - 34;
  fill(left, 66, 4, 20);
  fill(left, 66, 20, 4);
  fill(left, 74, 20, 4);
  fill(left + 28, 66, 4, 20);
  const m = left + 40;
  fill(m, 66, 4, 20);
  fill(m + 24, 66, 4, 20);
  for (let row = 0; row < 12; row++) {
    fill(m + row, 66 + row, 5, 1);
    fill(m + 23 - row, 66 + row, 5, 1);
  }
}

/** "THE END" do fim do episódio da Teachy TV (letras brancas de 12 linhas com contorno, fundo transparente) vira "FIM". */
const TEACHY_FIM = [
  "#######..##..##......##",
  "#######..##..###....###",
  "##.......##..####..####",
  "##.......##..##.####.##",
  "##.......##..##..##..##",
  "######...##..##......##",
  "######...##..##......##",
  "##.......##..##......##",
  "##.......##..##......##",
  "##.......##..##......##",
  "##.......##..##......##",
  "##.......##..##......##",
];

function repaintTeachyEnd(image: RgbaImage): void {
  const ink = pixel(image, 4, 2);
  const outline = pixel(image, 3, 1);
  if (!alpha(image, 4, 2) || same(ink, outline)) return;
  image.data.fill(0);
  const left = Math.floor((image.width - TEACHY_FIM[0]!.length) / 2);
  const isInk = (x: number, y: number) => TEACHY_FIM[y]?.[x] === "#";
  for (let y = -1; y <= TEACHY_FIM.length; y++)
    for (let x = -1; x <= TEACHY_FIM[0]!.length; x++) {
      if (isInk(x, y)) setPixel(image, left + x, 2 + y, ink);
      else if ([-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => isInk(x + dx, y + dy)))) setPixel(image, left + x, 2 + y, outline);
    }
}

/** Texto em inglês desenhado nos gráficos do FRLG e do Emerald: redesenha em português conforme o arquivo. */
export function localizeImage(file: string, image: RgbaImage): RgbaImage {
  const name = file.split(String.fromCharCode(92)).join("/");
  const base = name.slice(name.lastIndexOf("/") + 1);
  if (name.endsWith("assets/pc/pkmn-data.png") || name.endsWith("assets/hoenn/pc/pkmn-data.png")) repaintPkmnData(image);
  if (name.endsWith("assets/trade/mon-box.png")) repaintTradeLevel(image);
  if (name.endsWith("assets/credits/the-end.png")) repaintTheEnd(image);
  if (name.endsWith("assets/teachy-tv/end.png")) repaintTeachyEnd(image);
  if (name.includes("assets/slot-machine/") && image.width === 240 && image.height === 160) repaintSlotPanel(image);
  localizeHoennImage(name, image);
  const game = ["firered-leafgreen", "emerald"].find((id) => name.includes("/" + id + "/"));
  if (!game) return image;
  if (name.includes("/party/" + game + "/slot-")) repaintHpLabel(image);
  const status = /^status-(psn|par|slp|frz|brn)-/.exec(base);
  if (status) repaintBadge(image, 0, STATUS_PT[status[1] as keyof typeof STATUS_PT]);
  else if (base === "status-icons.png") SHEET_FRAMES.forEach((key, frame) => key && frame * 8 < image.height && repaintBadge(image, frame * 8, STATUS_PT[key]));
  else if (base === "hp-label.png") (game === "emerald" ? repaintHpLabelEmerald : repaintHpLabel)(image);
  return image;
}

/** Os glifos {LV} e {LV_2} ("Lv") viram "Nv": o N vem do glifo {NO} (№) e o v do próprio "Lv". */
const localized = new WeakMap<object, Map<number, number>>();

export function localizeFontFace(face: FontFace): void {
  const { image, cellWidth, cellHeight, columns } = face;
  // as fontes que dividem a mesma imagem (normal e a cópia) só mexem nela uma vez; as larguras são de cada uma
  const done = localized.get(image);
  if (done) {
    for (const [id, width] of done) face.widths[id] = width;
    return;
  }
  const widths = new Map<number, number>();
  localized.set(image, widths);
  const at = (id: number, x: number, y: number) => (Math.floor(id / columns) * cellHeight + y) * image.width + (id % columns) * cellWidth + x;
  const NO = 0x108;
  for (const id of [0x34, 0x105]) {
    if (!face.widths[id] || !face.widths[NO]) continue;
    // o N do № vai até a primeira coluna vazia depois da haste direita; o "v" do Lv começa depois do L
    const column = (glyph: number, x: number) => Array.from({ length: face.glyphHeight }, (_, y) => image.indices[at(glyph, x, y)]!);
    const isInk = (glyph: number, x: number) => column(glyph, x).some((value) => value === 1);
    // a primeira coluna sem tinta depois da haste esquerda é a da sombra da haste direita: o N termina nela
    let nEnd = 1;
    while (nEnd < cellWidth && isInk(NO, nEnd)) nEnd++;
    nEnd++;
    let vStart = 0;
    while (vStart < cellWidth && isInk(id, vStart)) vStart++;
    while (vStart < cellWidth && !isInk(id, vStart)) vStart++;
    const vWidth = face.widths[id]! - vStart;
    const v = Array.from({ length: vWidth }, (_, x) => column(id, vStart + x));
    const n = Array.from({ length: nEnd }, (_, x) => column(NO, x));
    const background = image.indices[at(id, cellWidth - 1, face.glyphHeight - 1)]!;
    const width = Math.min(cellWidth, nEnd + vWidth);
    for (let x = 0; x < cellWidth; x++)
      for (let y = 0; y < face.glyphHeight; y++) {
        const value = x < nEnd ? n[x]![y]! : x - nEnd < vWidth && x < width ? v[x - nEnd]![y]! : background;
        image.indices[at(id, x, y)] = value;
      }
    face.widths[id] = width;
    widths.set(id, width);
  }
}
