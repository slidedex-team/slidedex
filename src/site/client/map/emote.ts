import { frames } from "./actors.js";

/**
 * O balão "!!" do VS Seeker (FLDEFF_DOUBLE_EXCL_MARK_ICON, trainer_see.c): os quadros 3, 4 e 5 de
 * graphics/misc/emoticons.png (16x16 cada), com a paleta do jogador (o sprite usa a paleta 0 do OBJ, a de player.pal).
 * Sem DOM: os testes rodam isto no Node.
 */
export const EMOTE_COLORS: Record<string, string> = { "5": "#4141d5", "6": "#39397b", "7": "#73a4c5", "9": "#eeeeff", a: "#b4b4d5" };

/** sAnimCmd_DoubleExclMark: o balão abrindo (4 quadros do GBA), quase aberto (4) e o "!!" (52; aqui fica até a batalha). */
export const EMOTE_FRAMES: string[][] = [
  ["0000000990000000", "0000009aa9000000", "0000009779000000", "0000009999000000", "0000009999000000", "0000009999000000", "0000009999000000", "0000009779000000", "0000009aa9000000", "0000000990000000", "0000000000000000", "0000000000000000", "0000000000000000", "0000000000000000", "0000000000000000", "0000000000000000"],
  ["0000000000000000", "0000000000000000", "0000000000000000", "0000000000000000", "0000000000000000", "0000999999990000", "0009a777777a9000", "009a7aaaaaa7a900", "0097a999999a7900", "0097966999997900", "0097999995597900", "0097999995597900", "009a79999997a900", "0009a777777a9000", "0000999999990000", "0000000000000000"],
  ["0000000000000000", "0009999999999000", "009a77777777a900", "09a7aaaaaaaa7a90", "097a99999999a790", "0979966996699790", "0979966996699790", "0979966996699790", "0979966996699790", "0979966996699790", "0979999999999790", "0979966996699790", "09a7999999997a90", "009a77777777a900", "0009999999999000", "0000000000000000"],
];

/**
 * SpriteCB_TrainerIcons: o pulo do balão quando aparece, quadro a quadro (sData4 += sData3, sData3 começa em -5 e
 * cresce 1 por quadro até sData4 voltar a 0).
 */
const LIFT = [-5, -9, -12, -14, -15, -15, -14, -12, -9, -5];
/** O balão inteiro já parado (o pulo e os dois quadros de abrir). */
export const EMOTE_POP = frames(Math.max(LIFT.length, 8));

/** O quadro e quanto o balão está acima do lugar dele, ms depois de aparecer (já parado: o "!!" no lugar). */
export function emoteAt(elapsed: number): { frame: number; lift: number } {
  const tick = Math.max(0, Math.floor(elapsed / frames(1)));
  return { frame: tick < 4 ? 0 : tick < 8 ? 1 : 2, lift: LIFT[tick] ?? 0 };
}

/**
 * O canto de cima do balão para quem tem o bloco em y (pixels do mapa) e o desenho com altura h: o centro do balão
 * fica 16 px acima do centro do boneco (sprite->y = objEventSprite->y - 16), e o centro do boneco fica h/2 acima do pé
 * (o pé no fim do bloco). Para um boneco de 32 px, o balão cobre os 8 px de cima da cabeça.
 */
export function emoteTop(y: number, h: number): number {
  return y + 16 - h / 2 - 16 - 8;
}
