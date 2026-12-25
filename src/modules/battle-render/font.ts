import { setPixel, type IndexedImage, type Rgb, type RgbaImage } from "./image.js";

export interface FontFace {
  image: IndexedImage;
  widths: number[];
  cellWidth: number;
  cellHeight: number;
  columns: number;
  glyphHeight: number;
  maxLetterHeight: number;
}

export interface TextColors {
  fg: Rgb;
  shadow: Rgb;
  // null = TEXT_COLOR_TRANSPARENT (o glifo não pinta o fundo)
  bg: Rgb | null;
}

export type TextToken =
  | { type: "glyph"; id: number; mark?: GlyphMark }
  | { type: "newline" }
  | { type: "clear-to"; x: number }
  | { type: "clear"; width: number }
  | { type: "font"; font: string }
  | { type: "color"; color: string };

/** Acento montado por cima do glifo: as linhas do "glyph" acima do topo do "plain" (o til do ñ é ñ menos n). */
export interface GlyphMark {
  glyph: number;
  plain: number;
}

// ã/õ não existem no charset da Gen 3: a letra ganha o til do ñ (ou do Ñ nas maiúsculas).
const TILDE_LETTERS: Record<string, [base: string, marked: string, plain: string]> = {
  ã: ["a", "ñ", "n"],
  õ: ["o", "ñ", "n"],
  Ã: ["A", "Ñ", "N"],
  Õ: ["O", "Ñ", "N"],
};

// Caracteres do português que não existem no charset da Gen 3 (charmap.txt): ã/õ caem na letra sem til se faltar o ñ.
// Aspas retas viram as tipográficas do jogo, travessões viram hífen. O resto cai na forma sem acento (NFD)
// e, se ainda faltar, vira espaço.
export const CHAR_FALLBACKS: Record<string, string> = {
  ã: "a",
  õ: "o",
  Ã: "A",
  Õ: "O",
  '"': "”",
  "–": "-",
  "—": "-",
  "´": "’",
  "`": "‘",
  "~": "-",
  "\t": " ",
  "₽": "¥",
};

const TOKEN = /\{(LV_2|LV|PK|MN|NO|SPACER|CLEAR_TO (\d+)|FONT ([\w-]+)|COLOR ([\w-]+)|CLEAR (\d+))\}/y;

const SPECIAL: Record<string, number> = { LV: 0x34, LV_2: 0x105, NO: 0x108, PK: 0x53, MN: 0x54, SPACER: 0x77 };

export function resolveChar(char: string, charmap: Record<string, number>): number | undefined {
  if (char in charmap) return charmap[char];
  const fallback = CHAR_FALLBACKS[char];
  if (fallback !== undefined && fallback in charmap) return charmap[fallback];
  const base = char.normalize("NFD").replace(/\p{Mn}/gu, "");
  if (base !== char && base in charmap) return charmap[base];
  return undefined;
}

/** Os emojis do Discord (os do app, "<:nome:id>", e os comuns), com o espaço que os separa do texto. */
const EMOJI = /(?:<a?:\w+:\d+>|\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)*)/gu;

/**
 * As mensagens do Discord também saem na tela do jogo, e a fonte dele não tem emoji: tira o emoji e o espaço que vinha
 * com ele ("📋 Missão" vira "Missão"). Os que a fonte tem (♂, ♀) ficam.
 */
export function withoutEmoji(text: string, charmap: Record<string, number>): string {
  if (!/[<\uFE0F\p{Extended_Pictographic}]/u.test(text)) return text;
  const gone = "\0";
  return text
    .replace(EMOJI, (emoji) => (resolveChar(emoji.replace(/\uFE0F/g, ""), charmap) === undefined ? gone : emoji))
    .replace(/\uFE0F/g, "")
    .replace(/(^|\n)(?: *\0)+ */g, "$1")
    .replace(/(?: *\0)+(?= *(?:\n|$|[.,!?:;)]))/g, "")
    .replace(/(?: *\0)+ */g, " ");
}

// Texto com marcação mínima: \n, {LV_2}, {NO}, {SPACER}, {CLEAR_TO n}, {CLEAR n}, {FONT id}, {COLOR nome}.
export function encodeText(source: string, charmap: Record<string, number>): TextToken[] {
  const text = withoutEmoji(source, charmap);
  const tokens: TextToken[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === "{") {
      TOKEN.lastIndex = i;
      const match = TOKEN.exec(text);
      if (match) {
        if (match[2]) tokens.push({ type: "clear-to", x: Number(match[2]) });
        else if (match[3]) tokens.push({ type: "font", font: match[3] });
        else if (match[4]) tokens.push({ type: "color", color: match[4] });
        else if (match[5]) tokens.push({ type: "clear", width: Number(match[5]) });
        else tokens.push({ type: "glyph", id: SPECIAL[match[1]!]! });
        i += match[0].length;
        continue;
      }
    }
    const char = String.fromCodePoint(text.codePointAt(i)!);
    i += char.length;
    if (char === "\n") {
      tokens.push({ type: "newline" });
      continue;
    }
    const tilde = TILDE_LETTERS[char];
    if (tilde && !(char in charmap) && tilde.every((part) => part in charmap)) {
      tokens.push({ type: "glyph", id: charmap[tilde[0]]!, mark: { glyph: charmap[tilde[1]]!, plain: charmap[tilde[2]]! } });
      continue;
    }
    tokens.push({ type: "glyph", id: resolveChar(char, charmap) ?? charmap[" "] ?? 0 });
  }
  return tokens;
}

export interface DrawTextOptions {
  fonts: Record<string, FontFace>;
  font: string;
  x: number;
  y: number;
  colors: TextColors;
  namedColors?: Record<string, Rgb>;
  lineSpacing?: number;
  clip?: { x: number; y: number; width: number; height: number };
}

function drawGlyph(target: RgbaImage, face: FontFace, id: number, x: number, y: number, colors: TextColors, clip: DrawTextOptions["clip"]): number {
  const width = face.widths[id] ?? 0;
  const cellX = (id % face.columns) * face.cellWidth;
  const cellY = Math.floor(id / face.columns) * face.cellHeight;
  for (let gy = 0; gy < face.glyphHeight; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const px = x + gx;
      const py = y + gy;
      if (clip && (px < clip.x || py < clip.y || px >= clip.x + clip.width || py >= clip.y + clip.height)) continue;
      const value = face.image.indices[(cellY + gy) * face.image.width + cellX + gx]!;
      // sFontHalfRowOffsets: 1 = cor do texto, 2 = sombra, 0 e 3 = fundo
      const color = value === 1 ? colors.fg : value === 2 ? colors.shadow : colors.bg;
      if (color) setPixel(target, px, py, color);
    }
  }
  return width;
}

function glyphPixel(face: FontFace, id: number, gx: number, gy: number): number {
  const cellX = (id % face.columns) * face.cellWidth;
  const cellY = Math.floor(id / face.columns) * face.cellHeight;
  return face.image.indices[(cellY + gy) * face.image.width + cellX + gx]!;
}

function drawMark(target: RgbaImage, face: FontFace, mark: GlyphMark, baseWidth: number, x: number, y: number, colors: TextColors, clip: DrawTextOptions["clip"]): void {
  const plainWidth = face.widths[mark.plain] ?? 0;
  let top = 0;
  while (top < face.glyphHeight && !Array.from({ length: plainWidth }, (_, gx) => glyphPixel(face, mark.plain, gx, top)).some((value) => value === 1 || value === 2)) top++;
  const width = face.widths[mark.glyph] ?? 0;
  const offset = Math.round((baseWidth - width) / 2);
  for (let gy = 0; gy < top; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const value = glyphPixel(face, mark.glyph, gx, gy);
      const color = value === 1 ? colors.fg : value === 2 ? colors.shadow : null;
      const px = x + offset + gx;
      const py = y + gy;
      if (!color || (clip && (px < clip.x || py < clip.y || px >= clip.x + clip.width || py >= clip.y + clip.height))) continue;
      setPixel(target, px, py, color);
    }
  }
}

// ClearTextSpan: pinta o fundo do trecho pulado (nada quando o fundo é transparente).
function fillSpan(target: RgbaImage, from: number, to: number, y: number, height: number, bg: Rgb | null, clip: DrawTextOptions["clip"]): void {
  if (!bg) return;
  for (let cx = from; cx < to; cx++) {
    for (let cy = 0; cy < height; cy++) {
      const inClip = !clip || (cx >= clip.x && cx < clip.x + clip.width && y + cy >= clip.y && y + cy < clip.y + clip.height);
      if (inClip) setPixel(target, cx, y + cy, bg);
    }
  }
}

// Segue RenderText (text.c): avança só a largura do glifo no alfabeto latino (letterSpacing é ignorado),
// quebra de linha volta ao x inicial e desce maxLetterHeight + lineSpacing.
export function drawText(target: RgbaImage, tokens: TextToken[], options: DrawTextOptions): { width: number; height: number } {
  let face = options.fonts[options.font]!;
  let colors = options.colors;
  let x = options.x;
  let y = options.y;
  let maxX = x;
  for (const token of tokens) {
    switch (token.type) {
      case "glyph":
        {
          const width = drawGlyph(target, face, token.id, x, y, colors, options.clip);
          if (token.mark) drawMark(target, face, token.mark, width, x, y, colors, options.clip);
          x += width;
        }
        break;
      case "newline":
        x = options.x;
        y += face.maxLetterHeight + (options.lineSpacing ?? 0);
        break;
      case "clear-to": {
        const to = options.x + token.x;
        if (to > x) {
          fillSpan(target, x, to, y, face.maxLetterHeight, colors.bg, options.clip);
          x = to;
        }
        break;
      }
      case "clear":
        fillSpan(target, x, x + token.width, y, face.maxLetterHeight, colors.bg, options.clip);
        x += token.width;
        break;
      case "font":
        face = options.fonts[token.font] ?? face;
        break;
      case "color": {
        const fg = options.namedColors?.[token.color];
        if (fg) colors = { ...colors, fg };
        break;
      }
    }
    maxX = Math.max(maxX, x);
  }
  return { width: maxX - options.x, height: y - options.y + face.maxLetterHeight };
}

// GetStringWidth para uma linha (maior linha quando há \n).
export function measureText(tokens: TextToken[], fonts: Record<string, FontFace>, font: string): number {
  let face = fonts[font]!;
  let x = 0;
  let max = 0;
  for (const token of tokens) {
    if (token.type === "glyph") x += face.widths[token.id] ?? 0;
    else if (token.type === "newline") x = 0;
    else if (token.type === "clear-to") x = Math.max(x, token.x);
    else if (token.type === "clear") x += token.width;
    else if (token.type === "font") face = fonts[token.font] ?? face;
    max = Math.max(max, x);
  }
  return max;
}
