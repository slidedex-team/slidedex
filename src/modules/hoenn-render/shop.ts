import { blit, createImage, fillRect, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { composeOverworld } from "../campaign/render.js";
import { SHOP_TEXT, type ShopScreen } from "../shop-render/index.js";
import { drawEmeraldMoneyBox } from "./field.js";
import { drawArrows, drawItemIcon, emeraldKit, hoennImage, ink, listTop, print, rightX, windowBox, wrap } from "./kit.js";

// sShopBuyMenuWindowTemplates: a lista em 14,2 (15x16) e a descrição em 0,13 (14x6)
const LIST = { left: 14, top: 2, width: 15, height: 16 };
const DESCRIPTION = { left: 0, top: 13, width: 14, height: 6 };
/** MAX_ITEMS_SHOWN. */
const ROWS = 8;

/** CB2_InitBuyMenu do Emerald: o mapa inteiro atrás, o fundo da loja no BG1, a lista em FONT_NARROW e a descrição embaixo do ícone. */
export async function composeEmeraldShopScreen(screen: ShopScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, [0, 0, 0]);
  // BuyMenuDrawMapBg: 15x10 blocos a partir de (frente - 4, frente - 4)
  const { player } = screen.scene;
  const front = { x: player.x + (player.facing === "left" ? -1 : player.facing === "right" ? 1 : 0), y: player.y + (player.facing === "up" ? -1 : player.facing === "down" ? 1 : 0) };
  blit(target, await composeOverworld(screen.world, screen.scene, { originX: (front.x - 4) * 16, originY: (front.y - 4) * 16, viewW: 240, viewH: 160 }, { female: screen.female, ...(screen.look ? { look: screen.look } : {}) }), 0, 0);
  blit(target, await hoennImage("shop/menu.png"), 0, 0);
  await drawEmeraldMoneyBox(target, screen.money, { x: 0, y: 0 }, screen.frame);

  const rows = [...screen.items.map((item) => ({ label: item.displayName.toUpperCase(), price: item.price as number | undefined })), ...(screen.cancel ? [{ label: SHOP_TEXT.cancel, price: undefined }] : [])];
  const cursor = Math.max(0, Math.min(screen.cursor, rows.length - 1));
  const top = listTop(cursor, rows.length, ROWS);
  const list = windowBox(LIST);
  // sShopBuyMenuTextColors: a letra 2 com sombra 3 de gStandardMenuPalette
  const colors = ink(kit.ui.menu, 2, 3);
  rows.slice(top, top + ROWS).forEach((row, index) => {
    const y = list.y + 1 + index * 16;
    print(target, kit, "narrow", row.label, list.x + 8, y, colors, { clip: list });
    if (row.price !== undefined) print(target, kit, "narrow", "¥" + row.price, list.x + rightX(kit, "narrow", "¥" + row.price, 120), y, colors);
    if (top + index === cursor) print(target, kit, "narrow", "▶", list.x, y, colors);
  });
  await drawArrows(target, top > 0, top + ROWS < rows.length, { x: 172, top: 12, bottom: 148 });

  const selected = screen.items[cursor];
  if (screen.icon && selected) {
    const picture = await (await loadDefaultBattleAssets()).image(screen.icon.file);
    blit(target, picture, screen.icon.x, screen.icon.y, { sx: 0, sy: 0, width: screen.icon.frame?.width ?? picture.width, height: screen.icon.frame?.height ?? picture.height });
  } else await drawItemIcon(target, selected?.name, 8, 72);
  const box = windowBox(DESCRIPTION);
  print(target, kit, "normal", wrap(kit, "normal", selected ? selected.description : screen.cancel ? SHOP_TEXT.quit : "", box.width - 3, 3), box.x + 3, box.y + 1, colors);
  return target;
}
