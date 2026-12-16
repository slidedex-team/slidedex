import { drawText, encodeText, type FontFace } from "./font.js";
import { createImage, setPixel, type Rgb, type RgbaImage } from "./image.js";

// Rótulos em inglês que vêm desenhados nos tiles das telas do FRLG (TRAINER CARD, BADGES, CLOSE BOX…): apaga o
// texto antigo (cada linha volta à cor de fundo dela, tirada de uma coluna sem texto) e escreve o novo com a
// fonte do jogo, nas cores do original.

export interface RelabelFonts {
  charmap: Record<string, number>;
  faces: Record<string, FontFace>;
}

export interface Relabel {
  /** Caixa do texto antigo (x, y, largura, altura), inclusive sombra e contorno. */
  box: [number, number, number, number];
  /** Coluna sem texto de onde sai a cor de fundo de cada linha. */
  ref: number;
  text: string;
  /** Faixa (x inicial e final) onde o texto novo fica centralizado; sem ela, começa em box[0]. */
  center?: [number, number];
  /** Primeira linha das maiúsculas do texto novo (padrão: a do texto antigo, box[1]). */
  top?: number;
  font?: "small" | "normal";
  /** Cor da letra; com duas, a segunda vale da linha split das maiúsculas para baixo. */
  fg: Rgb | [Rgb, Rgb, number] | "auto";
  /** "auto": a cor mais comum do texto antigo é a letra e a segunda, a sombra (o cartão muda de cor com as estrelas). */
  shadow?: Rgb | "auto";
  outline?: Rgb;
  /** Hastes de 2 pixels (cada coluna de tinta é repetida à direita), como os títulos grossos do jogo. */
  bold?: boolean;
}

function capTop(fonts: RelabelFonts, font: string): number {
  const face = fonts.faces[font]!;
  const token = encodeText("A", fonts.charmap).find((entry) => entry.type === "glyph");
  if (!token || token.type !== "glyph") return 0;
  const cellX = (token.id % face.columns) * face.cellWidth;
  const cellY = Math.floor(token.id / face.columns) * face.cellHeight;
  for (let y = 0; y < face.glyphHeight; y++) for (let x = 0; x < face.cellWidth; x++) if (face.image.indices[(cellY + y) * face.image.width + cellX + x] === 1) return y;
  return 0;
}

/** O texto num bitmap à parte: 1 = letra, 2 = sombra. */
export function rasterize(fonts: RelabelFonts, text: string, font: string, bold = false): { mask: Uint8Array; width: number; height: number; ink: number; top: number } {
  const face = fonts.faces[font]!;
  const canvas = createImage([...text].length * (face.cellWidth + 2) + 8, face.glyphHeight);
  // em negrito cada letra ganha uma coluna a mais (a haste dobrada) e um pixel de espaço
  let drawn = 0;
  for (const token of encodeText(text, fonts.charmap)) {
    const { width: advance } = drawText(canvas, [token], { fonts: fonts.faces, font, x: drawn, y: 0, colors: { fg: [1, 0, 0], shadow: [2, 0, 0], bg: null } });
    drawn += advance + (bold && token.type === "glyph" ? 1 : 0);
  }
  const width = drawn + (bold ? 1 : 0);
  const mask = new Uint8Array(width * face.glyphHeight);
  let ink = 0;
  for (let y = 0; y < face.glyphHeight; y++)
    for (let x = 0; x < drawn; x++) {
      const value = canvas.data[(y * canvas.width + x) * 4]!;
      if (value !== 1) continue;
      mask[y * width + x] = 1;
      if (bold) mask[y * width + x + 1] = 1;
      ink = Math.max(ink, x + (bold ? 2 : 1));
    }
  // a sombra fica embaixo e à direita de cada pixel de tinta (como a da fonte do jogo)
  for (let y = 0; y < face.glyphHeight; y++)
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x] !== 1) continue;
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < width && ny < face.glyphHeight && mask[ny * width + nx] === 0) mask[ny * width + nx] = 2;
      }
    }
  return { mask, width, height: face.glyphHeight, ink, top: capTop(fonts, font) };
}

const pixel = (image: RgbaImage, x: number, y: number): Rgb => {
  const at = (y * image.width + x) * 4;
  return [image.data[at]!, image.data[at + 1]!, image.data[at + 2]!];
};

export function relabel(image: RgbaImage, fonts: RelabelFonts, labels: Relabel[]): void {
  for (const label of labels) {
    const [bx, by, bw, bh] = label.box;
    const counts = new Map<string, { color: Rgb; count: number }>();
    for (let y = by; y < by + bh; y++) {
      const fill = pixel(image, label.ref, y);
      for (let x = bx; x < bx + bw; x++) {
        const color = pixel(image, x, y);
        if (color[0] === fill[0] && color[1] === fill[1] && color[2] === fill[2]) continue;
        const entry = counts.get(color.join()) ?? { color, count: 0 };
        entry.count++;
        counts.set(color.join(), entry);
      }
    }
    const old = [...counts.values()].sort((a, b) => b.count - a.count).map((entry) => entry.color);
    const fg = label.fg === "auto" ? (old[0] ?? [255, 255, 255]) : label.fg;
    const shadow = label.shadow === "auto" ? old[1] : label.shadow;
    for (let y = by; y < by + bh; y++) {
      const fill = pixel(image, label.ref, y);
      for (let x = bx; x < bx + bw; x++) setPixel(image, x, y, fill);
    }
    const font = label.font ?? "small";
    const raster = rasterize(fonts, label.text, font, label.bold);
    const left = label.center ? label.center[0] + Math.floor((label.center[1] - label.center[0] + 1 - raster.ink) / 2) : bx;
    const top = (label.top ?? by) - raster.top;
    const fgAt = (row: number): Rgb => (Array.isArray(fg[0]) ? (fg as [Rgb, Rgb, number])[row - raster.top < (fg as [Rgb, Rgb, number])[2] ? 0 : 1] : (fg as Rgb));
    const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < raster.width && y < raster.height && raster.mask[y * raster.width + x] === 1;
    for (let y = -1; y <= raster.height; y++)
      for (let x = -1; x <= raster.width; x++) {
        const value = x >= 0 && y >= 0 && x < raster.width && y < raster.height ? raster.mask[y * raster.width + x] : 0;
        if (value === 1) setPixel(image, left + x, top + y, fgAt(y));
        else if (label.outline && [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => ink(x + dx, y + dy)))) setPixel(image, left + x, top + y, label.outline);
        else if (value === 2 && shadow) setPixel(image, left + x, top + y, shadow);
      }
  }
}

/** Letras grossas de 6x6 (hastes de 2 pixels) dos títulos desenhados do Emerald, como "BADGES". */
const BOLD6: Record<string, string[]> = {
  A: ["..##..", ".####.", "##..##", "######", "##..##", "##..##"],
  G: [".#####", "##....", "##.###", "##..##", "##..##", ".####."],
  I: ["##", "##", "##", "##", "##", "##"],
  N: ["##..##", "###.##", "######", "##.###", "##..##", "##..##"],
  S: [".#####", "##....", ".####.", "....##", "....##", "#####."],
};

/**
 * Escreve uma palavra com as letras grossas de 6 linhas a partir de (x, top): letra e contorno nas cores dadas. Um
 * acento agudo vira um pixel na linha de cima, sobre a haste da direita.
 */
export function paintBold(image: RgbaImage, word: string, x: number, top: number, ink: Rgb, outline: Rgb): void {
  const cells = new Set<string>();
  let left = x;
  for (const letter of word.normalize("NFD")) {
    if (letter === "\u0301") {
      cells.add(left - 2 + "," + (top - 1));
      continue;
    }
    const glyph = BOLD6[letter];
    if (!glyph) continue;
    glyph.forEach((row, gy) => [...row].forEach((cell, gx) => cell === "#" && cells.add(left + gx + "," + (top + gy))));
    left += glyph[0]!.length + 1;
  }
  const points = [...cells].map((cell) => cell.split(",").map(Number) as [number, number]);
  for (const [px, py] of points) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!cells.has(px + dx + "," + (py + dy))) setPixel(image, px + dx, py + dy, outline);
  for (const [px, py] of points) setPixel(image, px, py, ink);
}
