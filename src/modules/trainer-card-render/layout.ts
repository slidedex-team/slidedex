import type { TrainerCardVersionGroup } from "./assets.js";

export interface TrainerCardPoint {
  x: number;
  y: number;
}

export interface TrainerCardRect extends TrainerCardPoint {
  width: number;
  height: number;
}

// Posições em pixels na tela 240x160 (tiles de BG x 8). Fontes: src/trainer_card.c de cada decomp.
export interface TrainerCardLayout {
  /** sTrainerCardWindowTemplates[1] (BG1): todas as coordenadas de texto são relativas a esta janela. */
  textWindow: TrainerCardRect;
  /** Janela 2 (BG3, tile 19,5) + sTrainerPicOffsets[região][gênero] (FRLG {13, 4}, Hoenn {1, 0}); foto 64x64. */
  trainerPic: TrainerCardPoint;
  /** DrawStarsAndBadgesOnCard: tile 143 em x = 15.., y = sStarYOffsets / yOffsets (7 nos dois cartões usados). */
  stars: TrainerCardPoint;
  /** DrawStarsAndBadgesOnCard: insígnia i (2x2 tiles) em x = 4 + 3i, y = 16 (pokefirered) / 15 (pokeemerald). */
  badges: TrainerCardPoint & { step: number };
  /** DrawCardBackStats: tiles 141 (em cima) e 157 (embaixo) ao lado de alguns números do verso. */
  statMarks: Partial<Record<"trades" | "unionRoom" | "berryCrush" | "contests", TrainerCardPoint>>;
  /** FRLG, PrintPokemonIconsOnCard: ícone i (4x4 tiles) em x = sPokemonIconXOffsets[i] + 3 = 3 + 4i, y = 15. */
  icons?: TrainerCardPoint & { step: number };
  /** FRLG, PrintStickersOnCard: adesivo i (2x2 tiles) em x = i * 3 + 2, y = 2. */
  stickers?: TrainerCardPoint & { step: number };
}

const tile = (x: number, y: number): TrainerCardPoint => ({ x: x * 8, y: y * 8 });

export const TRAINER_CARD_LAYOUT: Record<TrainerCardVersionGroup, TrainerCardLayout> = {
  // pokefirered src/trainer_card.c (cardType CARD_TYPE_FRLG)
  "firered-leafgreen": {
    textWindow: { x: 8, y: 8, width: 27 * 8, height: 18 * 8 },
    trainerPic: { x: 19 * 8 + 13, y: 5 * 8 + 4 },
    stars: tile(15, 7),
    badges: { ...tile(4, 16), step: 24 },
    statMarks: { trades: tile(26, 9), unionRoom: tile(27, 11), berryCrush: tile(21, 13) },
    icons: { ...tile(3, 15), step: 32 },
    stickers: { ...tile(2, 2), step: 24 },
  },
  // pokeemerald src/trainer_card.c (cardType CARD_TYPE_EMERALD, isHoenn = TRUE)
  emerald: {
    textWindow: { x: 8, y: 8, width: 28 * 8, height: 18 * 8 },
    trainerPic: { x: 19 * 8 + 1, y: 5 * 8 },
    stars: tile(15, 7),
    badges: { ...tile(4, 15), step: 24 },
    statMarks: { trades: tile(27, 9), contests: tile(27, 13) },
  },
};
