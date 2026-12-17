import opentype, { type Path } from "opentype.js";
import { loadDefaultBattleAssets } from "../modules/battle-render/scene.js";
import type { FontFace } from "../modules/battle-render/font.js";

/**
 * A fonte do FireRed como fonte do site: cada pixel do glifo (só a cor do texto; a sombra vem do CSS, como no jogo)
 * vira um quadradinho de 64 unidades, então em 16 px (ou 32, 48…) cada pixel do GBA cai em pixels inteiros da tela.
 * Gerada ao ligar o site, a partir dos arquivos do jogo (não vai para o repositório).
 */
const PX = 64;
const BASELINE = 12;

// ã/õ não existem na Gen 3: a letra ganha o til do ñ (como o encodeText faz nas imagens)
const TILDES: Record<string, [string, string, string]> = { ã: ["a", "ñ", "n"], õ: ["o", "ñ", "n"], Ã: ["A", "Ñ", "N"], Õ: ["O", "Ñ", "N"] };

function pixels(face: FontFace, id: number): boolean[][] {
  const width = face.widths[id] ?? 0;
  const cellX = (id % face.columns) * face.cellWidth;
  const cellY = Math.floor(id / face.columns) * face.cellHeight;
  return Array.from({ length: face.glyphHeight }, (_, y) => Array.from({ length: width }, (_, x) => face.image.indices[(cellY + y) * face.image.width + cellX + x] === 1));
}

function outline(grid: boolean[][]): Path {
  const path = new opentype.Path();
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      if (!row[x]) {
        x++;
        continue;
      }
      let end = x;
      while (end < row.length && row[end]) end++;
      const top = (BASELINE - y) * PX;
      const bottom = top - PX;
      // sentido horário (contorno de fora no TrueType)
      path.moveTo(x * PX, bottom);
      path.lineTo(x * PX, top);
      path.lineTo(end * PX, top);
      path.lineTo(end * PX, bottom);
      path.close();
      x = end;
    }
  });
  return path;
}

let built: Promise<Buffer | undefined> | undefined;

export function gameFont(): Promise<Buffer | undefined> {
  built ??= (async () => {
    const fonts = await (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
    const face = fonts.faces.normal!;
    const glyphs = [new opentype.Glyph({ name: ".notdef", unicode: 0, advanceWidth: 6 * PX, path: new opentype.Path() })];
    const add = (char: string, grid: boolean[][], width: number) => {
      const code = char.codePointAt(0)!;
      glyphs.push(new opentype.Glyph({ name: "u" + code.toString(16).toUpperCase(), unicode: code, advanceWidth: width * PX, path: outline(grid) }));
    };
    for (const [char, id] of Object.entries(fonts.charmap)) {
      if ([...char].length !== 1 || char === "\n") continue;
      add(char, pixels(face, id), face.widths[id] ?? 6);
    }
    for (const [char, [base, marked, plain]] of Object.entries(TILDES)) {
      const [b, m, p] = [fonts.charmap[base], fonts.charmap[marked], fonts.charmap[plain]];
      if (b === undefined || m === undefined || p === undefined || fonts.charmap[char] !== undefined) continue;
      const grid = pixels(face, b);
      const plainGrid = pixels(face, p);
      let top = 0;
      while (top < plainGrid.length && !plainGrid[top]!.some(Boolean)) top++;
      const mark = pixels(face, m);
      const offset = Math.round(((face.widths[b] ?? 0) - (face.widths[m] ?? 0)) / 2);
      for (let y = 0; y < top; y++) mark[y]!.forEach((on, x) => on && grid[y] && x + offset >= 0 && x + offset < grid[y]!.length && (grid[y]![x + offset] = true));
      add(char, grid, face.widths[b] ?? 6);
    }
    const font = new opentype.Font({ familyName: "SlideDex GBA", styleName: "Regular", unitsPerEm: 16 * PX, ascender: BASELINE * PX, descender: -(16 - BASELINE) * PX, glyphs });
    return Buffer.from(font.toArrayBuffer());
  })().catch((error: unknown) => {
    console.error("[site] não consegui montar a fonte do jogo", error);
    return undefined;
  });
  return built;
}
