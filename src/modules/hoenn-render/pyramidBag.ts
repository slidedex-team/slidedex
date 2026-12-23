import type { Container } from "../../core/container.js";
import { loadDefaultBagAssets } from "../bag-render/index.js";
import { blit, cropImage, encodePng, type RgbaImage } from "../battle-render/image.js";
import { centerX, drawArrows, drawDialogue, drawItemIcon, drawMenu, drawWindow, emeraldKit, fitFont, hoennImage, ink, listTop, print, rightX, windowInk, wrap, type TileWindow } from "./kit.js";

/** A Battle Bag da Battle Pyramid (battle_pyramid_bag.c). */

const ROWS = 8;
const LIST = { x: 112, y: 16, width: 120, height: 128 };
const INFO = { x: 0, y: 104, width: 112, height: 48 };
const TOSS_WINDOW: TileWindow = { left: 24, top: 17, width: 5, height: 2 };
const SWAP_LINE_SPRITES = 8;
const CLOSE = "FECHAR A BOLSA";

export interface PyramidBagItem {
  name: string;
  label: string;
  quantity: number;
  description: string;
}

export interface PyramidBagScreen {
  /** A cor da bolsa (LoadPyramidBagPalette). */
  level: "50" | "open";
  items: Pick<PyramidBagItem, "name" | "label" | "quantity">[];
  /** O escolhido; items.length é a linha de fechar. */
  cursor: number;
  /** O que diz o quadro de baixo, à esquerda. */
  info: string;
  /** toSwapPos: o item que está mudando de lugar, e o cursor é para onde ele vai. */
  moving?: number;
  /** Quantos jogar fora. */
  toss?: number;
  yesno?: boolean;
  message?: string;
  frame?: number;
}

/** Os itens da bolsa com o nome e a descrição, na ordem dela. */
export function pyramidBagEntries({ gameData, text }: Pick<Container, "gameData" | "text">, slots: Record<string, number> | readonly ({ item: string; quantity: number } | null)[]): PyramidBagItem[] {
  const list = Array.isArray(slots) ? slots.flatMap((slot: { item: string; quantity: number } | null) => slot ?? []) : Object.entries(slots).map(([item, quantity]) => ({ item, quantity: quantity as number }));
  return list.map(({ item: name, quantity }) => {
    const item = gameData.item(name);
    return { name, quantity, label: item?.displayName ?? name, description: ((item && (text.itemDescription(item) ?? item.shortEffect)) || "").replace(/\s+/g, " ") };
  });
}

export async function composePyramidBag(screen: PyramidBagScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const assets = await loadDefaultBagAssets();
  const set = assets.set("emerald");
  const target = cropImage(await hoennImage("frontier/pyramid-bag.png"), 0, 0, 240, 160);
  const text = windowInk(kit);
  const chosen = ink(kit.ui.message, 3, 1);
  blit(target, await hoennImage("frontier/pyramid-bag-" + screen.level + ".png"), 36, 24);

  const { items, moving } = screen;
  const total = items.length + 1;
  const cursor = Math.max(0, Math.min(screen.cursor, total - 1));
  const top = listTop(cursor, total, Math.min(ROWS, total));
  for (let line = 0; line < ROWS && top + line < total; line++) {
    const item = items[top + line];
    const y = LIST.y + line * 16 + 1;
    // CopyBagItemName: as Berries levam o número
    const number = item && assets.set("emerald").numbers[item.name];
    const berry = item && number !== undefined && item.name.endsWith("-berry");
    const label = item ? (berry ? "{NO}" + String(number).padStart(2, "0") + "{CLEAR 7}" : "") + item.label.toUpperCase() : CLOSE;
    print(target, kit, fitFont(kit, label, item ? 88 : 110, ["narrow", "small"]), label, LIST.x + 8, y, text, { clip: LIST });
    if (item) {
      const quantity = "×" + String(item.quantity).padStart(2, " ");
      print(target, kit, "narrow", quantity, LIST.x + rightX(kit, "narrow", quantity, 119), y, text, { clip: LIST });
    }
    if (top + line === (moving ?? cursor)) print(target, kit, "normal", "▶", LIST.x, y, moving !== undefined || screen.toss !== undefined || screen.yesno ? chosen : text, { clip: LIST });
  }
  if (moving === undefined && screen.toss === undefined && !screen.yesno) await drawArrows(target, top > 0, top + ROWS < total, { x: 172, top: 12, bottom: 148 });

  const shown = moving ?? cursor;
  if (items[shown]) await drawItemIcon(target, items[shown].name, 8, 72);
  else blit(target, await assets.battle.image(set.returnIcon), 8, 72);
  print(target, kit, "normal", wrap(kit, "normal", screen.info, INFO.width - 3, 3), INFO.x + 3, INFO.y + 1, text, { clip: INFO });

  if (moving !== undefined) {
    const line = await hoennImage("frontier/pyramid-swap-line.png");
    const y = LIST.y + (cursor - top) * 16 - 7;
    for (let part = 0; part < SWAP_LINE_SPRITES; part++) blit(target, line, 112 + part * 16 - (part === SWAP_LINE_SPRITES - 1 ? 8 : 0), y, { sx: 0, sy: part ? 16 : 0, width: 16, height: 16 });
  }
  if (screen.toss !== undefined) {
    await drawWindow(target, kit, TOSS_WINDOW, screen.frame);
    const count = "×" + String(screen.toss).padStart(2, "0");
    print(target, kit, "normal", count, TOSS_WINDOW.left * 8 + centerX(kit, "normal", count, 40), TOSS_WINDOW.top * 8 + 2, text);
  }
  if (screen.message) await drawDialogue(target, kit, screen.message);
  if (screen.yesno) await drawMenu(target, kit, { left: 24, top: 15, width: 5, options: ["SIM", "NÃO"], cursor: 0 }, screen.frame);
  return target;
}

export const renderPyramidBag = async (screen: PyramidBagScreen, scale = 3): Promise<Buffer> => encodePng(await composePyramidBag(screen), scale);
