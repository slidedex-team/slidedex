import type { BattleRenderVersionGroup } from "../battle-render/assets.js";

export const PARTY_SIZE = 6;

export interface PartyWindow {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PartyPoint {
  x: number;
  y: number;
}

// sPartyBoxInfoRects: posições (relativas à janela do slot) de apelido, nível, gênero, HP, HP máx. e barra (FONT_SMALL).
export interface PartyInfoRects {
  nickname: PartyPoint;
  level: PartyPoint;
  gender: PartyPoint;
  hp: PartyPoint;
  maxHp: PartyPoint;
  hpBar: PartyPoint & { width: number };
  // descTextLeft/descTextTop: o texto que troca o HP (APTO, NÃO APTO, APRENDIDO, Sem uso.)
  description: PartyPoint;
}

// sPartyMenuSpriteCoords[PARTY_LAYOUT_SINGLE]: centro dos sprites (ícone, item segurado, status, Poké Ball).
export interface PartySlotSprites {
  icon: PartyPoint;
  item: PartyPoint;
  status: PartyPoint;
  ball: PartyPoint;
}

export interface PartyLayout {
  // sSinglePartyMenuWindowTemplate: slot 0 = janela 10x7 (coluna esquerda), 1..5 = janelas 18x3
  slots: PartyWindow[];
  infoRects: { left: PartyInfoRects; right: PartyInfoRects };
  sprites: PartySlotSprites[];
  // gText_Lv ({LV_2}) no FRLG, gText_LevelSymbol ({LV}) no Emerald
  levelPrefix: string;
  // sCancelButtonWindowTemplate + CreateCancelConfirmWindows: texto centralizado em 48 px a partir de x = 3, y = 1.
  // "CANCELAR" (40 px) passaria da borda do botão: maxRight limita o fim do texto ao interior do botão.
  cancel: { window: PartyWindow; offset: number; centerWidth: number; maxRight: number; textY: number; ball: PartyPoint };
  // sDefaultPartyMsgWindowTemplate + DisplayPartyMenuStdMessage (FONT_NORMAL)
  message: { window: PartyWindow; textX: number; textY: number };
}

const tile = (left: number, top: number, width: number, height: number): PartyWindow => ({ x: left * 8, y: top * 8, width: width * 8, height: height * 8 });

const SLOTS = [tile(1, 3, 10, 7), tile(12, 1, 18, 3), tile(12, 4, 18, 3), tile(12, 7, 18, 3), tile(12, 10, 18, 3), tile(12, 13, 18, 3)];

function sprites(rows: number[][]): PartySlotSprites[] {
  return rows.map(([ix, iy, hx, hy, sx, sy, bx, by]) => ({ icon: { x: ix!, y: iy! }, item: { x: hx!, y: hy! }, status: { x: sx!, y: sy! }, ball: { x: bx!, y: by! } }));
}

const CANCEL = { window: tile(24, 17, 6, 2), offset: 3, centerWidth: 48, maxRight: 45, textY: 1, ball: { x: 198, y: 148 } };

export const PARTY_LAYOUT: Record<BattleRenderVersionGroup, PartyLayout> = {
  "firered-leafgreen": {
    slots: SLOTS,
    infoRects: {
      left: { nickname: { x: 24, y: 11 }, level: { x: 32, y: 20 }, gender: { x: 64, y: 20 }, hp: { x: 38, y: 36 }, maxHp: { x: 53, y: 36 }, hpBar: { x: 24, y: 35, width: 48 }, description: { x: 12, y: 34 } },
      right: { nickname: { x: 22, y: 3 }, level: { x: 32, y: 12 }, gender: { x: 64, y: 12 }, hp: { x: 102, y: 12 }, maxHp: { x: 117, y: 12 }, hpBar: { x: 88, y: 10, width: 48 }, description: { x: 77, y: 4 } },
    },
    sprites: sprites([
      [16, 40, 20, 50, 56, 52, 16, 34],
      [104, 18, 108, 28, 144, 27, 102, 25],
      [104, 42, 108, 52, 144, 51, 102, 49],
      [104, 66, 108, 76, 144, 75, 102, 73],
      [104, 90, 108, 100, 144, 99, 102, 97],
      [104, 114, 108, 124, 144, 123, 102, 121],
    ]),
    levelPrefix: "{LV_2}",
    cancel: CANCEL,
    message: { window: tile(1, 17, 21, 2), textX: 0, textY: 2 },
  },
  emerald: {
    slots: SLOTS,
    infoRects: {
      left: { nickname: { x: 24, y: 11 }, level: { x: 32, y: 20 }, gender: { x: 64, y: 20 }, hp: { x: 38, y: 37 }, maxHp: { x: 53, y: 37 }, hpBar: { x: 24, y: 35, width: 48 }, description: { x: 12, y: 34 } },
      right: { nickname: { x: 22, y: 3 }, level: { x: 30, y: 12 }, gender: { x: 62, y: 12 }, hp: { x: 102, y: 12 }, maxHp: { x: 117, y: 12 }, hpBar: { x: 88, y: 10, width: 48 }, description: { x: 77, y: 4 } },
    },
    sprites: sprites([
      [16, 40, 20, 50, 50, 52, 16, 34],
      [104, 18, 108, 28, 136, 27, 102, 25],
      [104, 42, 108, 52, 136, 51, 102, 49],
      [104, 66, 108, 76, 136, 75, 102, 73],
      [104, 90, 108, 100, 136, 99, 102, 97],
      [104, 114, 108, 124, 136, 123, 102, 121],
    ]),
    levelPrefix: "{LV}",
    cancel: CANCEL,
    message: { window: tile(1, 17, 21, 2), textX: 0, textY: 1 },
  },
};

// AnimateSelectedPartyIcon: parado = x2 -4 (coluna direita) ou y2 -4 (slot grande, x == 16);
// selecionado = SpriteCB_BouncePartyMonIcon, que alterna y2 -3 (quadro 0) e +1 (quadro 1). A imagem usa o quadro 0.
export function iconOffset(slot: number, selected: boolean): PartyPoint {
  if (selected) return { x: 0, y: -3 };
  return slot === 0 ? { x: 0, y: -4 } : { x: -4, y: 0 };
}

// sSpriteTemplate_StatusIcons: anim = AILMENT_* - 1 (PSN, PRZ, SLP, FRZ, BRN, PKRS, FNT).
export const STATUS_FRAMES = { poison: 0, toxic: 0, paralysis: 1, sleep: 2, freeze: 3, burn: 4, fainted: 6 } as const;
