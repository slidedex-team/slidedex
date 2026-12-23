import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import { trainerBackIdleFrame, trainerBackSheet, type BattleRenderVersionGroup, type DoublesHealthboxPosition } from "./assets.js";
import { renderDoublesHealthbox, type RenderContext } from "./healthbox.js";
import { blit, createImage, encodePng, type RgbaImage } from "./image.js";
import { ACTIVE_BOUNCE, DOUBLE_BATTLER_COORDS, DOUBLE_SPRITE_SUBPRIORITY, MON_PIC_SIZE, PARTY_SUMMARY, SCREEN, TRAINER_BACK_CENTER, TRAINER_BACK_MULTI_X } from "./layout.js";
import {
  coord,
  createRenderContext,
  displayName,
  drawTextbox,
  loadDefaultBattleAssets,
  loadDefaultSprites,
  monSprite,
  substituteDoll,
  type RenderBattleOptions,
  type SceneMon,
  type ScenePartyStatus,
  type SceneTextbox,
} from "./scene.js";
import { drawPartySummary, drawTrainerFront, placeFoeTrainers, type SceneTrainer } from "./trainer.js";

/** Posição na tela da dupla (mesmos índices de batalhador do decomp: player=0, foe=1, player2=2, foe2=3). */
export type DoubleScenePosition = "player" | "foe" | "player2" | "foe2";

export interface DoublePartyStatus extends ScenePartyStatus {
  /**
   * Bolas do oponente sem compactar, seis espaços fixos (BATTLE_TYPE_TWO_OPPONENTS/MULTI): os 3 primeiros do
   * treinador A e os 3 seguintes do B. Padrão: true quando foeTrainers tem dois treinadores.
   */
  twoOpponents?: boolean;
  /**
   * Barra mostrada no meio da batalha quando o oponente vai mandar o próximo: posição que ficou vazia.
   * "foe" (B_POSITION_OPPONENT_LEFT) sobe a barra para y 16; "foe2" e a abertura (ausente) usam y 40.
   */
  foeSwitchIn?: "foe" | "foe2" | null;
}

export interface DoubleBattleScene {
  versionGroup: BattleRenderVersionGroup;
  environment?: string;
  /** null/ausente = posição vazia (treinador sem reserva). */
  mons: Partial<Record<DoubleScenePosition, SceneMon | null>>;
  /**
   * Batalhador que está escolhendo: nome padrão do "O que X vai fazer?" e o quadro inicial do DoBounceEffect
   * (healthbox 1 px abaixo). Os números de HP não mudam: na dupla o jogo só os mostra se o jogador apertar START.
   */
  active?: "player" | "player2" | null;
  /** Abertura: treinador de costas (id de trainerBacks) no lugar dos Pokémon do jogador (que não são desenhados). */
  playerTrainer?: string | null;
  /** Batalha multi: o parceiro de costas ao lado do jogador (o jogador vai para x 32 e o parceiro para x 90). */
  partnerTrainer?: string | null;
  /** Um treinador (Tate & Liza, dupla comum) no centro ou dois lado a lado (BATTLE_TYPE_TWO_OPPONENTS). */
  foeTrainers?: SceneTrainer[] | null;
  partyStatus?: DoublePartyStatus | null;
  textbox?: SceneTextbox;
  gameCase?: boolean;
}

const HEALTHBOX_POSITION: Record<DoubleScenePosition, DoublesHealthboxPosition> = {
  player: "player",
  foe: "opponent",
  player2: "player2",
  foe2: "opponent2",
};

const POSITIONS: DoubleScenePosition[] = ["player", "foe", "player2", "foe2"];

function isPlayerSide(position: DoubleScenePosition): boolean {
  return position === "player" || position === "player2";
}

// Sprite 64x64 criado em (GetBattlerSpriteCoord X, GetBattlerSpriteDefault_Y): y = sBattlerCoords[1].y + y_offset
// (gMonBackPicCoords no lado do jogador; gMonFrontPicCoords menos gEnemyMonElevation no oponente, GetBattlerSpriteFinal_Y).
async function drawMon(screen: RgbaImage, ctx: RenderContext, sprites: SpriteRepository, mon: SceneMon, position: DoubleScenePosition, yShift: number): Promise<void> {
  const player = isPlayerSide(position);
  const center = DOUBLE_BATTLER_COORDS[position];
  const doll = mon.substitute ? await substituteDoll(ctx, player ? "back" : "front") : undefined;
  if (doll) {
    blit(screen, doll.image, center.x - MON_PIC_SIZE / 2, center.y + doll.dy + yShift - MON_PIC_SIZE / 2);
    return;
  }
  const pic = await monSprite(ctx, sprites, mon, player ? "back" : "front");
  if (!pic) return;
  const { front, back, elevation } = ctx.set.picCoords;
  const offset = player ? coord(back, mon.species, mon.form) : coord(front, mon.species, mon.form) - coord(elevation, mon.species, mon.form);
  blit(screen, pic, center.x - MON_PIC_SIZE / 2, center.y + offset + yShift - MON_PIC_SIZE / 2);
}

export async function composeDoubleBattleScene(scene: DoubleBattleScene, options: RenderBattleOptions = {}): Promise<RgbaImage> {
  const assets = options.assets ?? (await loadDefaultBattleAssets());
  const sprites = options.sprites ?? (await loadDefaultSprites());
  const ctx = await createRenderContext(assets, scene.versionGroup);
  const gameCase = scene.gameCase ?? true;
  const active = scene.active ?? null;
  const screen = createImage(SCREEN.width, SCREEN.height);

  const background = ctx.set.backgrounds[scene.environment ?? "grass"] ?? ctx.set.backgrounds.grass!;
  blit(screen, await assets.image(background), 0, 0);

  const playerTrainer = scene.playerTrainer ?? null;
  const present = POSITIONS.filter((position) => scene.mons[position] && !(playerTrainer && isPlayerSide(position)));
  const bounce = (position: DoubleScenePosition, amount: number) => (position === active ? amount : 0);

  // Sprites de batalhador de trás para frente pela subprioridade (GetBattlerSpriteSubpriority; os pics de treinador
  // usam a do batalhador que os cria, PlayerHandleDrawTrainerPic na posição 0 = 30).
  const draws: { subpriority: number; draw: () => Promise<void> }[] = present.map((position) => ({
    subpriority: DOUBLE_SPRITE_SUBPRIORITY[position],
    draw: () => drawMon(screen, ctx, sprites, scene.mons[position]!, position, bounce(position, ACTIVE_BOUNCE.mon)),
  }));
  for (const placed of placeFoeTrainers(scene.foeTrainers ?? [])) {
    draws.push({ subpriority: placed.subpriority, draw: () => drawTrainerFront(screen, ctx, placed.trainer.pic, placed.x) });
  }
  const partnerTrainer = playerTrainer ? (scene.partnerTrainer ?? null) : null;
  const backs: [string, number, number][] = playerTrainer
    ? partnerTrainer
      ? [
          [playerTrainer, TRAINER_BACK_MULTI_X.player, DOUBLE_SPRITE_SUBPRIORITY.player],
          [partnerTrainer, TRAINER_BACK_MULTI_X.player2, DOUBLE_SPRITE_SUBPRIORITY.player2],
        ]
      : [[playerTrainer, TRAINER_BACK_CENTER.x, DOUBLE_SPRITE_SUBPRIORITY.player]]
    : [];
  for (const [id, x, subpriority] of backs) {
    const sheet = trainerBackSheet(ctx.set, id);
    if (!sheet) throw new Error("Treinador de costas desconhecido: " + id);
    draws.push({
      subpriority,
      draw: async () => {
        const frame = createImage(sheet.frameWidth, sheet.frameHeight);
        blit(frame, await assets.image(sheet.file), 0, -trainerBackIdleFrame(scene.versionGroup, id) * sheet.frameHeight);
        blit(screen, frame, x - sheet.frameWidth / 2, TRAINER_BACK_CENTER.y - sheet.frameHeight / 2);
      },
    });
  }
  draws.sort((a, b) => b.subpriority - a.subpriority);
  for (const { draw } of draws) await draw();

  const party = scene.partyStatus;
  if (party?.player) await drawPartySummary(screen, ctx, "player", party.player, { multi: !!scene.partnerTrainer });
  if (party?.foe) {
    const y = party.foeSwitchIn === "foe" ? PARTY_SUMMARY.foeSwitchingLeftY : PARTY_SUMMARY.foe.y;
    await drawPartySummary(screen, ctx, "foe", party.foe, { y, multi: party.twoOpponents ?? (scene.foeTrainers?.length ?? 0) === 2 });
  }

  // Healthboxes (oam.priority 1, acima dos Pokémon com priority 2). Todos têm subprioridade 1, então SortSprites
  // desempata pelo oam.y: o de baixo fica na frente (o da direita cobre a ponta do da esquerda).
  const boxes = present.map((position) => {
    const at = ctx.set.doubles.healthbox[HEALTHBOX_POSITION[position]];
    return { position, x: at.x, y: at.y + bounce(position, ACTIVE_BOUNCE.healthbox) };
  });
  boxes.sort((a, b) => a.y - b.y);
  for (const { position, x, y } of boxes) {
    const mon = scene.mons[position]!;
    const box = await renderDoublesHealthbox(ctx, { ...mon, name: displayName(mon.name, gameCase) }, HEALTHBOX_POSITION[position]);
    blit(screen, box, x, y);
  }

  const chooser = (active && scene.mons[active]) || scene.mons.player || scene.mons.player2;
  await drawTextbox(screen, ctx, scene.textbox ?? { mode: "empty" }, chooser?.name ?? "", gameCase);
  return screen;
}

// PNG da cena de dupla (240x160 ampliado com vizinho mais próximo; escala padrão 3 = 720x480).
export async function renderDoubleBattleScene(scene: DoubleBattleScene, options: RenderBattleOptions = {}): Promise<Buffer> {
  return encodePng(await composeDoubleBattleScene(scene, options), options.scale ?? 3);
}
