import { setPixel, type Rgb, type RgbaImage } from "./image.js";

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

const REPAINT: [RegExp, (image: RgbaImage, base: string) => void][] = [[/assets\/bag\/emerald\/money-label\.png$/, repaintMoney]];

export function localizeHoennImage(name: string, image: RgbaImage): void {
  for (const [pattern, repaint] of REPAINT) if (pattern.test(name)) repaint(image, name.slice(name.lastIndexOf("/") + 1));
}
