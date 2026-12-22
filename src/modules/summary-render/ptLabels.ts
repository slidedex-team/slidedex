import { drawText, encodeText } from "../battle-render/font.js";
import { createImage, setPixel, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { relabel, type Relabel } from "../battle-render/relabel.js";
import type { SummaryContext } from "./common.js";

// Os rótulos que o FRLG traz desenhados nos tiles do fundo (NAME, TYPE, OT, ATTACK, POWER…) e os ícones de tipo
// (FIRE, WATER…) estão em inglês na ROM. Aqui eles são apagados e escritos de novo em português com a fonte
// pequena do jogo (FONT_SMALL, a mesma altura de 7 pixels): letra branca com contorno cinza nas pílulas e letra
// branca com sombra escura nos ícones de tipo.

/** Rótulo de uma pílula: a caixa onde o texto em inglês está (x, y, largura, altura) e a pílula (de, até). */
interface PillLabel {
  box: [number, number, number, number];
  pill: [number, number];
  text: string;
}

const PILL_LABELS: Record<"info" | "skills" | "egg" | "move-detail", PillLabel[]> = {
  info: [
    { box: [140, 23, 9, 7], pill: [124, 164], text: "Nº" },
    { box: [134, 38, 20, 7], pill: [124, 164], text: "NOME" },
    { box: [133, 53, 21, 7], pill: [124, 164], text: "TIPO" },
    { box: [139, 68, 10, 7], pill: [124, 164], text: "TREIN." },
    { box: [135, 83, 18, 7], pill: [124, 164], text: "ID" },
    { box: [134, 98, 20, 7], pill: [124, 164], text: "ITEM" },
    { box: [12, 104, 59, 7], pill: [5, 79], text: "ANOTAÇÕES" },
  ],
  skills: [
    { box: [141, 22, 9, 7], pill: [124, 166], text: "PS" },
    { box: [130, 40, 31, 7], pill: [124, 166], text: "ATAQUE" },
    { box: [128, 53, 34, 7], pill: [124, 166], text: "DEFESA" },
    { box: [131, 66, 28, 7], pill: [124, 166], text: "AT.ESP." },
    { box: [132, 79, 27, 7], pill: [124, 166], text: "DEF.ESP." },
    { box: [133, 92, 24, 7], pill: [124, 166], text: "VELOC." },
    { box: [20, 132, 34, 7], pill: [5, 68], text: "HABILIDADE" },
  ],
  egg: [
    { box: [134, 38, 20, 7], pill: [124, 164], text: "NOME" },
    { box: [131, 52, 26, 7], pill: [124, 164], text: "ESTADO" },
    { box: [12, 104, 59, 7], pill: [5, 79], text: "ANOTAÇÕES" },
  ],
  "move-detail": [
    { box: [11, 60, 25, 7], pill: [3, 44], text: "PODER" },
    { box: [8, 74, 31, 7], pill: [3, 44], text: "PRECIS." },
    { box: [10, 87, 30, 7], pill: [3, 44], text: "EFEITO" },
  ],
};

// A etiqueta "HP" da barra de vida (2 letras de 5x5, as duas linhas de cima mais claras): vira "PS".
const MINI_PS = ["##### #####", "##.## ##...", "##### #####", "##... ...##", "##... #####"];

const WHITE: Rgb = [255, 255, 255];

const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const pixel = (image: RgbaImage, x: number, y: number): Rgb => {
  const at = (y * image.width + x) * 4;
  return [image.data[at]!, image.data[at + 1]!, image.data[at + 2]!];
};

/** Primeira linha das maiúsculas na fonte pequena (os acentos ficam acima dela). */
function capTop(ctx: Pick<SummaryContext, "fonts">): number {
  const face = ctx.fonts.faces.small!;
  const id = encodeText("A", ctx.fonts.charmap).find((token) => token.type === "glyph");
  if (!id || id.type !== "glyph") return 0;
  const cellX = (id.id % face.columns) * face.cellWidth;
  const cellY = Math.floor(id.id / face.columns) * face.cellHeight;
  for (let y = 0; y < face.glyphHeight; y++) for (let x = 0; x < face.cellWidth; x++) if (face.image.indices[(cellY + y) * face.image.width + cellX + x] === 1) return y;
  return 0;
}

/** Texto da fonte pequena num bitmap à parte: 1 = letra, 2 = sombra (como os glifos do jogo). */
function rasterize(ctx: Pick<SummaryContext, "fonts">, text: string): { mask: Uint8Array; width: number; height: number; top: number } {
  const tokens = encodeText(text, ctx.fonts.charmap);
  const face = ctx.fonts.faces.small!;
  const canvas = createImage(text.length * face.cellWidth + 8, face.glyphHeight);
  const fg: Rgb = [1, 0, 0];
  const shadow: Rgb = [2, 0, 0];
  const { width } = drawText(canvas, tokens, { fonts: ctx.fonts.faces, font: "small", x: 0, y: 0, colors: { fg, shadow, bg: null } });
  const mask = new Uint8Array(width * face.glyphHeight);
  for (let y = 0; y < face.glyphHeight; y++) for (let x = 0; x < width; x++) mask[y * width + x] = canvas.data[(y * canvas.width + x) * 4]!;
  return { mask, width, height: face.glyphHeight, top: capTop(ctx) };
}

/** Largura de verdade da letra (sem a coluna de sombra da última letra). */
function inkWidth(raster: { mask: Uint8Array; width: number; height: number }): number {
  let right = 0;
  for (let y = 0; y < raster.height; y++) for (let x = 0; x < raster.width; x++) if (raster.mask[y * raster.width + x] === 1) right = Math.max(right, x + 1);
  return right;
}

/** Apaga os rótulos em inglês das pílulas e escreve em português, centralizado na pílula. */
export function relabelFrlg(ctx: SummaryContext, image: RgbaImage, page: string): void {
  if (page === "skills") {
    const back = pixel(image, 176, 33);
    const light = pixel(image, 171, 33);
    const dark = pixel(image, 171, 35);
    MINI_PS.forEach((row, y) => [...row].forEach((char, x) => char !== " " && setPixel(image, 171 + x, 33 + y, char === "#" ? (y < 2 ? light : dark) : back)));
  }
  const labels = PILL_LABELS[page as keyof typeof PILL_LABELS];
  if (!labels) return;
  for (const label of labels) {
    const [bx, by, bw, bh] = label.box;
    const [from, to] = label.pill;
    // a cor da pílula e das listras de cada linha vêm de uma coluna sem texto, entre a ponta da pílula e o texto
    const reference = bx - 2 > from + 2 ? bx - 2 : bx + bw + 1;
    const outline = pixel(image, reference, by + 2);
    for (let y = by - 1; y <= by + bh; y++) {
      const fill = pixel(image, reference, y);
      for (let x = bx - 1; x <= bx + bw; x++) setPixel(image, x, y, fill);
    }
    const raster = rasterize(ctx, label.text);
    const width = inkWidth(raster);
    const left = from + Math.round((to - from + 1 - width) / 2);
    const top = by - raster.top;
    const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < raster.width && y < raster.height && raster.mask[y * raster.width + x] === 1;
    for (let y = -1; y <= raster.height; y++)
      for (let x = -1; x <= raster.width; x++) {
        if (ink(x, y)) setPixel(image, left + x, top + y, WHITE);
        else if ([-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => ink(x + dx, y + dy)))) setPixel(image, left + x, top + y, outline);
      }
  }
}

const TYPE_NAMES: Record<string, string> = {
  normal: "NORMAL",
  fire: "FOGO",
  water: "ÁGUA",
  grass: "PLANTA",
  electric: "ELÉTR",
  ice: "GELO",
  fighting: "LUTA",
  poison: "VENENO",
  ground: "TERRA",
  flying: "VOADOR",
  psychic: "PSÍQUI",
  bug: "INSETO",
  rock: "PEDRA",
  ghost: "FANTAS",
  dragon: "DRAGÃO",
  steel: "AÇO",
  dark: "SOMBR",
  cool: "ESTILO",
  beauty: "BELEZA",
  cute: "FOFURA",
  smart: "ESPERT",
  tough: "FORÇA",
};

// cache por ícone de origem (FRLG e Emerald têm ícones do mesmo tamanho com desenhos diferentes)
const typeCache = new WeakMap<RgbaImage, RgbaImage>();
/** Sombra das letras dos ícones do Emerald (cinza claro, fora do teste de cor escura do FRLG). */
const EMERALD_TYPE_SHADOW: Rgb = [131, 123, 115];

/**
 * Ícone de tipo em português: o fundo colorido do ícone do jogo com o nome escrito de novo (letra branca e sombra
 * escura, como no original).
 */
export function translateTypeIcon(ctx: Pick<SummaryContext, "fonts">, type: string, icon: RgbaImage): RgbaImage {
  const name = TYPE_NAMES[type];
  if (!name) return icon;
  const cached = typeCache.get(icon);
  if (cached) return cached;
  const out: RgbaImage = { width: icon.width, height: icon.height, data: new Uint8Array(icon.data) };
  let shadow: Rgb = [65, 65, 65];
  const isText = (color: Rgb) => same(color, WHITE) || same(color, EMERALD_TYPE_SHADOW) || (color[0] < 90 && color[1] < 90 && color[2] < 90);
  for (let y = 1; y < icon.height - 1; y++) {
    // os ícones de duas cores (TERRA, VOADOR, AÇO…) têm uma cor em cima e outra embaixo: cada linha usa a cor de
    // fundo dela mesma
    const counts = new Map<string, { color: Rgb; count: number }>();
    for (let x = 0; x < icon.width; x++) {
      const color = pixel(icon, x, y);
      if (!icon.data[(y * icon.width + x) * 4 + 3] || isText(color)) continue;
      const entry = counts.get(color.join()) ?? { color, count: 0 };
      entry.count++;
      counts.set(color.join(), entry);
    }
    const base = [...counts.values()].sort((a, b) => b.count - a.count)[0]?.color;
    if (!base) continue;
    for (let x = 1; x < icon.width - 1; x++) {
      const color = pixel(out, x, y);
      if (!isText(color)) continue;
      if (!same(color, WHITE)) shadow = color;
      setPixel(out, x, y, base);
    }
  }
  const raster = rasterize(ctx, name);
  const width = inkWidth(raster) + 1;
  const left = Math.max(2, Math.floor((icon.width - width) / 2));
  // as maiúsculas começam na linha 2 dos ícones do FRLG (12 linhas) e na 4 dos do Emerald (16 linhas)
  const top = (icon.height === 16 ? 4 : 2) - raster.top;
  for (let y = 0; y < raster.height; y++)
    for (let x = 0; x < raster.width; x++) {
      const value = raster.mask[y * raster.width + x];
      const px = left + x;
      const py = top + y;
      if (px < 1 || py < 0 || px >= icon.width - 1 || py >= icon.height - 1 || !value) continue;
      setPixel(out, px, py, value === 1 ? WHITE : shadow);
    }
  typeCache.set(icon, out);
  return out;
}

// Emerald: os títulos das faixas (letra branca de sombra marrom, alinhados em x 98, linhas 24 a 31 da faixa). A
// referência de fundo é a última coluna da faixa, sempre sem texto.
const EMERALD_HEADER = { fg: [255, 255, 255] as Rgb, shadow: [115, 106, 98] as Rgb };
const emeraldHeader = (x: number, y: number, end: number, text: string): Relabel => ({ box: [x, y, end - x, 8], ref: end, text, top: y, ...EMERALD_HEADER });
const EMERALD_HEADERS: Record<string, Relabel[]> = {
  info: [emeraldHeader(98, 24, 177, "PERFIL"), emeraldHeader(98, 64, 177, "HABILIDADE"), emeraldHeader(98, 104, 177, "ANOTAÇÕES")],
  skills: [emeraldHeader(178, 24, 227, "FITA"), emeraldHeader(98, 48, 149, "ATRIBUTOS")],
  egg: [emeraldHeader(98, 24, 177, "PERFIL"), emeraldHeader(98, 64, 177, "ESTADO"), emeraldHeader(98, 104, 177, "ANOTAÇÕES")],
  moves: [emeraldHeader(98, 24, 177, "GOLPES"), emeraldHeader(98, 112, 177, "DESCRIÇÃO")],
  detail: [emeraldHeader(98, 24, 177, "GOLPES"), emeraldHeader(18, 112, 65, "EFEITO"), emeraldHeader(98, 112, 177, "DESCRIÇÃO")],
};

/** Troca os títulos em inglês das faixas do resumo do Emerald (PROFILE, ABILITY, TRAINER MEMO, RIBBON, STATS…). */
export function relabelEmerald(ctx: Pick<SummaryContext, "fonts">, image: RgbaImage, page: string): void {
  const key = page === "info" || page === "skills" || page === "egg" ? page : page.endsWith("-detail") ? "detail" : "moves";
  relabel(image, ctx.fonts, EMERALD_HEADERS[key]!);
}
