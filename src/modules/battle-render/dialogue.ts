import { drawText, encodeText, measureText } from "./font.js";
import { blit, createImage, fillRect, type Rgb, type RgbaImage } from "./image.js";
import type { BattleAssets, LoadedFonts } from "./assets.js";

const WHITE: Rgb = [255, 255, 255];
const DARK_GRAY: Rgb = [98, 98, 98];
const LIGHT_GRAY: Rgb = [213, 213, 205];
/** Miolo da caixa de mensagem do campo (DrawDialogueFrame) e da voz do Poké Dude e do velhinho (B_WIN_OAK_OLD_MAN). */
export const MESSAGE_WINDOW = { left: 2, top: 15, width: 26, height: 4 } as const;
// ROW de 16 pixels entre as linhas (lineSpacing do texto do campo)
const ROW = 16;

function vflip(source: RgbaImage): RgbaImage {
  const out = createImage(source.width, source.height);
  const stride = source.width * 4;
  for (let y = 0; y < source.height; y++) out.data.set(source.data.subarray(y * stride, (y + 1) * stride), (source.height - 1 - y) * stride);
  return out;
}

/**
 * WindowFunc_DrawDialogueFrame (LoadMenuMessageWindowGfx): a moldura de mensagem em volta do miolo de 26x4 tiles em
 * 2,15 e até 2 linhas de texto cinza-escuro (paleta padrão dos menus: cor 2 com sombra 3).
 */
export async function drawMessageWindow(target: RgbaImage, assets: BattleAssets, fonts: LoadedFonts, lines: string): Promise<void> {
  const tiles = await assets.image("assets/pc/message.png");
  const { left, top, width } = MESSAGE_WINDOW;
  const tile = (index: number, x: number, y: number, flipped = false) => {
    const piece = createImage(8, 8);
    blit(piece, tiles, 0, 0, { sx: index * 8, sy: 0, width: 8, height: 8 });
    blit(target, flipped ? vflip(piece) : piece, x * 8, y * 8);
  };
  const edge = (row: number, ids: [number, number, number, number, number], flipped: boolean) => {
    tile(ids[0], left - 2, row, flipped);
    tile(ids[1], left - 1, row, flipped);
    for (let x = left; x < left + width; x++) tile(ids[2], x, row, flipped);
    tile(ids[3], left + width, row, flipped);
    tile(ids[4], left + width + 1, row, flipped);
  };
  const side = (row: number, ids: [number, number, number, number], flipped: boolean) => {
    tile(ids[0], left - 2, row, flipped);
    tile(ids[1], left - 1, row, flipped);
    tile(ids[2], left + width, row, flipped);
    tile(ids[3], left + width + 1, row, flipped);
  };
  edge(top - 1, [0, 1, 2, 3, 4], false);
  side(top, [5, 6, 8, 9], false);
  side(top + 1, [10, 11, 12, 13], false);
  side(top + 2, [10, 11, 12, 13], true);
  side(top + 3, [5, 6, 8, 9], true);
  edge(top + 4, [0, 1, 2, 3, 4], true);
  fillRect(target, left * 8, top * 8, width * 8, 32, WHITE);
  const face = fonts.faces.normal!;
  drawText(target, encodeText(lines, fonts.charmap), { fonts: fonts.faces, font: "normal", x: left * 8, y: top * 8 + 1, colors: { fg: DARK_GRAY, shadow: LIGHT_GRAY, bg: null }, lineSpacing: ROW - face.maxLetterHeight });
}

/**
 * Quebra um texto nas caixas de 2 linhas que cabem na janela de mensagem: cada parágrafo começa numa caixa nova (\p)
 * e "\n" força uma linha nova dentro dele.
 */
export function messageBoxes(fonts: LoadedFonts, paragraphs: string[]): string[] {
  const fits = (line: string) => measureText(encodeText(line, fonts.charmap), fonts.faces, "normal") <= MESSAGE_WINDOW.width * 8;
  const boxes: string[] = [];
  for (const paragraph of paragraphs) {
    const lines: string[] = [];
    for (const forced of paragraph.split("\n")) {
      let line = "";
      for (const word of forced.split(/\s+/).filter(Boolean)) {
        const candidate = line ? line + " " + word : word;
        if (!line || fits(candidate)) line = candidate;
        else {
          lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);
    }
    // uma última linha sozinha vem com a anterior em cima, como quando a janela rola (\l)
    for (let i = 0; i < lines.length; i += 2) boxes.push((i > 0 && i === lines.length - 1 ? lines.slice(i - 1, i + 1) : lines.slice(i, i + 2)).join("\n"));
  }
  return boxes;
}

/** BeginNormalPaletteFade até coeff/16 de preto (cada canal em 5 bits, como no GBA). */
export function fadeToBlack(target: RgbaImage, coeff: number, area = { x: 0, y: 0, width: target.width, height: target.height }): void {
  for (let y = area.y; y < area.y + area.height; y++) {
    for (let x = area.x; x < area.x + area.width; x++) {
      const i = (y * target.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const five = target.data[i + c]! >> 3;
        const faded = five - ((five * coeff) >> 4);
        target.data[i + c] = (faded << 3) | (faded >> 2);
      }
    }
  }
}
