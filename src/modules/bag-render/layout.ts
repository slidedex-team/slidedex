import type { BattleRenderVersionGroup } from "../battle-render/assets.js";

export interface BagWindow {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Índices da paleta da janela (TEXT_COLOR_*): fg = cor do texto, shadow = sombra; o fundo é sempre transparente.
export interface BagTextColors {
  fg: number;
  shadow: number;
}

export interface BagLayout {
  maxShowed: number;
  list: BagWindow & { font: string; itemX: number; cursorX: number; upTextY: number; rowHeight: number; colors: BagTextColors };
  quantity: { font: string; colors: BagTextColors; digits: number; berryDigits?: number } & ({ x: number } | { rightAlign: number });
  // FRLG sListItemTextColor_TmCase_BerryPouch: {COLOR_HIGHLIGHT_SHADOW BLUE TRANSPARENT LIGHT_BLUE}
  highlighted?: { items: string[]; colors: BagTextColors };
  description: BagWindow & { font: string; textX: number; textY: number; colors: BagTextColors; maxLines: number };
  pocketName: BagWindow & { font: string; centerWidth: number; textY: number; colors: BagTextColors };
  // centro do sprite (CreateSprite + x2/y2); o canto é centro - metade do OAM
  itemIcon: { x: number; y: number; oam: number };
  bag: { x: number; y: number; oam: number };
  pocketArrows: { left: { x: number; y: number }; right: { x: number; y: number }; hideAtEnds: boolean };
  scrollArrows: { x: number; top: number; bottom: number };
  pocketIndicator?: { x: number; y: number; step: number };
  hmIcon?: { x: number; dy: number };
  // cursor depois de escolher um item (bag_menu_print_cursor cor 2 / COLORID_GRAY_CURSOR)
  selectedCursor: BagTextColors;
  // caixa de dinheiro (cores {fg 2, fundo 1, sombra 3} da paleta própria, preenchida com a cor 1)
  money: {
    window: BagWindow;
    label?: { font: string; x: number; y: number };
    amount: { font: string; y: number; pad: string } & ({ x: number } | { rightAlign: number });
    labelSprite?: { x: number; y: number; width: number; height: number };
  };
}

export const BAG_LAYOUT: Record<BattleRenderVersionGroup, BagLayout> = {
  // pokefirered: bag.c sDefaultBagWindowsStd / sTextColors, item_menu.c Bag_BuildListMenuTemplate,
  // BagListMenuItemPrintFunc, PrintItemDescriptionOnMessageWindow, CreatePocketScrollArrowPair,
  // sPocketSwitchArrowPairTemplate; item_menu_icons.c CreateBagSprite (40, 68) e CreateItemMenuIcon (24, 140).
  "firered-leafgreen": {
    maxShowed: 6,
    list: { x: 88, y: 8, width: 144, height: 96, font: "normal", itemX: 9, cursorX: 1, upTextY: 2, rowHeight: 16, colors: { fg: 2, shadow: 3 } },
    quantity: { font: "small", x: 110, colors: { fg: 2, shadow: 3 }, digits: 3 },
    highlighted: { items: ["tm-case", "berry-pouch"], colors: { fg: 8, shadow: 9 } },
    description: { x: 40, y: 112, width: 200, height: 48, font: "normal", textX: 0, textY: 3, colors: { fg: 1, shadow: 2 }, maxLines: 3 },
    pocketName: { x: 8, y: 8, width: 72, height: 16, font: "normal-copy-1", centerWidth: 72, textY: 1, colors: { fg: 1, shadow: 2 } },
    itemIcon: { x: 24, y: 140, oam: 32 },
    bag: { x: 40, y: 68, oam: 64 },
    pocketArrows: { left: { x: 8, y: 72 }, right: { x: 72, y: 72 }, hideAtEnds: true },
    scrollArrows: { x: 160, top: 8, bottom: 104 },
    selectedCursor: { fg: 3, shadow: 2 },
    // BagPrintMoneyAmount: janela (1, 1) 8x3 -> PrintMoneyAmountInMoneyBoxWithBorder: "MONEY" em FONT_NORMAL (0, 0)
    // e PrintMoneyAmountInMoneyBox: "¥valor" em FONT_SMALL alinhado à direita em 64, y = 12 (espaços à esquerda).
    money: {
      window: { x: 8, y: 8, width: 64, height: 24 },
      label: { font: "normal", x: 0, y: 0 },
      amount: { font: "small", rightAlign: 64, y: 12, pad: " " },
    },
  },
  // pokeemerald: item_menu.c sDefaultBagWindows, sItemListMenu, sFontColorTable, BagMenu_ItemPrintCallback,
  // PrintItemDescription, PrintPocketNames, DrawPocketIndicatorSquare, CreatePocketScrollArrowPair,
  // sBagScrollArrowsTemplate; item_menu_icons.c AddBagVisualSprite (68, 66) e AddBagItemIconSprite (24, 88).
  emerald: {
    maxShowed: 8,
    list: { x: 112, y: 16, width: 120, height: 128, font: "narrow", itemX: 8, cursorX: 0, upTextY: 1, rowHeight: 16, colors: { fg: 1, shadow: 3 } },
    quantity: { font: "narrow", rightAlign: 119, colors: { fg: 1, shadow: 3 }, digits: 2, berryDigits: 3 },
    // a janela do jogo tem 112, mas a borda da lista começa em 106 e o texto em português quebra antes dela
    description: { x: 0, y: 104, width: 106, height: 48, font: "normal", textX: 3, textY: 1, colors: { fg: 1, shadow: 3 }, maxLines: 3 },
    pocketName: { x: 32, y: 8, width: 64, height: 16, font: "normal", centerWidth: 64, textY: 1, colors: { fg: 1, shadow: 4 } },
    itemIcon: { x: 24, y: 88, oam: 32 },
    bag: { x: 68, y: 66, oam: 64 },
    pocketArrows: { left: { x: 28, y: 16 }, right: { x: 100, y: 16 }, hideAtEnds: false },
    scrollArrows: { x: 172, top: 12, bottom: 148 },
    pocketIndicator: { x: 40, y: 24, step: 8 },
    hmIcon: { x: 8, dy: -1 },
    selectedCursor: { fg: 3, shadow: 6 },
    // DisplayCurrentMoneyWindow: ITEMWIN_MONEY (1, 1) 10x2, PrintMoneyAmount em (38, 1) com FONT_NORMAL
    // ({SPACER} à esquerda até 6 dígitos) e AddMoneyLabelObject(19, 11) (sprite 32x16).
    money: {
      window: { x: 8, y: 8, width: 80, height: 16 },
      amount: { font: "normal", x: 38, y: 1, pad: "{SPACER}" },
      labelSprite: { x: 19, y: 11, width: 32, height: 16 },
    },
  },
};

export interface ListView {
  rows: number;
  shown: number;
  cursor: number;
  scroll: number;
}

// Linhas = itens (+ CANCEL/CLOSE BAG só com cancel); mostra até maxShowed e mantém o cursor dentro da janela visível.
// Lista vazia sem CANCEL: nenhuma linha, cursor e rolagem em 0.
export function bagListView(items: number, cursor: number, scroll: number, maxShowed: number, cancel = false): ListView {
  const rows = items + (cancel ? 1 : 0);
  if (rows === 0) return { rows, shown: 0, cursor: 0, scroll: 0 };
  const shown = Math.min(maxShowed, rows);
  const clampedCursor = Math.min(Math.max(0, Math.trunc(cursor)), rows - 1);
  let clampedScroll = Math.min(Math.max(0, Math.trunc(scroll)), rows - shown);
  if (clampedCursor < clampedScroll) clampedScroll = clampedCursor;
  else if (clampedCursor >= clampedScroll + shown) clampedScroll = clampedCursor - shown + 1;
  return { rows, shown, cursor: clampedCursor, scroll: clampedScroll };
}

export interface CaseLayout {
  maxShowed: number;
  list: BagWindow & { itemX: number; cursorX: number; upTextY: number; rowHeight: number; colors: BagTextColors };
  quantity: { x: number; digits: number; colors: BagTextColors };
  title: BagWindow & { centerWidth: number; textY: number; colors: BagTextColors };
  description: BagWindow & { textX: number; textY: number; maxLines: number; colors: BagTextColors };
  scrollArrows: { x: number; top: number; bottom: number };
  // cursor depois de escolher o item: COLOR_CURSOR_SELECTED {3, 6} (TM Case) / sTextColors[2] {3, 2} (Berry Pouch)
  selectedCursor: BagTextColors;
}

// pokefirered tm_case.c: sWindowTemplates (lista 10,1 19x10; descrição 12,12 18x8; título 0,1 10x2;
// rótulos 1,13 5x6; dados 7,13 5x6), InitTMCaseListMenuItems (item_X 8, cursor_X 0, upText_Y 2, até 5 linhas),
// List_ItemPrintFunc ("×qtd" FONT_SMALL em 126, HM em (8, y) 16x12), PrintDescription (2, 3), PrintTitle,
// PrintMoveInfo (FONT_NORMAL_COPY_2 em x 7, y 12/24/36, cores {14, 10}), CreateListScrollArrows (160, 8, 88)
// e CreateDiscSprite/SetDiscSpritePosition (base 41, 46; 58 discos).
export const TM_CASE_LAYOUT = {
  maxShowed: 5,
  list: { x: 80, y: 8, width: 152, height: 80, itemX: 8, cursorX: 0, upTextY: 2, rowHeight: 16, colors: { fg: 2, shadow: 3 } },
  quantity: { x: 126, digits: 3, colors: { fg: 2, shadow: 3 } },
  title: { x: 0, y: 8, width: 80, height: 16, centerWidth: 72, textY: 1, colors: { fg: 1, shadow: 2 } },
  description: { x: 96, y: 96, width: 144, height: 64, textX: 2, textY: 3, maxLines: 4, colors: { fg: 1, shadow: 2 } },
  scrollArrows: { x: 160, top: 8, bottom: 88 },
  selectedCursor: { fg: 3, shadow: 6 },
  hmIcon: { x: 8, width: 16, height: 12 },
  moveInfoLabels: { x: 8, y: 104 },
  moveInfo: { window: { x: 56, y: 104, width: 40, height: 48 }, valueX: 7, rowHeight: 12, colors: { fg: 14, shadow: 10 } },
  disc: { x: 41, y: 46, dx: 14, dy: 8, tms: 50, hms: 8, oam: 32 },
} as const satisfies CaseLayout & Record<string, unknown>;

// pokefirered berry_pouch.c: sWindowTemplates_Main (lista 11,1 18x14; descrição 5,16 25x4; título 1,1 9x2),
// SetUpListMenuTemplate (item_X 9, cursor_X 1, upText_Y 2, até 7 linhas), BerryPouchItemPrintFunc ("×qtd" em 110),
// PrintSelectedBerryDescription (0, 2), CreateScrollIndicatorArrows_BerryPouchList (160, 8, 120),
// CreateBerryPouchSprite (40, 76) e CreateBerryPouchItemIcon (24, 147).
export const BERRY_POUCH_LAYOUT = {
  maxShowed: 7,
  list: { x: 88, y: 8, width: 144, height: 112, itemX: 9, cursorX: 1, upTextY: 2, rowHeight: 16, colors: { fg: 2, shadow: 3 } },
  quantity: { x: 110, digits: 3, colors: { fg: 2, shadow: 3 } },
  title: { x: 8, y: 8, width: 72, height: 16, centerWidth: 72, textY: 1, colors: { fg: 1, shadow: 2 } },
  description: { x: 40, y: 128, width: 200, height: 32, textX: 0, textY: 2, maxLines: 2, colors: { fg: 1, shadow: 2 } },
  scrollArrows: { x: 160, top: 8, bottom: 120 },
  selectedCursor: { fg: 3, shadow: 2 },
  pouch: { x: 40, y: 76, oam: 64 },
  itemIcon: { x: 24, y: 147, oam: 32 },
} as const satisfies CaseLayout & Record<string, unknown>;

// SetDiscSpritePosition: TMs depois dos HMs; o disco desce e vai para a esquerda conforme o número.
export function discPosition(item: { tm?: number; hm?: number }): { x: number; y: number } {
  const { disc } = TM_CASE_LAYOUT;
  const index = item.hm !== undefined ? item.hm - 1 : (item.tm ?? 1) - 1 + disc.hms;
  const total = disc.tms + disc.hms;
  return { x: disc.x - Math.floor((disc.dx * index) / total), y: disc.y + Math.floor((disc.dy * index) / total) };
}
