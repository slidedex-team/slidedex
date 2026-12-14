import type { BattleRenderVersionGroup } from "./assets.js";

// Tela do GBA
export const SCREEN = { width: 240, height: 160 } as const;

// battle_anim_mons.c sBattlerCoords[0] (batalha simples): centro do sprite 64x64.
export const BATTLER_COORDS = {
  player: { x: 72, y: 80 },
  foe: { x: 176, y: 40 },
} as const;

// battle_anim_mons.c sBattlerCoords[1] (batalha dupla), indexado por GetBattlerPosition: igual no FRLG e no Emerald.
export const DOUBLE_BATTLER_COORDS = {
  player: { x: 32, y: 80 },
  foe: { x: 200, y: 40 },
  player2: { x: 90, y: 88 },
  foe2: { x: 152, y: 32 },
} as const;

// battle_anim_mons.c GetBattlerSpriteSubpriority: subprioridade menor fica na frente (todos com oam.priority 2,
// gOamData_BattleSprite*Side). Ordem de desenho, de trás para frente: foe2 (50), foe (40), player (30), player2 (20).
export const DOUBLE_SPRITE_SUBPRIORITY = { player: 30, player2: 20, foe: 40, foe2: 50 } as const;

// battle_main.c DoBounceEffect/SpriteCB_BounceEffect no batalhador que escolhe (HandleInputChooseAction):
// y2 = Sin(i, 1) + 1, começando em i = 128 no healthbox (y2 = 1) e i = 192 no Pokémon (y2 = 0). Quadro inicial.
export const ACTIVE_BOUNCE = { healthbox: 1, mon: 0 } as const;

export const MON_PIC_SIZE = 64;

// battle_controller_player.c PlayerHandleDrawTrainerPic: x = 80, y = (8 - gTrainerBackPicCoords[id].size) * 4 + 80
// (size = 8 para todos os treinadores dos dois jogos).
export const TRAINER_BACK_CENTER = { x: 80, y: 80 } as const;

// battle_anim_throw.c AnimTask_ThrowBall: sai de (32, 80) e vai até (x do alvo, y do alvo - 16) em 34 quadros
// com arco de amplitude -40 (TranslateAnimHorizontalArc). SpriteCB_Ball_Bounce: cai Cos(0, 40) = 40 px.
export const BALL_THROW = {
  start: { x: 32, y: 80 },
  duration: 34,
  amplitude: -40,
  targetYOffset: -16,
  fall: 40,
  // SpriteCB_Ball_Wobble_Step: BALL_ROLL desloca x2 em 176/256 px por quadro durante 8 quadros (3 px)
  // enquanto o affine gira 3 unidades (de 256) por quadro.
  wobbleOffset: 3,
  wobbleAngle: 24,
} as const;

// battle_interface.c: posições dentro do healthbox (canto do sprite principal), em pixels.
// Os textos são impressos numa janela 64x16 (sHealthboxWindowTemplate) e copiados por tiles.
export const HEALTHBOX = {
  player: {
    nick: [
      { from: 0, width: 48, x: 16, y: 0 },
      { from: 48, width: 8, x: 64, y: 0 },
    ],
    level: [{ from: 0, width: 24, x: 72, y: 0 }],
    hpCurrent: [
      { from: 0, width: 8, x: 56, y: 16 },
      { from: 8, width: 16, x: 64, y: 16 },
    ],
    hpMax: [{ from: 0, width: 16, x: 80, y: 16 }],
    status: { x: 16, y: 24 },
    hpLabel: { x: 32, y: 16 },
    hpBar: { x: 48, y: 16 },
    expBar: { x: 32, y: 32 },
  },
  opponent: {
    nick: [{ from: 0, width: 56, x: 8, y: 0 }],
    level: [{ from: 0, width: 24, x: 64, y: 0 }],
    status: { x: 8, y: 16 },
    hpLabel: { x: 24, y: 16 },
    hpBar: { x: 40, y: 16 },
    ballCaught: { x: 8, y: 16 },
  },
  // Healthbox de dupla do jogador (dois OAM 64x32). UpdateNickInHealthbox (0x40 e 0x400), UpdateLvlInHealthbox
  // (0x420) e SpriteCB_HealthBar (x + 16) dão as mesmas posições da simples; o status vai para o tile 0x12
  // (UpdateStatusIconInHealthbox), uma linha acima, e não há números de HP nem barra de EXP.
  doublesPlayer: {
    nick: [
      { from: 0, width: 48, x: 16, y: 0 },
      { from: 48, width: 8, x: 64, y: 0 },
    ],
    level: [{ from: 0, width: 24, x: 72, y: 0 }],
    status: { x: 16, y: 16 },
    hpLabel: { x: 32, y: 16 },
    hpBar: { x: 48, y: 16 },
  },
} as const;

export type PaletteRef = "textbox" | "menu" | "pp";

export interface TextWindow {
  x: number;
  y: number;
  width: number;
  height: number;
  font: string;
  textX: number;
  textY: number;
  lineSpacing: number;
  palette: PaletteRef;
  fill: number;
  fg: number;
  shadow: number;
  // pixels extras de recorte à direita (sem preencher): "MOCHILA" em {CLEAR_TO 56} ocupa 98 px numa janela de 96,
  // e as colunas 232-233 da caixa já são o miolo branco do menu.
  overflow?: number;
}

export type WindowId = "message" | "actionPrompt" | "actionMenu" | "move1" | "move2" | "move3" | "move4" | "pp" | "ppRemaining" | "moveType";

const tile = (x: number, y: number, width: number, height: number) => ({ x: x * 8, y: y * 8, width: width * 8, height: height * 8 });

// battle_bg.c sStandardBattleWindowTemplates (BG0 rolado: linhas 35/55 aparecem na linha 15) e
// battle_message.c sTextOnWindowsInfo_Normal (fonte, x/y do texto, lineSpacing e cores).
export const TEXT_WINDOWS: Record<BattleRenderVersionGroup, Record<WindowId, TextWindow>> = {
  "firered-leafgreen": {
    message: { ...tile(1, 15, 28, 4), font: "normal", textX: 2, textY: 2, lineSpacing: 2, palette: "textbox", fill: 15, fg: 1, shadow: 6 },
    actionPrompt: { ...tile(1, 15, 14, 4), font: "normal", textX: 2, textY: 2, lineSpacing: 2, palette: "textbox", fill: 15, fg: 1, shadow: 6 },
    actionMenu: { ...tile(17, 15, 12, 4), font: "normal-copy-1", textX: 0, textY: 2, lineSpacing: 2, palette: "menu", fill: 14, fg: 13, shadow: 15, overflow: 2 },
    move1: { ...tile(2, 15, 8, 2), font: "small", textX: 0, textY: 1, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15 },
    move2: { ...tile(11, 15, 8, 2), font: "small", textX: 0, textY: 1, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15 },
    move3: { ...tile(2, 17, 8, 2), font: "small", textX: 0, textY: 1, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15 },
    move4: { ...tile(11, 17, 8, 2), font: "small", textX: 0, textY: 1, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15 },
    pp: { ...tile(21, 15, 3, 2), font: "small", textX: 0, textY: 2, lineSpacing: 0, palette: "pp", fill: 14, fg: 12, shadow: 11 },
    ppRemaining: { ...tile(24, 15, 5, 2), font: "normal-copy-1", textX: 10, textY: 2, lineSpacing: 2, palette: "pp", fill: 14, fg: 12, shadow: 11 },
    moveType: { ...tile(21, 17, 8, 2), font: "small", textX: 0, textY: 2, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15 },
  },
  emerald: {
    message: { ...tile(2, 15, 26, 4), font: "normal", textX: 0, textY: 1, lineSpacing: 0, palette: "textbox", fill: 15, fg: 1, shadow: 6 },
    actionPrompt: { ...tile(1, 15, 14, 4), font: "normal", textX: 1, textY: 1, lineSpacing: 0, palette: "textbox", fill: 15, fg: 1, shadow: 6 },
    actionMenu: { ...tile(17, 15, 12, 4), font: "normal", textX: 0, textY: 1, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15, overflow: 2 },
    move1: { ...tile(2, 15, 8, 2), font: "narrow", textX: 0, textY: 1, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15 },
    move2: { ...tile(11, 15, 8, 2), font: "narrow", textX: 0, textY: 1, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15 },
    move3: { ...tile(2, 17, 8, 2), font: "narrow", textX: 0, textY: 1, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15 },
    move4: { ...tile(11, 17, 8, 2), font: "narrow", textX: 0, textY: 1, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15 },
    pp: { ...tile(21, 15, 4, 2), font: "narrow", textX: 0, textY: 1, lineSpacing: 0, palette: "pp", fill: 14, fg: 12, shadow: 11 },
    ppRemaining: { ...tile(25, 15, 4, 2), font: "normal", textX: 2, textY: 1, lineSpacing: 0, palette: "pp", fill: 14, fg: 12, shadow: 11 },
    moveType: { ...tile(21, 17, 8, 2), font: "narrow", textX: 0, textY: 1, lineSpacing: 0, palette: "menu", fill: 14, fg: 13, shadow: 15 },
  },
};

// Fonte trocada no meio do texto do tipo (MoveSelectionDisplayMoveType: EXT_CTRL_CODE_FONT).
export const MOVE_TYPE_NAME_FONT: Record<BattleRenderVersionGroup, string> = {
  "firered-leafgreen": "normal-copy-1",
  emerald: "normal",
};

// ConvertIntToDecimalStringN com STR_CONV_MODE_RIGHT_ALIGN: o FRLG completa com CHAR_SPACE (0x00) e o
// Emerald com CHAR_SPACER (0x77).
export const RIGHT_ALIGN_PAD: Record<BattleRenderVersionGroup, string> = {
  "firered-leafgreen": " ",
  emerald: "{SPACER}",
};

// ActionSelectionCreateCursorAt: tile (16 + 7 * (pos & 1), 35 + (pos & 2)); MoveSelectionCreateCursorAt: (1 + 9 * (pos & 1), 55 + (pos & 2)).
export function actionCursorPosition(position: number): { x: number; y: number } {
  return { x: (16 + 7 * (position & 1)) * 8, y: (15 + (position & 2)) * 8 };
}

export function moveCursorPosition(position: number): { x: number; y: number } {
  return { x: (1 + 9 * (position & 1)) * 8, y: (15 + (position & 2)) * 8 };
}

// GetCurrentPpToMaxPpState (battle_message.c): 3 = normal, 0 = metade, 1 = um quarto, 2 = zerado.
export function ppState(current: number, max: number): number {
  if (max === current) return 3;
  if (max <= 2) return current > 1 ? 3 : 2 - current;
  if (max <= 7) return current > 2 ? 3 : 2 - current;
  if (current === 0) return 2;
  if (current <= Math.floor(max / 4)) return 1;
  if (current > Math.floor(max / 2)) return 3;
  return 0;
}

// CalcBarFilledPixels com valor parado (receivedValue = 0): pixels por tile da barra.
export function barFilledPixels(value: number, max: number, tiles: number): { perTile: number[]; total: number } {
  const totalPixels = tiles * 8;
  const clamped = Math.max(0, Math.min(value, max));
  let fill = max > 0 ? Math.floor((clamped * totalPixels) / max) : 0;
  const perTile = new Array<number>(tiles).fill(0);
  if (fill === 0 && clamped > 0) {
    perTile[0] = 1;
    return { perTile, total: 1 };
  }
  const total = fill;
  for (let i = 0; i < tiles; i++) {
    if (fill >= 8) perTile[i] = 8;
    else {
      perTile[i] = fill;
      break;
    }
    fill -= 8;
  }
  return { perTile, total };
}

// MoveBattleBarGraphically: > 50% verde, > 20% amarela, senão vermelha (sobre os 48 pixels).
export function hpBarColor(totalPixels: number): "green" | "yellow" | "red" {
  if (totalPixels > (48 * 50) / 100) return "green";
  if (totalPixels > Math.floor((48 * 20) / 100)) return "yellow";
  return "red";
}
