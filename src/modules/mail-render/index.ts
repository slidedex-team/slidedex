import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { fitName, loadDefaultBattleAssets } from "../battle-render/scene.js";
import { image } from "../campaign/render.js";
import { composePcFieldScreen } from "../pc-render/menus.js";
import type { GameArt } from "../hoenn-render/kit.js";
import { composeEmeraldMailboxScreen, composeEmeraldMailScreen } from "../hoenn-render/mail.js";
import { MAIL_ITEMS, mailDesign, mailLines } from "../mail/mail.js";

const rgb5 = (r: number, g: number, b: number): Rgb => [Math.floor((r * 255) / 31), Math.floor((g * 255) / 31), Math.floor((b * 255) / 31)];

/** sGfxHeaders[].textpals (mail.c): as cores 10 e 11 da paleta 15, a letra e a sombra de cada papel. */
const DARK_TEXT: [Rgb, Rgb] = [rgb5(10, 10, 10), rgb5(25, 25, 25)];
const LIGHT_TEXT: [Rgb, Rgb] = [rgb5(31, 31, 31), rgb5(17, 17, 17)];
const TEXT_PALS: Record<string, [Rgb, Rgb]> = {
  orange: DARK_TEXT,
  harbor: LIGHT_TEXT,
  glitter: DARK_TEXT,
  mech: LIGHT_TEXT,
  wood: LIGHT_TEXT,
  wave: DARK_TEXT,
  bead: LIGHT_TEXT,
  shadow: LIGHT_TEXT,
  tropic: DARK_TEXT,
  dream: DARK_TEXT,
  fab: DARK_TEXT,
  retro: DARK_TEXT,
};

/** sMessageLayouts_5x2 (o ReadMail usa o mailArrangementType 1): onde começam a mensagem e o "De" de cada papel. */
const LAYOUTS: Record<string, { nameY: number; nameX: number }> = {
  orange: { nameY: 0, nameX: 8 },
  harbor: { nameY: 3, nameX: 14 },
  glitter: { nameY: 0, nameX: 16 },
  mech: { nameY: 0, nameX: 14 },
  wood: { nameY: 3, nameX: 12 },
  wave: { nameY: 0, nameX: 18 },
  bead: { nameY: 0, nameX: 20 },
  shadow: { nameY: 6, nameX: 20 },
  tropic: { nameY: 0, nameX: 16 },
  dream: { nameY: 0, nameX: 14 },
  fab: { nameY: 8, nameX: 16 },
  retro: { nameY: 0, nameX: 16 },
};
const MESSAGE_TOP = 3;
const MESSAGE_LEFT = 8;
const LINE_HEIGHT = 16;
/** sWindowTemplates (mail.c): a mensagem em 3,4 (24x10 tiles) e o nome em 15,15 (13x3). */
const MESSAGE_WINDOW = { x: 24, y: 32, width: 192, height: 80 };
const NAME_WINDOW = { x: 120, y: 120, width: 104, height: 24 };
/** CreateMonIcon_HandleDeoxys: o ícone de quem segurava na Bead Mail (0x60, 0x80) e na Dream Mail (0x28, 0x80). */
const ICONS: Record<string, { x: number; y: number }> = { bead: { x: 0x60, y: 0x80 }, dream: { x: 0x28, y: 0x80 } };
/** gText_From. */
export const MAIL_FROM = "De ";

export interface MailScreen extends Pick<GameArt, "versionGroup"> {
  item: string;
  /** gSaveBlock2Ptr->playerGender de quem lê: as cores 10 e 11 da paleta do papel (sGenderPals). */
  gender: "male" | "female";
  /** A mensagem e quem escreveu; sem isto é o papel em branco (FieldUseFunc_Mail: ReadMail com messageExists FALSE). */
  message?: { words: readonly string[]; author: string };
  /** O ícone (32x64, 2 quadros) da espécie de quem segurava, desenhado na Bead Mail e na Dream Mail. */
  icon?: string;
}

async function fontSet() {
  return (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
}

/** CB2_InitMailView: o papel (assets/mail), as linhas da mensagem (AddMailMessagePrinters), o "De" e o ícone. */
export async function composeMailScreen(screen: MailScreen): Promise<RgbaImage> {
  if (screen.versionGroup === "emerald") return composeEmeraldMailScreen(screen);
  const design = mailDesign(screen.item);
  const target = createImage(240, 160);
  blit(target, await image("assets/mail/" + design + "-" + screen.gender + ".png"), 0, 0);
  if (screen.message) {
    const fonts = await fontSet();
    const [fg, shadow] = TEXT_PALS[design]!;
    const colors = { fg, shadow, bg: null };
    const print = (value: string, x: number, y: number, clip: typeof MESSAGE_WINDOW) => drawText(target, encodeText(value, fonts.charmap), { fonts: fonts.faces, font: "normal", x, y, colors, clip });
    let y = 0;
    for (const line of mailLines(screen.message.words)) {
      if (!line || line.startsWith(" ")) continue;
      print(line, MESSAGE_WINDOW.x + MESSAGE_LEFT, MESSAGE_WINDOW.y + MESSAGE_TOP + y, MESSAGE_WINDOW);
      y += LINE_HEIGHT;
    }
    const layout = LAYOUTS[design]!;
    const from = measureText(encodeText(MAIL_FROM, fonts.charmap), fonts.faces, "normal");
    print(MAIL_FROM, NAME_WINDOW.x + layout.nameX, NAME_WINDOW.y + layout.nameY, NAME_WINDOW);
    const author = fitName(screen.message.author, NAME_WINDOW.width - layout.nameX - from, (text) => measureText(encodeText(text, fonts.charmap), fonts.faces, "normal"));
    print(author, NAME_WINDOW.x + layout.nameX + from, NAME_WINDOW.y + layout.nameY, NAME_WINDOW);
  }
  const spot = ICONS[design];
  if (spot && screen.icon) {
    const icon = await (await loadDefaultBattleAssets()).image(screen.icon).catch(() => undefined);
    if (icon) blit(target, cropImage(icon, 0, 0, 32, 32), spot.x - 16, spot.y - 16);
  }
  return target;
}

export async function renderMailScreen(screen: MailScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeMailScreen(screen), scale);
}

const WHITE: Rgb = [255, 255, 255];
const MENU_COLORS = { fg: [98, 98, 98] as Rgb, shadow: [213, 213, 205] as Rgb, bg: null };
/** gText_Mailbox. */
export const MAILBOX_TITLE = "CORREIO";
/** mailbox_pc.c sWindowTemplates: o título em 1,1 (10x2) e a lista em 19,1 (10x18), com 8 linhas de 16 pixels. */
const TITLE_WINDOW = { left: 1, top: 1, width: 10, height: 2 };
const LIST_WINDOW = { left: 19, top: 1, width: 10, height: 18 };
const LIST_ROWS = 8;
/** MailboxPC_InitListMenu: item_X 8 (o cursor), upText_Y 10 e itemVerticalPadding 2. */
const LIST_ITEM_X = 8;
const LIST_UP_Y = 10;

export interface MailboxScreen extends GameArt {
  /** O campo (240x160) atrás das janelas. */
  base: RgbaImage;
  /** Quem escreveu cada carta (ItemPrintFunc imprime o playerName). */
  authors: string[];
  cursor: number;
  /** Primeira linha visível (a lista mostra 8). */
  top?: number;
}

/** SetStdWindowBorderStyle: a moldura do usuário (assets/pc/window.png, 3x3 tiles) em volta do miolo branco. */
async function frame(target: RgbaImage, window: { left: number; top: number; width: number; height: number }): Promise<void> {
  const tiles = await image("assets/pc/window.png");
  const tile = (index: number, x: number, y: number) => blit(target, tiles, x * 8, y * 8, { sx: (index % 3) * 8, sy: Math.floor(index / 3) * 8, width: 8, height: 8 });
  const { left, top, width, height } = window;
  tile(0, left - 1, top - 1);
  tile(2, left + width, top - 1);
  tile(6, left - 1, top + height);
  tile(8, left + width, top + height);
  for (let x = left; x < left + width; x++) {
    tile(1, x, top - 1);
    tile(7, x, top + height);
  }
  for (let y = top; y < top + height; y++) {
    tile(3, left - 1, y);
    tile(5, left + width, y);
  }
  fillRect(target, left * 8, top * 8, width * 8, height * 8, WHITE);
}

/** Primeira linha visível da lista (ListMenu com 8 linhas). */
export function mailboxListTop(cursor: number, total: number): number {
  return Math.max(0, Math.min(cursor - (LIST_ROWS - 1), total - LIST_ROWS));
}

/** Task_DrawMailboxPcMenu: "CORREIO" centrado na janelinha de cima e a lista de quem escreveu, com o cursor. */
export async function composeMailboxScreen(screen: MailboxScreen): Promise<RgbaImage> {
  if (screen.versionGroup === "emerald") return composeEmeraldMailboxScreen(screen);
  const target = await composePcFieldScreen({ base: screen.base });
  const fonts = await fontSet();
  const print = (value: string, x: number, y: number, clip?: { x: number; y: number; width: number; height: number }) =>
    drawText(target, encodeText(value, fonts.charmap), { fonts: fonts.faces, font: "normal", x, y, colors: MENU_COLORS, ...(clip ? { clip } : {}) });
  await frame(target, TITLE_WINDOW);
  const width = measureText(encodeText(MAILBOX_TITLE, fonts.charmap), fonts.faces, "normal");
  print(MAILBOX_TITLE, TITLE_WINDOW.left * 8 + Math.floor((TITLE_WINDOW.width * 8 - width) / 2), TITLE_WINDOW.top * 8 + 2);
  await frame(target, LIST_WINDOW);
  const cursor = Math.max(0, Math.min(screen.cursor, screen.authors.length - 1));
  const top = screen.top ?? mailboxListTop(cursor, screen.authors.length);
  const clip = { x: LIST_WINDOW.left * 8, y: LIST_WINDOW.top * 8, width: LIST_WINDOW.width * 8, height: LIST_WINDOW.height * 8 };
  screen.authors.slice(top, top + LIST_ROWS).forEach((author, index) => print(fitName(author, clip.width - LIST_ITEM_X, (text) => measureText(encodeText(text, fonts.charmap), fonts.faces, "normal")), clip.x + LIST_ITEM_X, clip.y + LIST_UP_Y + index * LINE_HEIGHT, clip));
  if (screen.authors.length) print("▶", clip.x, clip.y + LIST_UP_Y + (cursor - top) * LINE_HEIGHT);
  return target;
}

export async function renderMailboxScreen(screen: MailboxScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeMailboxScreen(screen), scale);
}

export { MAIL_ITEMS };
