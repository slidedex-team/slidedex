import type { DecompRepo } from "../decomp/source.js";
import { arrayBody, stripComments } from "../decomp/cparse.js";

export type BattleFontId = "small" | "normal" | "normal-copy-1" | "narrow";

export interface BattleFontFace {
  image: string;
  widths: string;
  cellWidth: 8 | 16;
  cellHeight: 16;
  columns: number;
  glyphHeight: number;
  maxLetterHeight: number;
}

export interface BattleFonts {
  charmap: string;
  faces: Partial<Record<BattleFontId, BattleFontFace>>;
}

export interface FontSource {
  id: BattleFontId;
  png: string;
  widthsFile: string;
  widthsArray: string;
  cellWidth: 8 | 16;
  glyphHeight: number;
  maxLetterHeight: number;
}

// Larguras, alturas (gGlyphInfo.height / gCurGlyph.height) e maxLetterHeight (gFontInfos / sFontInfos)
// conferidos em pokefirered src/text.c + src/new_menu_helpers.c e pokeemerald src/text.c + src/fonts.c.
export const FONT_SOURCES: Record<DecompRepo, FontSource[]> = {
  pokefirered: [
    { id: "small", png: "graphics/fonts/latin_small.png", widthsFile: "src/text.c", widthsArray: "sFontSmallLatinGlyphWidths", cellWidth: 8, glyphHeight: 13, maxLetterHeight: 13 },
    { id: "normal-copy-1", png: "graphics/fonts/latin_normal.png", widthsFile: "src/text.c", widthsArray: "sFontNormalCopy1LatinGlyphWidths", cellWidth: 16, glyphHeight: 14, maxLetterHeight: 14 },
    { id: "normal", png: "graphics/fonts/latin_normal.png", widthsFile: "src/text.c", widthsArray: "sFontNormalLatinGlyphWidths", cellWidth: 16, glyphHeight: 14, maxLetterHeight: 14 },
  ],
  pokeemerald: [
    { id: "small", png: "graphics/fonts/latin_small.png", widthsFile: "src/fonts.c", widthsArray: "gFontSmallLatinGlyphWidths", cellWidth: 16, glyphHeight: 13, maxLetterHeight: 12 },
    { id: "normal", png: "graphics/fonts/latin_normal.png", widthsFile: "src/fonts.c", widthsArray: "gFontNormalLatinGlyphWidths", cellWidth: 16, glyphHeight: 15, maxLetterHeight: 16 },
    { id: "narrow", png: "graphics/fonts/latin_narrow.png", widthsFile: "src/fonts.c", widthsArray: "gFontNarrowLatinGlyphWidths", cellWidth: 16, glyphHeight: 15, maxLetterHeight: 16 },
  ],
};

export function parseGlyphWidths(source: string, arrayName: string): number[] {
  const body = arrayBody(stripComments(source), arrayName);
  return body
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => {
      const n = Number(value);
      if (!Number.isInteger(n)) throw new Error(`${arrayName}: largura inválida "${value}"`);
      return n;
    });
}

const CHARMAP_ENTRY = /^'(\\'|[^'])'\s*=\s*([0-9A-Fa-f]{2})\s*$/;

// Só a parte latina do charmap.txt (o bloco japonês reaproveita os mesmos bytes e vem depois).
export function parseCharmap(text: string): Record<string, number> {
  const map: Record<string, number> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/@.*$/, "").trim();
    const match = CHARMAP_ENTRY.exec(line);
    if (!match) continue;
    const char = match[1] === "\\'" ? "'" : match[1]!;
    const code = char.codePointAt(0)!;
    if (code >= 0x2e80 && code !== 0x2025 && code !== 0x22ef) continue;
    if (char in map) continue;
    map[char] = parseInt(match[2]!, 16);
  }
  return map;
}

// Glifos especiais usados na interface de batalha (charmap.txt: LV = 34, LV_2 = F9 05 -> 0x100 | 0x05).
export const SPECIAL_GLYPHS = { "{LV}": 0x34, "{LV_2}": 0x105, "{PK}": 0x53, "{MN}": 0x54 } as const;
