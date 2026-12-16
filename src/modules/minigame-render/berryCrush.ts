import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { createRenderContext, loadDefaultBattleAssets } from "../battle-render/scene.js";
import { image } from "../campaign/render.js";

/**
 * A tela do Berry Crush (berry_crush.c): o fundo (BG3) com a moldura do nome de cada jogador (CopyPlayerNameWindowGfxToBg),
 * o miolo do esmagador (sprite em 120,88), a boca do pote (BG2) e a tampa (BG1), as duas descendo junto com o depth
 * (gSpriteCoordOffsetY: 0 quando a tampa cai, até 32 no fim), os impactos de quem apertou (big quando apertou junto), o
 * pó brilhando que cai do pote (sparkleAmount * 2 + 3 brilhos) e o cronômetro M:SS:cc em 8x16 no alto à direita.
 */

const DIR = "assets/berry-crush/";
/** sPlayerIdToPosId: a posição de cada jogador (0 no alto ao centro, 1 e 2 à esquerda, 3 e 4 à direita). */
const POSITIONS: Record<number, number[]> = { 2: [1, 3], 3: [0, 1, 3], 4: [1, 3, 2, 4], 5: [0, 1, 3, 2, 4] };
/** sPlayerCoords: a moldura do nome (em tiles) e o impacto em relação a (120, 32). */
const SEATS = [
  { window: [0, 0], text: [0, 0], impact: [0, -16] },
  { window: [0, 3], text: [0, 3], impact: [-28, -4] },
  { window: [0, 6], text: [0, 6], impact: [-16, 20] },
  { window: [20, 3], text: [21, 3], impact: [28, -4] },
  { window: [20, 6], text: [21, 6], impact: [16, 20] },
];
const SPARKLES = [
  [0, 0],
  [-16, -4],
  [16, -4],
  [-8, -2],
  [8, -2],
  [-24, -8],
  [24, -8],
  [-32, -12],
  [32, -12],
  [-40, -16],
  [40, -16],
];
/** sBerryCrushTextColorTable[COLORID_BLACK] na paleta 8 do crusher.png. */
const NAME_FG: Rgb = [41, 41, 57];
const NAME_SHADOW: Rgb = [213, 213, 222];

export interface CrushScreen {
  players: { name: string }[];
  /** 0 (a tampa acabou de cair) a 32 (o fundo). */
  depth: number;
  /** Índices dos jogadores que apertaram no último intervalo. */
  pressed: number[];
  /** Apertaram juntos (sAnim_Impact_Big). */
  synced: boolean;
  /** sparkleAmount (0 a 4); undefined sem pó caindo. */
  sparkle?: number;
  bigSparkle?: boolean;
  /** Tempo de jogo; undefined esconde o cronômetro (HideTimer). */
  elapsedMs?: number;
}

async function drawTimer(target: RgbaImage, elapsedMs: number): Promise<void> {
  const digits = await image(DIR + "timer-digits.png");
  const digit = (value: number, x: number) => blit(target, cropImage(digits, 0, value * 16, 8, 16), x, 0);
  const frames = Math.floor(elapsedMs * 0.06);
  const minutes = Math.min(99, Math.floor(frames / 3600));
  const seconds = Math.floor((frames % 3600) / 60);
  const hundredths = Math.floor(((frames % 60) * 100) / 60);
  // DigitObjUtil: minutos sem o zero à esquerda (strConvMode 1), o resto com zeros
  if (minutes >= 10) digit(Math.floor(minutes / 10), 156);
  digit(minutes % 10, 164);
  blit(target, cropImage(digits, 0, 160, 8, 16), 172, 0);
  digit(Math.floor(seconds / 10), 180);
  digit(seconds % 10, 188);
  blit(target, cropImage(digits, 0, 160, 8, 16), 196, 0);
  digit(Math.floor(hundredths / 10), 204);
  digit(hundredths % 10, 212);
}

export async function composeBerryCrush(screen: CrushScreen): Promise<RgbaImage> {
  const assets = await loadDefaultBattleAssets();
  const ctx = await createRenderContext(assets, "firered-leafgreen");
  const fonts = ctx.fonts;
  const target = createImage(240, 160);
  const count = Math.max(2, Math.min(5, screen.players.length));
  const seats = POSITIONS[count]!;
  const depth = Math.max(0, Math.min(32, Math.round(screen.depth)));

  blit(target, await image(DIR + "bg.png"), 0, 0);
  for (const [index] of screen.players.slice(0, 5).entries()) {
    const seat = SEATS[seats[index]!]!;
    blit(target, await image(DIR + "name-window-" + seats[index] + ".png"), seat.window[0]! * 8, seat.window[1]! * 8);
  }
  blit(target, await image(DIR + "crusher-base.png"), 120 - 32, 88 - 32 + depth);
  if (screen.sparkle !== undefined) {
    const sheet = await image(DIR + "sparkle.png");
    for (let i = 0; i < Math.min(SPARKLES.length, screen.sparkle * 2 + 3); i++) {
      const [sx, sy] = SPARKLES[i]!;
      const frame = (screen.bigSparkle ? 6 + (i % 8) : i % 6) * 16;
      // no meio da queda: o brilho já se afastou do centro e desceu do pote
      blit(target, cropImage(sheet, 0, frame, 16, 16), 120 + sx! + Math.trunc(sx! / 2) - 8, 136 + sy! + (i % 3) * 6 - 8);
    }
  }
  blit(target, await image(DIR + "container-cap.png"), 0, 0);
  blit(target, await image(DIR + "crusher-top.png"), 0, depth);
  const impact = await image(DIR + "impact.png");
  for (const index of screen.pressed) {
    const seat = seats[index];
    if (seat === undefined) continue;
    const [ix, iy] = SEATS[seat]!.impact;
    blit(target, cropImage(impact, 0, (screen.synced ? 4 : 1) * 32, 32, 32), 120 + ix! - 16, 32 + iy! + depth - 16);
  }
  for (const [index, player] of screen.players.slice(0, 5).entries()) {
    const [tx, ty] = SEATS[seats[index]!]!.text;
    let name = player.name;
    while (name.length > 1 && measureText(encodeText(name, fonts.charmap), fonts.faces, "normal") > 70) name = name.slice(0, -1);
    const width = measureText(encodeText(name, fonts.charmap), fonts.faces, "normal");
    drawText(target, encodeText(name, fonts.charmap), { fonts: fonts.faces, font: "normal", x: tx! * 8 + 36 - Math.floor(width / 2), y: ty! * 8 + 1, colors: { fg: NAME_FG, shadow: NAME_SHADOW, bg: null } });
  }
  if (screen.elapsedMs !== undefined) await drawTimer(target, screen.elapsedMs);
  return target;
}

export async function renderBerryCrush(screen: CrushScreen, scale = 2): Promise<Buffer> {
  return encodePng(await composeBerryCrush(screen), scale);
}
