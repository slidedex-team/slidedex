import type { ItemPcScreen, PcFieldScreen } from "../pc-render/menus.js";
import { blit, createImage, fillRect, type RgbaImage } from "../battle-render/image.js";
import { centerX, drawArrows, drawDialogue, drawItemIcon, drawMenu, drawWindow, emeraldKit, listTop, menuWidth, print, rightX, windowBox, windowInk, wrap, type TileWindow } from "./kit.js";

// sWindowTemplates_ItemStorage (player_pc.c)
const LIST: TileWindow = { left: 16, top: 1, width: 13, height: 18 };
const MESSAGE: TileWindow = { left: 1, top: 13, width: 13, height: 6 };
const ICON: TileWindow = { left: 1, top: 8, width: 3, height: 3 };
const TITLE: TileWindow = { left: 1, top: 1, width: 13, height: 2 };
/** SetPlayerPCListCount: até 8 linhas na tela. */
const ROWS = 8;

export const ITEM_STORAGE_TEXT = { withdraw: "RETIRAR ITEM", toss: "JOGAR FORA", cancel: "CANCELAR", back: "Voltar ao menu\nanterior." } as const;

/** O campo com a janela de opções na moldura do OPTION e a fala embaixo (CreatePCMultichoice, InitPlayerPCMenu, CreateMainMenu). */
export async function composeEmeraldPcFieldScreen(screen: PcFieldScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, [0, 0, 0]);
  blit(target, screen.base, 0, 0);
  if (screen.message) await drawDialogue(target, kit, screen.message);
  if (screen.menu) await drawMenu(target, kit, screen.menu, screen.frame);
  return target;
}

/** ItemStorage_CreateListMenu: o PC de itens do Emerald fica por cima do campo, em quatro janelas. */
export async function composeEmeraldItemPcScreen(screen: ItemPcScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const colors = windowInk(kit);
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, [0, 0, 0]);
  if (screen.base) blit(target, screen.base, 0, 0);
  for (const window of [LIST, MESSAGE, ICON, TITLE]) await drawWindow(target, kit, window, screen.frame);

  const title = windowBox(TITLE);
  const text = screen.toss ? ITEM_STORAGE_TEXT.toss : ITEM_STORAGE_TEXT.withdraw;
  print(target, kit, "normal", text, title.x + centerX(kit, "normal", text, title.width), title.y + 1, colors);

  const rows = [...screen.items.map((item) => ({ label: item.displayName.toUpperCase(), quantity: item.quantity as number | undefined })), ...(screen.cancel ? [{ label: ITEM_STORAGE_TEXT.cancel, quantity: undefined }] : [])];
  const cursor = Math.max(0, Math.min(screen.cursor, rows.length - 1));
  const top = listTop(cursor, rows.length, ROWS);
  const list = windowBox(LIST);
  rows.slice(top, top + ROWS).forEach((row, index) => {
    const y = list.y + 9 + index * 16;
    print(target, kit, "narrow", row.label, list.x + 8, y, colors, { clip: list });
    if (row.quantity !== undefined) {
      const amount = "×" + String(Math.min(999, row.quantity)).padStart(3, " ");
      print(target, kit, "narrow", amount, list.x + rightX(kit, "narrow", amount, 104), y, colors);
    }
    if (top + index === cursor) print(target, kit, "narrow", "▶", list.x, y, colors);
  });
  // ItemStorage_AddScrollIndicator, tirado enquanto o jogo pergunta algo (ItemStorage_RemoveScrollIndicator)
  if (!screen.submenu && !screen.message) await drawArrows(target, top > 0, top + ROWS < rows.length, { x: 176, top: 12, bottom: 148 });

  const selected = screen.items[cursor];
  await drawItemIcon(target, selected?.name, ICON.left * 8, ICON.top * 8);
  const box = windowBox(MESSAGE);
  const message = screen.message ?? (selected ? selected.description : screen.cancel ? ITEM_STORAGE_TEXT.back : "");
  print(target, kit, "normal", wrap(kit, "normal", message, box.width, 3), box.x, box.y + 1, colors);
  if (screen.submenu) {
    // o Emerald não tem esta janela (a lista já é de retirar ou de jogar fora): fica no canto da pergunta SIM/NÃO (9,7 5x4)
    const menu = { left: 0, top: 11 - screen.submenu.options.length * 2, minWidth: 5, options: screen.submenu.options, cursor: screen.submenu.cursor };
    await drawMenu(target, kit, { ...menu, left: 14 - menuWidth(kit, menu) }, screen.frame);
  }
  return target;
}
