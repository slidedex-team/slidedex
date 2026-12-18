import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, cloneImage, createImage, cropImage, encodePng, fillRect, setPixel, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { createRenderContext, loadDefaultBattleAssets } from "../battle-render/scene.js";
import { encodeGif } from "../battle-anim/gif.js";
import { image } from "../campaign/render.js";

/**
 * As telas da Union Room desenhadas como no FireRed: a sala de bate-papo (union_room_chat_display.c) e a tela de
 * comunicação sem fio (wireless_communication_status_screen.c), com os gráficos de assets/union-room
 * (tools/scraper/unionRoom/scrapeUnionRoom.ts).
 */

const DIR = "assets/union-room/";

// ---------------------------------------------------------------------------
// Bate-papo

/** messages.pal (paleta 15 da janela 0): a cor 0 é o fundo do GBA, a 1 o fundo da janela. */
const BACKDROP: Rgb = [156, 197, 98];
const WINDOW_FILL: Rgb = [246, 246, 255];
/**
 * PrintTextOnWin0Colorized: letra = cor colorIdx * 2 + 2 e sombra = colorIdx * 2 + 3 da messages.pal, com colorIdx =
 * o multiplayerId de quem mandou (0 é o líder): preto, verde, azul, vermelho e laranja.
 */
export const CHAT_COLORS: { fg: Rgb; shadow: Rgb }[] = [
  { fg: [0, 0, 0], shadow: [205, 205, 230] },
  { fg: [49, 213, 0], shadow: [222, 230, 213] },
  { fg: [0, 0, 255], shadow: [205, 213, 222] },
  { fg: [255, 0, 0], shadow: [222, 213, 197] },
  { fg: [255, 189, 0], shadow: [230, 230, 222] },
];
/** sWindowTemplates[0]: a janela das mensagens no BG3 (21 x 19 tiles em 8,1); cada linha tem 15 pixels. */
const MESSAGES = { x: 64, y: 8, width: 168, height: 152, line: 15 };
/**
 * DisplaySubtask_ScrollChat: as linhas vão de 0 a 9 (curLine < 9) e, da 10ª em diante, a nova é escrita na linha 9 e a
 * janela sobe 15 pixels; a linha 9 fica atrás da moldura da digitação (BG2), então se veem as 9 últimas.
 */
export const CHAT_VISIBLE_LINES = 9;
/** gUnionRoomKeyboardText[UNION_ROOM_KB_PAGE_UPPER]: a página que abre (PrintCurrentKeyboardPage). */
export const CHAT_KEYBOARD_UPPER = ["ABCDE", "FGHIJ", "KLMNO", "PQRST", "UVWXY", "Z    ", "01234", "56789", ".,!? ", "-/&… "];
/** Janela 2 (o teclado no BG1, 6 x 15 tiles em 0,2) com a paleta do painel: letra TEXT_DYNAMIC_COLOR_5, sombra _4. */
const KEYBOARD = { x: 8, y: 16, row: 12, column: 8, fg: [0, 0, 0] as Rgb, shadow: [230, 230, 255] as Rgb };
/** Janela 1: a linha de digitação (15 x 2 tiles em 9,18), 8 pixels por letra (EXT_CTRL_CODE_MIN_LETTER_SPACING). */
const ENTRY = { x: 72, y: 145, fg: [0, 0, 0] as Rgb, shadow: [213, 205, 205] as Rgb };

export interface UnionChatLine {
  /** O texto como o jogo monta (ProcessReceivedChatMessage): "NOME{CLEAR_TO 42}:mensagem" ou "NOME entrou no chat!". */
  text: string;
  /** multiplayerId de quem mandou (0 a 4). */
  color: number;
}

export interface UnionChatScreen {
  lines: UnionChatLine[];
  /** O que está na linha de digitação (até 15 letras). */
  entry?: string;
}

/**
 * A faixa de cima do bg.png traz as dicas dos botões em inglês (A OK, B BACK, SELECT SWITCH, START SEND), escritas
 * numa fonte de 4 x 6 pixels nos próprios tiles. As letras que faltam nos rótulos originais (V, L, R) seguem o mesmo
 * desenho; os ícones dos botões são recortados da própria imagem.
 */
const MINI_FONT: Record<string, string[]> = {
  A: [".##.", "#..#", "#..#", "####", "#..#", "#..#"],
  B: ["###.", "#..#", "###.", "#..#", "#..#", "###."],
  C: [".##.", "#..#", "#...", "#...", "#..#", ".##."],
  D: ["###.", "#..#", "#..#", "#..#", "#..#", "###."],
  E: ["####", "#...", "###.", "#...", "#...", "####"],
  I: ["###", ".#.", ".#.", ".#.", ".#.", "###"],
  K: ["#..#", "#.#.", "##..", "#.#.", "#..#", "#..#"],
  L: ["#...", "#...", "#...", "#...", "#...", "####"],
  N: ["#..#", "##.#", "#.##", "#..#", "#..#", "#..#"],
  O: [".##.", "#..#", "#..#", "#..#", "#..#", ".##."],
  R: ["###.", "#..#", "###.", "#.#.", "#..#", "#..#"],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#.."],
  V: ["#...#", "#...#", "#...#", ".#.#.", ".#.#.", "..#.."],
};
const HEADER_BLUE: Rgb = [41, 131, 222];
const HEADER_LINE: Rgb = [115, 115, 115];
const HEADER_BOX: Rgb = [65, 65, 65];
const WHITE: Rgb = [255, 255, 255];
/** Os ícones na faixa de cima (x inicial e final no bg.png) e o rótulo traduzido de cada um. */
export const CHAT_HINTS: { icon: [number, number]; label: string }[] = [
  { icon: [56, 62], label: "OK" },
  { icon: [86, 92], label: "VOLTAR" },
  { icon: [126, 147], label: "TROCAR" },
  { icon: [192, 213], label: "ENVIAR" },
];

function miniWidth(label: string): number {
  return [...label].reduce((sum, char) => sum + (MINI_FONT[char]?.[0]!.length ?? 3), 0) + Math.max(0, label.length - 1);
}

/** As dicas em pt-BR, alinhadas à direita até onde terminava a de START (x 236), como no original. */
function relabelHints(bg: RgbaImage): RgbaImage {
  const out = cloneImage(bg);
  const icons = CHAT_HINTS.map((hint) => cropImage(bg, hint.icon[0], 0, hint.icon[1] - hint.icon[0] + 1, 8));
  fillRect(out, 0, 0, 240, 7, HEADER_BLUE);
  fillRect(out, 0, 7, 240, 1, HEADER_LINE);
  const groups = CHAT_HINTS.map((hint, index) => ({ icon: icons[index]!, label: hint.label, width: icons[index]!.width + 1 + miniWidth(hint.label) + 2 }));
  const gap = 6;
  let x = 237 - groups.reduce((sum, group) => sum + group.width, 0) - gap * (groups.length - 1);
  for (const group of groups) {
    blit(out, group.icon, x, 0);
    x += group.icon.width + 1;
    const boxWidth = miniWidth(group.label) + 2;
    fillRect(out, x, 0, boxWidth, 8, HEADER_BOX);
    let cx = x + 1;
    for (const char of group.label) {
      const glyph = MINI_FONT[char];
      if (glyph) glyph.forEach((row, gy) => [...row].forEach((pixel, gx) => pixel === "#" && setPixel(out, cx + gx, 1 + gy, WHITE)));
      cx += (glyph?.[0]!.length ?? 3) + 1;
    }
    x += boxWidth + gap;
  }
  return out;
}

let header: Promise<RgbaImage> | undefined;

export async function composeUnionChat(screen: UnionChatScreen): Promise<RgbaImage> {
  const fonts = (await createRenderContext(await loadDefaultBattleAssets(), "firered-leafgreen")).fonts;
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, BACKDROP);
  // BG3: a janela 0 com as últimas linhas (cada uma pinta o fundo dela, FillWindowPixelRect)
  fillRect(target, MESSAGES.x, MESSAGES.y, MESSAGES.width, MESSAGES.height, WINDOW_FILL);
  const clip = { x: MESSAGES.x, y: MESSAGES.y, width: MESSAGES.width, height: MESSAGES.height };
  screen.lines.slice(-CHAT_VISIBLE_LINES).forEach((line, row) => {
    const colors = CHAT_COLORS[line.color] ?? CHAT_COLORS[0]!;
    drawText(target, encodeText(line.text, fonts.charmap), { fonts: fonts.faces, font: "normal", x: MESSAGES.x, y: MESSAGES.y + row * MESSAGES.line, colors: { ...colors, bg: null }, clip });
  });
  // BG2: o fundo listrado, as molduras e a faixa das dicas
  header ??= image(DIR + "chat-bg.png").then(relabelHints);
  header.catch(() => (header = undefined));
  blit(target, await header, 0, 0);
  // BG1: o painel do teclado fica fora da WIN0 (64..240 x 0..144), que só mostra BG0, BG2 e BG3
  const panel = await image(DIR + "chat-panel.png");
  blit(target, panel, 0, 0, { clip: { x: 0, y: 0, width: 64, height: 160 } });
  blit(target, panel, 0, 0, { clip: { x: 64, y: 144, width: 176, height: 16 } });
  CHAT_KEYBOARD_UPPER.forEach((row, index) => {
    [...row].forEach((char, column) => {
      if (char === " ") return;
      drawText(target, encodeText(char, fonts.charmap), { fonts: fonts.faces, font: "small", x: KEYBOARD.x + column * KEYBOARD.column, y: KEYBOARD.y + index * KEYBOARD.row, colors: { fg: KEYBOARD.fg, shadow: KEYBOARD.shadow, bg: null } });
    });
  });
  const entry = [...(screen.entry ?? "")].slice(0, 15);
  entry.forEach((char, index) => drawText(target, encodeText(char, fonts.charmap), { fonts: fonts.faces, font: "normal", x: ENTRY.x + index * 8, y: ENTRY.y, colors: { fg: ENTRY.fg, shadow: ENTRY.shadow, bg: null } }));
  // os sprites (union_room_chat_objects.c): o cursor do teclado no A (sAnim_CursorSmallOpen em 10,24), o botão R
  // (8,152), a seta da linha (64,152) e o cursor do texto (76 + 8 por letra, some com as 15)
  blit(target, cropImage(await image(DIR + "chat-selector-cursor.png"), 0, 0, 64, 32), 10 - 32, 24 - 16);
  blit(target, await image(DIR + "chat-r-button.png"), 8 - 8, 152 - 8);
  blit(target, await image(DIR + "chat-character-select-cursor.png"), 64 - 4, 152 - 8);
  if (entry.length < 15) blit(target, await image(DIR + "chat-text-entry-cursor.png"), 76 + entry.length * 8 - 4, 152 - 8);
  return target;
}

export async function renderUnionChat(screen: UnionChatScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeUnionChat(screen), scale);
}

/** O nome como cabe na tela: PLAYER_NAME_LENGTH (7) letras. */
export function chatScreenName(name: string): string {
  return [...name.replace(/[{}\n]/g, "")].slice(0, 7).join("") || "?";
}

// ---------------------------------------------------------------------------
// Comunicação sem fio

/** GROUPTYPE_TRADE, _BATTLE, _UNION e _TOTAL (UpdateCommunicationCounts). */
export interface WirelessCounts {
  trade: number;
  battle: number;
  union: number;
  total: number;
}

/** sHeaderTexts: o título e os rótulos de cada grupo. */
export const WIRELESS_TEXT = {
  title: "Status da comunicação sem fio",
  trade: "Pessoas trocando:",
  battle: "Pessoas batalhando:",
  union: "Pessoas na Union Room:",
  total: "Pessoas se comunicando:",
} as const;
/** CyclePalette: as 14 paletas da onda, uma a cada 6 quadros. */
export const WIRELESS_FRAMES = 14;
const WIRELESS_FRAME_MS = 100;
/** WCSS_AddTextPrinterParameterized com a gStandardMenuPalette (std_menu.pal) na 15. */
const WCSS_COLORS = {
  normal: { fg: [255, 255, 255] as Rgb, shadow: [213, 213, 205] as Rgb },
  total: { fg: [230, 8, 8] as Rgb, shadow: [255, 189, 115] as Rgb },
  title: { fg: [148, 246, 148] as Rgb, shadow: [32, 156, 8] as Rgb },
};

/** Os números de 2 dígitos alinhados à direita (ConvertIntToDecimalStringN, STR_CONV_MODE_RIGHT_ALIGN). */
export function wirelessNumber(value: number): string {
  return String(Math.max(0, Math.min(99, Math.trunc(value)))).padStart(2, " ");
}

export async function composeWirelessStatus(counts: WirelessCounts, frame = 0): Promise<RgbaImage> {
  const fonts = (await createRenderContext(await loadDefaultBattleAssets(), "firered-leafgreen")).fonts;
  const target = cloneImage(await image(DIR + "wireless-" + (((frame % WIRELESS_FRAMES) + WIRELESS_FRAMES) % WIRELESS_FRAMES) + ".png"));
  const print = (text: string, x: number, y: number, colors: { fg: Rgb; shadow: Rgb }) => drawText(target, encodeText(text, fonts.charmap), { fonts: fonts.faces, font: "normal", x, y, colors: { ...colors, bg: null } });
  // janela 0 (3,0; 24 tiles): o título centralizado em 192 pixels, y 6
  const title = measureText(encodeText(WIRELESS_TEXT.title, fonts.charmap), fonts.faces, "normal");
  print(WIRELESS_TEXT.title, 24 + Math.floor((192 - title) / 2), 6, WCSS_COLORS.title);
  // janela 1 (3,4) com os rótulos e janela 2 (25,4) com os números, 30 pixels entre as linhas
  const rows: [string, number, keyof typeof WCSS_COLORS][] = [
    [WIRELESS_TEXT.trade, counts.trade, "normal"],
    [WIRELESS_TEXT.battle, counts.battle, "normal"],
    [WIRELESS_TEXT.union, counts.union, "normal"],
    [WIRELESS_TEXT.total, counts.total, "total"],
  ];
  rows.forEach(([label, value, color], index) => {
    print(label, 24, 32 + 30 * index + 10, WCSS_COLORS[color]);
    print(wirelessNumber(value), 200 + 4, 32 + 30 * index + 10, WCSS_COLORS[color]);
  });
  return target;
}

/** A tela com a onda andando: as 14 paletas em GIF (sem fim, como a tela fica até apertar A ou B). */
export async function renderWirelessStatus(counts: WirelessCounts, options: { scale?: number; animated?: boolean } = {}): Promise<Buffer> {
  const scale = options.scale ?? 3;
  if (options.animated === false) return encodePng(await composeWirelessStatus(counts, 0), scale);
  const frames: RgbaImage[] = [];
  for (let frame = 0; frame < WIRELESS_FRAMES; frame++) frames.push(await composeWirelessStatus(counts, frame));
  return encodeGif(frames, frames.map(() => WIRELESS_FRAME_MS), scale);
}
