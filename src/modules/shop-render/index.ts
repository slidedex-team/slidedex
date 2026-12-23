import { loadDefaultBagAssets } from "../bag-render/index.js";
import { loadDefaultBattleAssets, wrapBattleText } from "../battle-render/scene.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { composeOverworld, drawInfoBox, moneyBoxValue } from "../campaign/render.js";
import type { GameArt } from "../hoenn-render/kit.js";
import { composeEmeraldShopScreen } from "../hoenn-render/shop.js";
import type { SceneFrame } from "../campaign/state.js";
import type { World } from "../campaign/world.js";

/** Um item à venda na lista do Poké Mart. */
export interface ShopItem {
  name: string;
  displayName: string;
  price: number;
  description: string;
}

export interface ShopScreen extends GameArt {
  /** O desenho no lugar do ícone do item (as decorações do Emerald). */
  icon?: { file: string; x: number; y: number; frame?: { width: number; height: number } };
  world: World;
  /** O campo na hora da compra: o pedaço em volta do balcão aparece à esquerda (BuyMenuDrawMapView). */
  scene: Omit<SceneFrame, "text">;
  female: boolean;
  /** O código do visual da Leaf (o boneco no pedaço do mapa). */
  look?: string;
  money: number;
  items: ShopItem[];
  /** Linha do cursor; com cancel, items.length é o CANCELAR. */
  cursor: number;
  /** true = a linha CANCELAR do jogo no fim da lista ("Sair da loja."); padrão sem ela (no Discord não há botão de cancelar). */
  cancel?: boolean;
}

export const SHOP_TEXT = { cancel: "CANCELAR", quit: "Sair da loja.", money: "DINHEIRO" } as const;

const FRAME = "assets/shop/frame.png";
// sShopBuyMenuWindowTemplatesNormal (em pixels): dinheiro (0), lista (4) e descrição (5)
const MONEY = { x: 8, y: 8, width: 64, height: 24 };
const LIST = { x: 88, y: 8, width: 136, height: 96 };
const DESCRIPTION = { x: 40, y: 112, width: 200, height: 48 };
// gMultiuseListMenuTemplate: item_X 9, cursor_X 1, upText_Y 2, itemVerticalPadding 2, maxShowed 6; preço em FONT_SMALL no x 0x69
const LIST_ITEM_X = 9;
const LIST_CURSOR_X = 1;
const LIST_UP_Y = 2;
const LIST_PADDING = 2;
const LIST_ROWS = 6;
const PRICE_X = 0x69;
// CreateItemMenuIcon: sprite com centro em (24, 140); o ícone 24x24 fica no canto do sprite 32x32
const ICON = { x: 8, y: 124 };
// cores: lista {0, 2, 3} na paleta da janela de mensagem, descrição {0, 1, 2}
const DARK_GRAY: Rgb = [98, 98, 98];
const LIGHT_GRAY: Rgb = [213, 213, 205];
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/** Primeira linha visível da lista para o cursor ficar na tela (ListMenu com 6 linhas). */
export function shopListTop(cursor: number, total: number): number {
  return Math.max(0, Math.min(cursor - (LIST_ROWS - 2), total - LIST_ROWS));
}

export async function composeShopScreen(screen: ShopScreen): Promise<RgbaImage> {
  if (screen.versionGroup === "emerald") return composeEmeraldShopScreen(screen);
  const [battle, bag] = await Promise.all([loadDefaultBattleAssets(), loadDefaultBagAssets()]);
  const fonts = await battle.fontSet("firered-leafgreen");
  const bagSet = bag.set("firered-leafgreen");
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, BLACK);
  const width = (font: string, text: string) => measureText(encodeText(text, fonts.charmap), fonts.faces, font);
  const print = (font: string, text: string, x: number, y: number, colors: { fg: Rgb; shadow: Rgb; bg?: Rgb | null }, clip: typeof LIST, lineSpacing = 0) =>
    drawText(target, encodeText(text, fonts.charmap), { fonts: fonts.faces, font, x: clip.x + x, y: clip.y + y, colors: { bg: null, ...colors }, clip, lineSpacing });

  // BuyMenuDrawMapBg: 5 x 10 blocos a partir de (frente - 2, frente - 3), desenhados a partir da 3ª linha de tiles
  const { player } = screen.scene;
  const front = { x: player.x + (player.facing === "left" ? -1 : player.facing === "right" ? 1 : 0), y: player.y + (player.facing === "up" ? -1 : player.facing === "down" ? 1 : 0) };
  const field = await composeOverworld(screen.world, screen.scene, { originX: (front.x - 2) * 16, originY: (front.y - 3) * 16 - 16, viewW: 80, viewH: 160 }, { female: screen.female, ...(screen.look ? { look: screen.look } : {}) });
  blit(target, field, 0, 0);
  fillRect(target, 0, 0, 80, 16, BLACK);
  blit(target, await battle.image(FRAME), 0, 0);

  // caixa do dinheiro (PrintMoneyAmountInMoneyBoxWithBorder): moldura padrão, "DINHEIRO" e o valor alinhado à direita
  await drawInfoBox(target, { x: MONEY.x / 8 - 1, y: MONEY.y / 8 - 1 }, SHOP_TEXT.money, moneyBoxValue(screen.money));

  // lista: nomes em FONT_NORMAL, preços em FONT_SMALL e (com cancel) o CANCELAR por último
  const rows = [...screen.items.map((item) => ({ label: item.displayName.toUpperCase(), price: item.price as number | undefined })), ...(screen.cancel ? [{ label: SHOP_TEXT.cancel, price: undefined }] : [])];
  const cursor = Math.max(0, Math.min(screen.cursor, rows.length - 1));
  const top = shopListTop(cursor, rows.length);
  const rowHeight = fonts.faces.normal!.maxLetterHeight + LIST_PADDING;
  const listColors = { fg: DARK_GRAY, shadow: LIGHT_GRAY };
  rows.slice(top, top + LIST_ROWS).forEach((row, index) => {
    const y = LIST_UP_Y + index * rowHeight;
    print("normal", row.label, LIST_ITEM_X, y, listColors, LIST);
    if (row.price !== undefined) {
      const price = String(row.price);
      print("small", " ".repeat(Math.max(0, 4 - price.length)) + "¥" + price, PRICE_X, y, listColors, LIST);
    }
    if (top + index === cursor) print("normal", "▶", LIST_CURSOR_X, y, listColors, LIST);
  });

  // ícone e descrição do item do cursor (BuyMenuPrintItemDescriptionAndShowItemIcon)
  const selected = screen.items[cursor];
  const icon = selected ? (bagSet.icons[selected.name] ?? bagSet.icons.none) : screen.cancel ? bagSet.returnIcon : undefined;
  if (icon) blit(target, await battle.image(icon), ICON.x, ICON.y);
  const description = selected ? selected.description : screen.cancel ? SHOP_TEXT.quit : "";
  const wrapped = wrapBattleText(description.replace(/\s+/g, " "), (line) => width("normal", line) <= DESCRIPTION.width, 3);
  print("normal", wrapped, 0, 3, { fg: WHITE, shadow: DARK_GRAY }, DESCRIPTION, 1);
  return target;
}

/** PNG da tela de compra do Poké Mart (240x160 ampliado 3x). */
export async function renderShopScreen(screen: ShopScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeShopScreen(screen), scale);
}
