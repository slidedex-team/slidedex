import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import type { BattleRenderVersionGroup, DoublesHealthboxPosition } from "./assets.js";
import { renderDoublesHealthbox, type RenderContext } from "./healthbox.js";
import { blit, createImage, encodePng, type RgbaImage } from "./image.js";
import { ACTIVE_BOUNCE, DOUBLE_BATTLER_COORDS, DOUBLE_SPRITE_SUBPRIORITY, MON_PIC_SIZE, SCREEN } from "./layout.js";
import {
  coord,
  createRenderContext,
  displayName,
  drawTextbox,
  loadDefaultBattleAssets,
  loadDefaultSprites,
  monSprite,
  type RenderBattleOptions,
  type SceneMon,
  type SceneTextbox,
} from "./scene.js";

/** Posição na tela da dupla (mesmos índices de batalhador do decomp: player=0, foe=1, player2=2, foe2=3). */
export type DoubleScenePosition = "player" | "foe" | "player2" | "foe2";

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
  const pic = await monSprite(ctx, sprites, mon, player ? "back" : "front");
  if (!pic) return;
  const center = DOUBLE_BATTLER_COORDS[position];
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

  const present = POSITIONS.filter((position) => scene.mons[position]);
  const bounce = (position: DoubleScenePosition, amount: number) => (position === active ? amount : 0);

  // Pokémon de trás para frente pela subprioridade (GetBattlerSpriteSubpriority).
  const bySubpriority = [...present].sort((a, b) => DOUBLE_SPRITE_SUBPRIORITY[b] - DOUBLE_SPRITE_SUBPRIORITY[a]);
  for (const position of bySubpriority) await drawMon(screen, ctx, sprites, scene.mons[position]!, position, bounce(position, ACTIVE_BOUNCE.mon));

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
