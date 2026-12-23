import type { MajorStatus } from "../../domain/pokemon/types.js";
import { trainerBackIdleFrame, trainerBackSheet, type BattleRenderVersionGroup } from "./assets.js";
import type { RenderContext } from "./healthbox.js";
import { blit, createImage, flipHorizontal, type RgbaImage } from "./image.js";
import {
  DOUBLE_SPRITE_SUBPRIORITY,
  PARTY_SUMMARY,
  TRAINER_BACK_CENTER,
  TRAINER_BACK_MULTI_X,
  TRAINER_FRONT,
  TRAINER_FRONT_MULTI,
  partySummaryBallCorner,
  partySummaryBarRect,
  trainerFrontCenterY,
  type PartySummarySide,
} from "./layout.js";

/** Treinador NPC de frente no lugar do oponente. */
export interface SceneTrainer {
  /** id de trainerFronts (nome do PNG do decomp: "leader-brock", "leader-roxanne", "leader-tate-and-liza"...). */
  pic: string;
  /** Pic que volta ao campo depois da vitória (OpponentHandleTrainerSlide): 32 px à direita da abertura. */
  defeated?: boolean;
}

/** Estado de um espaço da equipe na barra de Poké Balls (party status summary). */
export type BallStatus = "healthy" | "status" | "fainted" | "empty";

// CreatePartyStatusSummarySprites: oam.tileNum += 1 (espaço vazio ou ovo, HP_EMPTY_SLOT), += 3 (hp == 0) e
// += 2 (status1 != 0); sem alteração = bola cheia.
export const PARTY_BALL_TILE: Record<BallStatus, number> = { healthy: 0, empty: 1, status: 2, fainted: 3 };

const PARTY_SIZE = 6;

/** Estado da bola de um membro da equipe (null/ovo = espaço vazio, HP_EMPTY_SLOT). */
export function partyBallStatus(mon: { hp: number; status: MajorStatus | null; egg?: boolean } | null | undefined): BallStatus {
  if (!mon || mon.egg) return "empty";
  if (mon.hp <= 0) return "fainted";
  return mon.status ? "status" : "healthy";
}

/**
 * Tile (0..3) de cada sprite de bola, na ordem de ballIconSpritesIds (0 = mais à esquerda), a partir dos estados
 * na ordem da equipe. Segue CreatePartyStatusSummarySprites de cada jogo:
 * - multi (BATTLE_TYPE_MULTI, e no Emerald também BATTLE_TYPE_TWO_OPPONENTS no oponente): sem compactar;
 *   jogador: sprite i = membro i; oponente: sprite 5 - i = membro i.
 * - FRLG: conta os espaços não vazios (nValidMons) e usa partyInfo[i] nos primeiros; o resto vira bola vazia.
 *   Um ovo no meio da equipe sai como bola cheia (hp = HP_EMPTY_SLOT não é 0 e status = 0), como no jogo.
 * - Emerald: compacta; os membros vão a partir do sprite 0 (jogador) / 5 (oponente) e os vazios para a outra ponta.
 */
export function partySummaryTiles(statuses: readonly BallStatus[], side: PartySummarySide, versionGroup: BattleRenderVersionGroup, multi = false): number[] {
  const entries = Array.from({ length: PARTY_SIZE }, (_, i) => statuses[i] ?? "empty");
  const tiles = new Array<number>(PARTY_SIZE).fill(0);
  const slot = (i: number) => (side === "player" ? i : PARTY_SIZE - 1 - i);
  if (multi) {
    entries.forEach((entry, i) => (tiles[slot(i)] = PARTY_BALL_TILE[entry]));
    return tiles;
  }
  if (versionGroup === "firered-leafgreen") {
    const valid = entries.filter((entry) => entry !== "empty").length;
    entries.forEach((entry, i) => {
      tiles[slot(i)] = i >= valid ? PARTY_BALL_TILE.empty : entry === "empty" ? PARTY_BALL_TILE.healthy : PARTY_BALL_TILE[entry];
    });
    return tiles;
  }
  let filled = 0;
  let empties = 0;
  for (const entry of entries) {
    if (entry === "empty") tiles[slot(PARTY_SIZE - 1 - empties++)] = PARTY_BALL_TILE.empty;
    else tiles[slot(filled++)] = PARTY_BALL_TILE[entry];
  }
  return tiles;
}

export interface PartySummaryOptions {
  multi?: boolean;
  /** bar_Y (96 no jogador; 40 no oponente, 16 quando quem caiu na dupla é B_POSITION_OPPONENT_LEFT). */
  y?: number;
}

// Barra (subprioridade 10) e bolas por cima (subprioridade 9), ambas com oam.priority 1: o chamador desenha antes
// dos healthboxes (subprioridade 1, na frente).
export async function drawPartySummary(screen: RgbaImage, ctx: RenderContext, side: PartySummarySide, statuses: readonly BallStatus[], options: PartySummaryOptions = {}): Promise<void> {
  const { bar, balls } = ctx.set.partySummary;
  const y = options.y ?? PARTY_SUMMARY[side].y;
  const rect = partySummaryBarRect(side, y);
  const barImage = await ctx.assets.image(bar);
  blit(screen, rect.flip ? flipHorizontal(barImage) : barImage, rect.x, rect.y);
  const strip = await ctx.assets.image(balls.file);
  const size = PARTY_SUMMARY.ballSize;
  for (const [i, tile] of partySummaryTiles(statuses, side, ctx.versionGroup, options.multi).entries()) {
    const ball = createImage(size, size);
    blit(ball, strip, -tile * size, 0);
    const at = partySummaryBallCorner(side, i, y);
    blit(screen, ball, at.x, at.y);
  }
}

export interface PlacedTrainer {
  trainer: SceneTrainer;
  x: number;
  subpriority: number;
}

/**
 * Centro x e subprioridade de cada pic do oponente (OpponentHandleDrawTrainerPic / OpponentHandleTrainerSlide).
 * Dois treinadores = BATTLE_TYPE_TWO_OPPONENTS: o primeiro (treinador A) no flanco esquerdo (x 200, subprioridade 40)
 * e o segundo (B) no direito (x 152, subprioridade 50). Na derrota o jogo traz um treinador por vez
 * (BattleScript_LocalBattleWonLoseTexts: trainerslidein, fala, trainerslideout, próximo).
 */
export function placeFoeTrainers(trainers: readonly SceneTrainer[]): PlacedTrainer[] {
  if (trainers.length > 2) throw new Error("No máximo dois treinadores no lado do oponente");
  if (trainers.some((trainer) => trainer.defeated)) {
    if (trainers.length > 1) throw new Error("Na derrota só um treinador volta ao campo por vez");
    return [{ trainer: trainers[0]!, x: TRAINER_FRONT.defeatedX, subpriority: TRAINER_FRONT.defeatedSubpriority }];
  }
  if (trainers.length === 2) {
    return [
      { trainer: trainers[0]!, x: TRAINER_FRONT.twoOpponents.foe, subpriority: DOUBLE_SPRITE_SUBPRIORITY.foe },
      { trainer: trainers[1]!, x: TRAINER_FRONT.twoOpponents.foe2, subpriority: DOUBLE_SPRITE_SUBPRIORITY.foe2 },
    ];
  }
  return trainers.map((trainer) => ({ trainer, x: TRAINER_FRONT.x, subpriority: DOUBLE_SPRITE_SUBPRIORITY.foe }));
}

/** O parceiro na batalha multi: de costas (o Steven, ou outro jogador) ou, na Battle Tower, de frente com o jogador. */
export type PartnerTrainer = string | { front: string };

export interface PlacedPlayerTrainer {
  id: string;
  /** Os quadros da folha de costas; de frente é um só. */
  frames: RgbaImage[];
  idle: number;
  x: number;
  corner: { x: number; y: number };
  subpriority: number;
}

/** O jogador e o parceiro na abertura, cada um no seu lugar. */
export async function placePlayerTrainers(ctx: RenderContext, back: string, partner?: PartnerTrainer | null): Promise<PlacedPlayerTrainer[]> {
  if (partner && typeof partner === "object") {
    return Promise.all(
      (["player", "player2"] as const).map(async (side): Promise<PlacedPlayerTrainer> => {
        const id = side === "player" ? back : partner.front;
        const file = trainerFrontFile(ctx.set, id);
        if (!file) throw new Error("Treinador de frente desconhecido: " + id);
        const image = flipHorizontal(await ctx.assets.image(file));
        const x = TRAINER_FRONT_MULTI[side];
        const corner = trainerFrontCorner(ctx, id, x, image);
        return { id, frames: [image], idle: 0, x, corner: { x: corner.x, y: corner.y + TRAINER_FRONT_MULTI.dy }, subpriority: DOUBLE_SPRITE_SUBPRIORITY[side] };
      }),
    );
  }
  const backs: [string, number, number][] = partner
    ? [
        [back, TRAINER_BACK_MULTI_X.player, DOUBLE_SPRITE_SUBPRIORITY.player],
        [partner, TRAINER_BACK_MULTI_X.player2, DOUBLE_SPRITE_SUBPRIORITY.player2],
      ]
    : [[back, TRAINER_BACK_CENTER.x, DOUBLE_SPRITE_SUBPRIORITY.player]];
  return Promise.all(
    backs.map(async ([id, x, subpriority]): Promise<PlacedPlayerTrainer> => {
      const sheet = trainerBackSheet(ctx.set, id);
      if (!sheet) throw new Error("Treinador de costas desconhecido: " + id);
      const image = await ctx.assets.image(sheet.file);
      const frames = Array.from({ length: Math.max(1, Math.round(image.height / sheet.frameHeight)) }, (_, index) => {
        const frame = createImage(sheet.frameWidth, sheet.frameHeight);
        blit(frame, image, 0, -index * sheet.frameHeight);
        return frame;
      });
      return { id, frames, idle: trainerBackIdleFrame(ctx.versionGroup, id), x, corner: { x: x - sheet.frameWidth / 2, y: TRAINER_BACK_CENTER.y - sheet.frameHeight / 2 }, subpriority };
    }),
  );
}

/** Arquivo da foto de frente: "leaf@código" é a foto da Leaf com o visual do site. */
export function trainerFrontFile(set: Pick<RenderContext["set"], "trainerFronts">, pic: string): string | undefined {
  const [base, code] = pic.split("@") as [string, string | undefined];
  const file = set.trainerFronts[base];
  return file && code ? file + "@" + code : file;
}

/** Canto superior esquerdo do pic do treinador com centro em x (e y do gTrainerFrontPicCoords). */
export function trainerFrontCorner(ctx: Pick<RenderContext, "set">, pic: string, centerX: number, image: { width: number; height: number }): { x: number; y: number } {
  const size = ctx.set.trainerFrontCoords?.[pic.split("@")[0]!]?.size ?? 8;
  return { x: centerX - image.width / 2, y: trainerFrontCenterY(size) - image.height / 2 };
}

export async function drawTrainerFront(screen: RgbaImage, ctx: RenderContext, pic: string, centerX: number): Promise<void> {
  const file = trainerFrontFile(ctx.set, pic);
  if (!file) throw new Error("Treinador de frente desconhecido: " + pic);
  const image = await ctx.assets.image(file);
  const at = trainerFrontCorner(ctx, pic, centerX, image);
  blit(screen, image, at.x, at.y);
}
