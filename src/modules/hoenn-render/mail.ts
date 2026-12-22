import { blit, createImage, cropImage, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { MAIL_FROM, MAILBOX_TITLE, type MailboxScreen, type MailScreen } from "../mail-render/index.js";
import { mailDesign, mailLines } from "../mail/mail.js";
import { centerX, drawArrows, drawWindow, emeraldKit, hoennImage, hoennManifest, listTop, print, windowBox, windowInk, type TileWindow } from "./kit.js";

interface Design {
  text: Rgb;
  shadow: Rgb;
  signatureY: number;
  signatureWidth: number;
  wordsY: number;
  wordsX: number;
}

// sWindowTemplates (mail.c): 2,3 com 26x15 tiles
const WINDOW: TileWindow = { left: 2, top: 3, width: 26, height: 15 };
const LINE_HEIGHT = 16;
/** CreateMonIconNoPersonality: o centro do ícone de quem segurava na Bead Mail e na Dream Mail. */
const ICONS: Record<string, { x: number; y: number }> = { bead: { x: 96, y: 128 }, dream: { x: 40, y: 128 } };

/** CB2_InitMailRead: o papel, as linhas da mensagem e o "De" centrado na largura da assinatura (PrintMailText). */
export async function composeEmeraldMailScreen(screen: MailScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const name = mailDesign(screen.item);
  const design = hoennManifest<Record<string, Design>>("mail")[name]!;
  const target = createImage(240, 160);
  blit(target, await hoennImage("mail/" + name + "-" + screen.gender + ".png"), 0, 0);
  if (screen.message) {
    const colors = { fg: design.text, shadow: design.shadow };
    const clip = windowBox(WINDOW);
    let y = clip.y + design.wordsY;
    for (const line of mailLines(screen.message.words)) {
      if (!line || line.startsWith(" ")) continue;
      print(target, kit, "normal", line, clip.x + design.wordsX, y, colors, { clip });
      y += LINE_HEIGHT;
    }
    const signature = MAIL_FROM + screen.message.author;
    print(target, kit, "normal", signature, clip.x + 104 + centerX(kit, "normal", signature, design.signatureWidth), clip.y + 88 + design.signatureY, colors, { clip });
  }
  const spot = ICONS[name];
  if (spot && screen.icon) {
    const icon = await kit.battle.image(screen.icon).catch(() => undefined);
    if (icon) blit(target, cropImage(icon, 0, 0, 32, 32), spot.x - 16, spot.y - 16);
  }
  return target;
}

// sWindowTemplates_MailboxMenu (menu_specialized.c)
const TITLE: TileWindow = { left: 1, top: 1, width: 8, height: 2 };
const LIST: TileWindow = { left: 21, top: 1, width: 8, height: 18 };
const ROWS = 8;

/** Mailbox_DrawMailboxMenu: CORREIO na janelinha de cima e a lista de quem escreveu à direita. */
export async function composeEmeraldMailboxScreen(screen: MailboxScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const colors = windowInk(kit);
  const target = createImage(240, 160);
  blit(target, screen.base, 0, 0);
  await drawWindow(target, kit, TITLE, screen.frame);
  await drawWindow(target, kit, LIST, screen.frame);
  const title = windowBox(TITLE);
  print(target, kit, "normal", MAILBOX_TITLE, title.x + centerX(kit, "normal", MAILBOX_TITLE, title.width), title.y + 1, colors);
  const list = windowBox(LIST);
  const cursor = Math.max(0, Math.min(screen.cursor, screen.authors.length - 1));
  const top = screen.top ?? listTop(cursor, screen.authors.length, ROWS);
  screen.authors.slice(top, top + ROWS).forEach((author, index) => print(target, kit, "normal", author, list.x + 8, list.y + 9 + index * 16, colors, { clip: list }));
  if (screen.authors.length) print(target, kit, "normal", "▶", list.x, list.y + 9 + (cursor - top) * 16, colors);
  await drawArrows(target, top > 0, top + ROWS < screen.authors.length, { x: 200, top: 12, bottom: 148 });
  return target;
}
