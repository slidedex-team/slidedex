import { loadDefaultBattleAssets } from "../modules/battle-render/scene.js";
import type { FontFace } from "../modules/battle-render/font.js";

/**
 * A fonte do FireRed como fonte do site: cada pixel do glifo (só a cor do texto; a sombra vem do CSS, como no jogo)
 * vira um quadradinho de 64 unidades, então em 16 px (ou 32, 48…) cada pixel do GBA cai em pixels inteiros da tela.
 * Gerada ao ligar o site, a partir dos arquivos do jogo (não vai para o repositório). O TrueType é montado aqui mesmo,
 * sem dependência: os glifos são só retângulos.
 */
const PX = 64;
const BASELINE = 12;
const EM = 16 * PX;

// ã/õ não existem na Gen 3: a letra ganha o til do ñ (como o encodeText faz nas imagens)
const TILDES: Record<string, [string, string, string]> = { ã: ["a", "ñ", "n"], õ: ["o", "ñ", "n"], Ã: ["A", "Ñ", "N"], Õ: ["O", "Ñ", "N"] };

/**
 * Sinais que o jogo tem com outro nome no charmap (pokefirered charmap.txt): o ¥ (0xB7, linha 90) é desenhado como o símbolo
 * do Pokédollar, e as setas são UP_ARROW, DOWN_ARROW, LEFT_ARROW e RIGHT_ARROW (0x79 a 0x7C, linhas 59 a 62).
 */
const GAME_GLYPHS: Record<string, number> = { "₽": 0xb7, "↑": 0x79, "↓": 0x7a, "←": 0x7b, "→": 0x7c };

/**
 * Os sinais que o charset da Gen 3 não tem e o site usa, desenhados na grade do jogo: traço de 1 pixel, maiúsculas da linha 3 à
 * 10 (como o A e o H), parênteses da 1 à 12, e a última coluna vazia para o espaço entre letras (a sombra vem do CSS).
 * A chave é a linha da primeira fileira; cada fileira tem a largura do caractere, "#" é pixel aceso.
 */
const DRAWN: Record<string, [number, string[]]> = {
  "#": [3, [".#.#..", ".#.#..", "#####.", ".#.#..", ".#.#..", "#####.", ".#.#..", ".#.#.."]],
  '"': [1, ["#.#.", "#.#.", "#.#."]],
  "*": [4, ["..#...", "#.#.#.", ".###..", "#.#.#.", "..#..."]],
  "@": [3, ["..###...", ".#...#..", "#..##.#.", "#.#.#.#.", "#.#.#.#.", "#..###..", ".#......", "..####.."]],
  _: [12, ["#####."]],
  "[": [1, [".##.", ".#..", ".#..", ".#..", ".#..", ".#..", ".#..", ".#..", ".#..", ".#..", ".#..", ".##."]],
  "]": [1, [".##.", "..#.", "..#.", "..#.", "..#.", "..#.", "..#.", "..#.", "..#.", "..#.", "..#.", ".##."]],
  "{": [1, ["..##.", "..#..", "..#..", "..#..", "..#..", ".#...", "..#..", "..#..", "..#..", "..#..", "..#..", "..##."]],
  "}": [1, [".##..", "..#..", "..#..", "..#..", "..#..", "...#.", "..#..", "..#..", "..#..", "..#..", "..#..", ".##.."]],
  "|": [1, [".#.", ".#.", ".#.", ".#.", ".#.", ".#.", ".#.", ".#.", ".#.", ".#.", ".#.", ".#."]],
  "\\": [1, ["#.....", "#.....", ".#....", ".#....", "..#...", "..#...", "...#..", "...#..", "....#.", "....#."]],
  "~": [5, [".##..#.", "#..##.."]],
  "^": [2, ["..#...", ".#.#..", "#...#."]],
  "`": [1, ["#..", ".#."]],
  "–": [6, ["######."]],
  "—": [6, ["#########."]],
  "°": [1, [".##..", "#..#.", "#..#.", ".##.."]],
  "«": [5, ["..#..#.", ".#..#..", "#..#...", ".#..#..", "..#..#."]],
  "»": [5, ["#..#...", ".#..#..", "..#..#.", ".#..#..", "#..#..."]],
  "€": [3, ["..###..", ".#...#.", "####...", ".#.....", "####...", ".#.....", ".#...#.", "..###.."]],
  "£": [3, ["..###..", ".#...#.", ".#.....", "####...", ".#.....", ".#.....", ".#.....", "######."]],
  "©": [2, ["..####...", ".#....#..", "#..##..#.", "#.#....#.", "#.#....#.", "#..##..#.", ".#....#..", "..####..."]],
};

function drawn(top: number, rows: string[]): boolean[][] {
  const width = rows[0]!.length;
  return Array.from({ length: 14 }, (_, y) => Array.from({ length: width }, (_, x) => rows[y - top]?.[x] === "#"));
}

function pixels(face: FontFace, id: number): boolean[][] {
  const width = face.widths[id] ?? 0;
  const cellX = (id % face.columns) * face.cellWidth;
  const cellY = Math.floor(id / face.columns) * face.cellHeight;
  return Array.from({ length: face.glyphHeight }, (_, y) => Array.from({ length: width }, (_, x) => face.image.indices[(cellY + y) * face.image.width + cellX + x] === 1));
}

export interface Glyph {
  code: number;
  advance: number;
  /** Retângulos em unidades da fonte: [x0, y0, x1, y1], y para cima. */
  boxes: [number, number, number, number][];
}

function boxes(grid: boolean[][]): Glyph["boxes"] {
  const list: Glyph["boxes"] = [];
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      if (!row[x]) {
        x++;
        continue;
      }
      let end = x;
      while (end < row.length && row[end]) end++;
      const top = (BASELINE - y) * PX;
      list.push([x * PX, top - PX, end * PX, top]);
      x = end;
    }
  });
  return list;
}

class Writer {
  private readonly parts: number[] = [];
  u8(value: number) {
    this.parts.push(value & 0xff);
    return this;
  }
  u16(value: number) {
    return this.u8(value >> 8).u8(value);
  }
  i16(value: number) {
    return this.u16(value < 0 ? value + 0x10000 : value);
  }
  u32(value: number) {
    return this.u16(Math.floor(value / 0x10000) & 0xffff).u16(value & 0xffff);
  }
  bytes(list: Iterable<number>) {
    for (const value of list) this.u8(value);
    return this;
  }
  get length() {
    return this.parts.length;
  }
  buffer() {
    return Buffer.from(this.parts);
  }
}

function checksum(data: Buffer): number {
  let sum = 0;
  for (let index = 0; index < data.length; index += 4) sum = (sum + ((data[index] ?? 0) * 0x1000000 + (data[index + 1] ?? 0) * 0x10000 + (data[index + 2] ?? 0) * 0x100 + (data[index + 3] ?? 0))) % 0x100000000;
  return sum;
}

/** O arquivo TrueType com os glifos (o primeiro é o .notdef, vazio). */
export function buildTrueType(family: string, glyphs: Glyph[]): Buffer {
  const all: Glyph[] = [{ code: -1, advance: 6 * PX, boxes: [] }, ...glyphs.filter((glyph) => glyph.code > 0 && glyph.code <= 0xffff).sort((a, b) => a.code - b.code)];
  const glyf = new Writer();
  const loca: number[] = [];
  let maxPoints = 0;
  let maxContours = 0;
  const bounds = { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };
  for (const glyph of all) {
    loca.push(glyf.length);
    if (!glyph.boxes.length) continue;
    const xMin = Math.min(...glyph.boxes.map((box) => box[0]));
    const yMin = Math.min(...glyph.boxes.map((box) => box[1]));
    const xMax = Math.max(...glyph.boxes.map((box) => box[2]));
    const yMax = Math.max(...glyph.boxes.map((box) => box[3]));
    Object.assign(bounds, { xMin: Math.min(bounds.xMin, xMin), yMin: Math.min(bounds.yMin, yMin), xMax: Math.max(bounds.xMax, xMax), yMax: Math.max(bounds.yMax, yMax) });
    maxContours = Math.max(maxContours, glyph.boxes.length);
    maxPoints = Math.max(maxPoints, glyph.boxes.length * 4);
    glyf.i16(glyph.boxes.length).i16(xMin).i16(yMin).i16(xMax).i16(yMax);
    glyph.boxes.forEach((_, index) => glyf.u16(index * 4 + 3));
    glyf.u16(0);
    // sentido horário (contorno de fora no TrueType): embaixo à esquerda, em cima à esquerda, em cima à direita, embaixo à direita
    const points = glyph.boxes.flatMap(([x0, y0, x1, y1]) => [[x0, y0], [x0, y1], [x1, y1], [x1, y0]] as const);
    points.forEach(() => glyf.u8(0x01));
    let last = 0;
    for (const [x] of points) glyf.i16(x - last), (last = x);
    last = 0;
    for (const [, y] of points) glyf.i16(y - last), (last = y);
    while (glyf.length % 4) glyf.u8(0);
  }
  loca.push(glyf.length);

  const head = new Writer()
    .u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5).u16(0x000b).u16(EM)
    .u32(0).u32(0).u32(0).u32(0)
    .i16(bounds.xMin).i16(bounds.yMin).i16(bounds.xMax).i16(bounds.yMax)
    .u16(0).u16(8).i16(2).i16(1).i16(0);
  const maxAdvance = Math.max(...all.map((glyph) => glyph.advance));
  const ascender = BASELINE * PX;
  const descender = -(16 - BASELINE) * PX;
  const hhea = new Writer().u32(0x00010000).i16(ascender).i16(descender).i16(0).u16(maxAdvance).i16(bounds.xMin).i16(0).i16(bounds.xMax).i16(1).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).u16(all.length);
  const maxp = new Writer().u32(0x00010000).u16(all.length).u16(maxPoints).u16(maxContours).u16(0).u16(0).u16(2).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);
  const hmtx = new Writer();
  for (const glyph of all) hmtx.u16(glyph.advance).i16(glyph.boxes.length ? Math.min(...glyph.boxes.map((box) => box[0])) : 0);
  const locaTable = new Writer();
  for (const offset of loca) locaTable.u32(offset);

  // cmap formato 4 (um segmento por letra) e o fim 0xFFFF
  const mapped = all.slice(1);
  const segments = [...mapped.map((glyph, index) => ({ code: glyph.code, delta: (index + 1 - glyph.code + 0x10000) % 0x10000 })), { code: 0xffff, delta: 1 }];
  const segX2 = segments.length * 2;
  const searchRange = 2 ** Math.floor(Math.log2(segments.length)) * 2;
  const sub = new Writer().u16(4).u16(16 + segments.length * 8).u16(0).u16(segX2).u16(searchRange).u16(Math.log2(searchRange / 2)).u16(segX2 - searchRange);
  segments.forEach((segment) => sub.u16(segment.code));
  sub.u16(0);
  segments.forEach((segment) => sub.u16(segment.code));
  segments.forEach((segment) => sub.u16(segment.delta));
  segments.forEach(() => sub.u16(0));
  const cmap = new Writer().u16(0).u16(1).u16(3).u16(1).u32(12).bytes(sub.buffer());

  const firstCode = mapped[0]?.code ?? 0x20;
  const lastCode = mapped.at(-1)?.code ?? 0x20;
  const os2 = new Writer()
    .u16(4).i16(Math.round(all.reduce((sum, glyph) => sum + glyph.advance, 0) / all.length)).u16(400).u16(5).u16(0)
    .i16(EM / 2).i16(EM / 2).i16(0).i16(EM / 8).i16(EM / 2).i16(EM / 2).i16(0).i16(EM / 2).i16(PX).i16(4 * PX).i16(0)
    .bytes(new Array(10).fill(0)).u32(1).u32(0).u32(0).u32(0).bytes([..."SDEX"].map((char) => char.charCodeAt(0)))
    .u16(0x40).u16(Math.min(firstCode, 0xffff)).u16(Math.min(lastCode, 0xffff))
    .i16(ascender).i16(descender).i16(0).u16(ascender).u16(-descender).u32(1).u32(0)
    .i16(7 * PX).i16(10 * PX).u16(0).u16(0x20).u16(0);

  const names: [number, string][] = [[1, family], [2, "Regular"], [3, family + " Regular"], [4, family + " Regular"], [5, "Version 1.0"], [6, family.replace(/\s+/g, "") + "-Regular"]];
  const strings = names.map(([, text]) => Buffer.from(text, "utf16le").swap16());
  const name = new Writer().u16(0).u16(names.length).u16(6 + names.length * 12);
  let offset = 0;
  names.forEach(([id], index) => {
    name.u16(3).u16(1).u16(0x409).u16(id).u16(strings[index]!.length).u16(offset);
    offset += strings[index]!.length;
  });
  for (const text of strings) name.bytes(text);
  const post = new Writer().u32(0x00030000).u32(0).i16(-PX).i16(PX).u32(0).u32(0).u32(0).u32(0).u32(0);

  const tables: [string, Buffer][] = (
    [["OS/2", os2], ["cmap", cmap], ["glyf", glyf], ["head", head], ["hhea", hhea], ["hmtx", hmtx], ["loca", locaTable], ["maxp", maxp], ["name", name], ["post", post]] as [string, Writer][]
  ).map(([tag, writer]) => [tag, writer.buffer()]);
  const count = tables.length;
  const range = 2 ** Math.floor(Math.log2(count)) * 16;
  const header = new Writer().u32(0x00010000).u16(count).u16(range).u16(Math.log2(range / 16)).u16(count * 16 - range);
  let position = 12 + count * 16;
  const body: Buffer[] = [];
  let headAt = 0;
  for (const [tag, data] of tables) {
    if (tag === "head") headAt = position;
    header.bytes([...tag].map((char) => char.charCodeAt(0))).u32(checksum(data)).u32(position).u32(data.length);
    const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
    body.push(padded);
    position += padded.length;
  }
  const file = Buffer.concat([header.buffer(), ...body]);
  file.writeUInt32BE((0xb1b0afba - checksum(file) + 0x100000000) % 0x100000000, headAt + 8);
  return file;
}

let built: Promise<Buffer | undefined> | undefined;

export function gameFont(): Promise<Buffer | undefined> {
  built ??= gameGlyphs().then((glyphs) => buildTrueType("SlideDex GBA", glyphs)).catch((error: unknown) => {
    console.error("[site] não consegui montar a fonte do jogo", error);
    return undefined;
  });
  return built;
}

/** Os glifos da fonte do site: os do charmap do jogo, os sinais com outro nome no charmap, os desenhados aqui e o ã/õ. */
export async function gameGlyphs(): Promise<Glyph[]> {
  const fonts = await (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
  const face = fonts.faces.normal!;
  const glyphs: Glyph[] = [];
  const add = (char: string, grid: boolean[][], width: number) => glyphs.push({ code: char.codePointAt(0)!, advance: width * PX, boxes: boxes(grid) });
  for (const [char, id] of Object.entries(fonts.charmap)) {
    if ([...char].length !== 1 || char === "\n") continue;
    add(char, pixels(face, id), face.widths[id] ?? 6);
  }
  for (const [char, id] of Object.entries(GAME_GLYPHS)) if (fonts.charmap[char] === undefined) add(char, pixels(face, id), face.widths[id] ?? 6);
  for (const [char, [top, rows]] of Object.entries(DRAWN)) if (fonts.charmap[char] === undefined) add(char, drawn(top, rows), rows[0]!.length);
  // o espaço que não quebra (o Intl usa em números e datas) é o espaço do jogo
  if (fonts.charmap[" "] !== undefined) add("\u00a0", pixels(face, fonts.charmap[" "]), face.widths[fonts.charmap[" "]] ?? 6);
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
  return glyphs;
}
