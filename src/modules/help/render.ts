import { drawText, encodeText, type FontFace, type TextToken } from "../battle-render/font.js";
import { createImage, encodePng, fillRect, setPixel, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { image } from "../campaign/render.js";
import { drawControls } from "../pokedex-render/index.js";

/**
 * A tela da AJUDA do FireRed (help_system_util.c), desenhada como o BG0 dela: o fundo azul de bg_tiles.gbapal, as barras
 * pretas dos lados (HS_ShowOrHideVerticalBlackBarsAlongSides), as linhas do topo e do rodapé (tiles 0x1F7/0x1F8 claras,
 * 0x1FB/0x1FC escuras), "AJUDA" no canto (HelpSystem_PrintTextInTopLeftCorner), os controles à direita
 * (HelpSystem_PrintTextRightAlign_Row52, fonte pequena alinhada em 0x7C), a janela principal (2,3) 26x16 tiles com a
 * lista (8 px de margem, linhas de 15 px), a caixa branca da descrição do tópico (2,14) 26x5 e as setas vermelhas de rolar
 * (0x1FE/0x1FD na coluna 28). HelpSystemRenderText: espaço de 4 px na fonte normal, \n quebra a linha.
 */

// graphics/help_system/bg_tiles.png (a paleta 0 de sPals)
const BLUE: Rgb = [0, 123, 197];
const DARK_BLUE: Rgb = [0, 106, 180];
const DEEP_BLUE: Rgb = [0, 74, 123];
const LIGHT_BLUE: Rgb = [16, 172, 222];
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
const DARK_GRAY: Rgb = [98, 98, 98];
const LIGHT_GRAY: Rgb = [213, 213, 205];
const RED: Rgb = [230, 8, 8];

/** A janela de texto (HS_ShowOrHideMainWindowText): 26x16 tiles em (2,3). */
export const HELP_WINDOW = { x: 16, y: 24, width: 208, height: 128 };
/** GetFontAttribute(FONT_NORMAL, FONTATTR_MAX_LETTER_HEIGHT) + 1. */
export const HELP_LINE = 15;
/** Itens à mostra no submenu (sub.maxShowed = 7) e onde a lista começa (sub.top = 21). */
export const HELP_ROWS = 7;
const SUB_TOP = 21;
/** A resposta começa no tile 0x9C0/32 = 3 linhas de tiles abaixo da pergunta, numa área de 26x13 tiles. */
export const HELP_ANSWER = { x: 16, y: 48, width: 208, height: 104 };
/** A caixa da descrição do tópico (HS_ShowOrHideToplevelTooltipWindow): 26x5 tiles em (2,14), texto em 2,6. */
const TOOLTIP = { x: 16, y: 112, width: 208, height: 40 };

export type HelpScreen =
  | { mode: "greeting"; text: string }
  | { mode: "topics"; items: string[]; cursor: number; description: string }
  | { mode: "list"; title: string; items: string[]; cursor: number }
  | { mode: "answer"; title: string; body: string };

const SYMBOLS: Record<string, number> = {
  PLUS: 0x104,
  CIRCLE_1: 0x10a,
  CIRCLE_2: 0x10b,
  CIRCLE_3: 0x10c,
  CIRCLE_4: 0x10d,
  CIRCLE_5: 0x10e,
  CIRCLE_6: 0x10f,
  CIRCLE_DOT: 0x115,
  TRIANGLE: 0x116,
  BIG_MULT_X: 0x117,
};
const SPACE = 4;

export interface HelpFonts {
  charmap: Record<string, number>;
  faces: Record<string, FontFace>;
}

/** HelpSystemRenderText: {CIRCLE_1}, {CIRCLE_DOT}... viram os símbolos de CHAR_EXTRA_SYMBOL e o espaço anda 4 px. */
export function helpTokens(text: string, fonts: HelpFonts): TextToken[] {
  const tokens: TextToken[] = [];
  for (const part of text.split(/(\{[A-Z_0-9]+\}| )/)) {
    if (!part) continue;
    if (part === " ") tokens.push({ type: "clear", width: SPACE });
    else if (/^\{[A-Z_0-9]+\}$/.test(part) && SYMBOLS[part.slice(1, -1)] !== undefined) tokens.push({ type: "glyph", id: SYMBOLS[part.slice(1, -1)]! });
    else tokens.push(...encodeText(part, fonts.charmap));
  }
  return tokens;
}

export function helpWidth(text: string, fonts: HelpFonts): number {
  let width = 0;
  for (const token of helpTokens(text, fonts)) {
    if (token.type === "glyph") width += fonts.faces.normal!.widths[token.id] ?? 0;
    else if (token.type === "clear") width += token.width;
  }
  return width;
}

/**
 * Quebra o texto na largura da janela: \n é quebra fixa; a linha que começa com {CIRCLE_n} continua 3 espaços para
 * dentro e a da tabela de tipos ({CIRCLE_DOT}: ...) alinha depois dos dois-pontos, como o jogo escreve.
 */
export function wrapHelpText(text: string, fonts: HelpFonts, width: number): string[] {
  const lines: string[] = [];
  for (const hard of text.split("\n")) {
    const lead = /^ */.exec(hard)![0];
    const indent = /^ *\{CIRCLE_\d\} /.test(hard) ? lead + "   " : /^ *\{(CIRCLE_DOT|TRIANGLE|BIG_MULT_X)\}: /.test(hard) ? lead + "    " : lead;
    let line = "";
    for (const word of hard.slice(lead.length).split(/ +/)) {
      const candidate = line ? line + " " + word : lead + word;
      if (!line || helpWidth(candidate, fonts) <= width) line = candidate;
      else {
        lines.push(line);
        line = indent + word;
      }
    }
    lines.push(line);
  }
  return lines;
}

function print(target: RgbaImage, fonts: HelpFonts, text: string, x: number, y: number, fg: Rgb, shadow: Rgb, clip = HELP_WINDOW): void {
  drawText(target, helpTokens(text, fonts), { fonts: fonts.faces, font: "normal", x, y, colors: { fg, shadow, bg: null }, clip });
}

/** HS_ShowOrHideScrollArrows: a seta de 8x8 (0x1FE para cima, 0x1FD para baixo) na cor 4. */
function arrow(target: RgbaImage, x: number, y: number, up: boolean): void {
  const rows = [8, 8, 6, 6, 4, 4, 2, 2];
  for (let row = 0; row < 8; row++) {
    const width = rows[up ? 7 - row : row]!;
    for (let i = 0; i < width; i++) setPixel(target, x + 4 - width / 2 + i, y + row, RED);
  }
}

function controls(screen: HelpScreen): string {
  if (screen.mode === "greeting") return "{A}PRÓXIMO";
  if (screen.mode === "topics") return "{UPDOWN}ESCOLHER {A}OK {B}SAIR";
  if (screen.mode === "list") return "{UPDOWN}ESCOLHER {A}OK {B}VOLTAR";
  return "{A}{B}VOLTAR";
}

export async function composeHelpScreen(screen: HelpScreen): Promise<RgbaImage> {
  const assets = await loadDefaultBattleAssets();
  const fonts = await assets.fontSet("firered-leafgreen");
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, BLUE);
  const answer = screen.mode === "answer";
  if (answer) fillRect(target, 8, 19, 224, 141, DARK_BLUE);
  // as linhas do topo (linha de tiles 2) e do rodapé (19): duas linhas escuras e uma clara, mais forte ao ler a resposta
  fillRect(target, 8, 16, 224, 2, DEEP_BLUE);
  fillRect(target, 8, 18, 224, 1, LIGHT_BLUE);
  fillRect(target, 8, 157, 224, 1, DARK_BLUE);
  fillRect(target, 8, 158, 224, 2, DEEP_BLUE);
  if (!answer) fillRect(target, 8, 157, 224, 1, DARK_BLUE);
  fillRect(target, 0, 0, 8, 160, BLACK);
  fillRect(target, 232, 0, 8, 160, BLACK);
  print(target, fonts, "AJUDA", 8 + 6, 2, WHITE, DARK_GRAY, { x: 8, y: 0, width: 56, height: 16 });
  await drawControls(target, controls(screen), fonts, { fg: WHITE, shadow: DARK_GRAY, bg: null }, image, { right: 104 + 0x7c, y: 2 });

  if (screen.mode === "greeting") {
    wrapHelpText(screen.text, fonts, HELP_WINDOW.width).forEach((line, i) => print(target, fonts, line, HELP_WINDOW.x, HELP_WINDOW.y + i * HELP_LINE, WHITE, DARK_GRAY));
  } else if (screen.mode === "topics") {
    // BuildMainTopicsListAndMoveToH00: a lista em left 0, top 4, e o ▶ do cursor
    screen.items.forEach((label, i) => print(target, fonts, label, HELP_WINDOW.x + 8, HELP_WINDOW.y + 4 + i * HELP_LINE, WHITE, DARK_GRAY));
    print(target, fonts, "▶", HELP_WINDOW.x, HELP_WINDOW.y + 4 + screen.cursor * HELP_LINE, WHITE, DARK_GRAY);
    fillRect(target, TOOLTIP.x, TOOLTIP.y, TOOLTIP.width, TOOLTIP.height, WHITE);
    wrapHelpText(screen.description, fonts, TOOLTIP.width - 4)
      .slice(0, 2)
      .forEach((line, i) => print(target, fonts, line, TOOLTIP.x + 2, TOOLTIP.y + 6 + i * HELP_LINE, DARK_GRAY, LIGHT_GRAY, TOOLTIP));
  } else if (screen.mode === "list") {
    print(target, fonts, screen.title, HELP_WINDOW.x, HELP_WINDOW.y, WHITE, DARK_GRAY);
    const cursor = Math.max(0, Math.min(screen.cursor, screen.items.length - 1));
    const top = Math.max(0, Math.min(cursor - Math.floor(HELP_ROWS / 2), screen.items.length - HELP_ROWS));
    screen.items.slice(top, top + HELP_ROWS).forEach((label, i) => print(target, fonts, label, HELP_WINDOW.x + 8, HELP_WINDOW.y + SUB_TOP + i * HELP_LINE, WHITE, DARK_GRAY));
    print(target, fonts, "▶", HELP_WINDOW.x, HELP_WINDOW.y + SUB_TOP + (cursor - top) * HELP_LINE, WHITE, DARK_GRAY);
    // HS_UpdateMenuScrollArrows: com mais de 7 itens, a de cima quando há itens acima e a de baixo quando há abaixo
    if (top > 0) arrow(target, 224, 24, true);
    if (top + HELP_ROWS < screen.items.length) arrow(target, 224, 144, false);
  } else {
    // HelpSystem_PrintQuestionAndAnswerPair: a pergunta no alto e a resposta 3 linhas de tiles abaixo, sobre o azul escuro
    print(target, fonts, screen.title, HELP_WINDOW.x, HELP_WINDOW.y, WHITE, DARK_GRAY);
    wrapHelpText(screen.body, fonts, HELP_ANSWER.width).forEach((line, i) => print(target, fonts, line, HELP_ANSWER.x, HELP_ANSWER.y + i * HELP_LINE, WHITE, DARK_GRAY, HELP_ANSWER));
  }
  return target;
}

export async function renderHelpScreen(screen: HelpScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeHelpScreen(screen), scale);
}

export async function helpFonts(): Promise<HelpFonts> {
  return (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
}
