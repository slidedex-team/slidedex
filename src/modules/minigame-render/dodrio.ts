import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { createRenderContext, loadDefaultBattleAssets } from "../battle-render/scene.js";
import { image } from "../campaign/render.js";

/**
 * A tela do Dodrio Berry Picking (dodrio_berry_picking.c) vista pelo líder (multiplayerId 0, que fica no meio): o
 * céu (cor 0 da paleta 0) com as nuvens, a paisagem (BG_SCENERY), as Berries caindo em 11 posições de 24 em 24 pixels
 * (sActiveColumnMap: as pontas repetem a coluna do outro lado, porque a árvore dá a volta), os Dodrios em
 * GetDodrioXPos com a cabeça pronta esticada, as bordas da árvore puxadas até sTreeBorderXPos e os 10 quadrados da
 * barra de status (amarelos, cinza para cada Berry que caiu no chão e vermelhos quando faltam poucos).
 */

const DIR = "assets/dodrio/";
const SKY: Rgb = [230, 246, 255];
/** sActiveColumnMap[numPlayers - 1][0]: a coluna de cada uma das 11 posições na tela do líder (undefined = fora). */
const SLOTS: Record<number, (number | undefined)[]> = {
  3: [undefined, undefined, 2, 3, 4, 5, 6, 7, 2, undefined, undefined],
  4: [undefined, 1, 2, 3, 4, 5, 6, 7, 8, 1, undefined],
  5: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0],
};
/** GetDodrioXPos (em tiles). */
const DODRIO_X: Record<number, number[]> = { 3: [15, 21, 9], 4: [12, 18, 24, 6], 5: [15, 21, 27, 3, 9] };
/** sTreeBorderXPos: até onde as bordas se abrem (o último deslocamento é um tile antes). */
const TREE_X: Record<number, number> = { 3: 8, 4: 11, 5: 15 };
/** sAnims_Dodrio: normal, cabeça da direita, do meio, da esquerda e abaixado (64x64 cada). */
const POSE = { normal: 0, right: 1, middle: 2, left: 3, down: 4 };
/** MAX_FALL_DIST e EAT_FALL_DIST. */
export const MAX_FALL_DIST = 10;
export const EAT_FALL_DIST = 7;
const NAME_FG: Rgb = [74, 65, 57];
const NAME_SHADOW: Rgb = [238, 230, 205];

export interface DodrioScreenBerry {
  column: number;
  /** 0 azul, 1 verde, 2 dourada. */
  kind: number;
  /** fallDist (1 a EAT_FALL_DIST caindo). */
  fall: number;
  /** Chegou embaixo: comida (sAnim_Berry_Eaten) ou amassada no chão. */
  result?: "eaten" | "missed";
}

export interface DodrioScreen {
  players: { name: string; head: 0 | 1 | 2; shiny?: boolean; down?: boolean }[];
  berries: DodrioScreenBerry[];
  /** Berries que caíram no chão (quadrados cinza). */
  gray: number;
  names?: boolean;
}

export function dodrioX(playerIndex: number, count: number): number {
  return (DODRIO_X[count]?.[playerIndex] ?? 15) * 8;
}

export async function composeDodrio(screen: DodrioScreen): Promise<RgbaImage> {
  const target = createImage(240, 160);
  for (let i = 0; i < target.data.length; i += 4) target.data.set([SKY[0], SKY[1], SKY[2], 255], i);
  const count = Math.max(3, Math.min(5, screen.players.length));
  const cloud = await image(DIR + "cloud.png");
  blit(target, cloud, 230 - 32, 55 - 16);
  blit(target, cloud, 30 - 32, 74 - 16);
  blit(target, await image(DIR + "scenery.png"), 0, 0);

  const berries = await image(DIR + "berries.png");
  const slots = SLOTS[count]!;
  for (const berry of screen.berries) {
    const frame = berry.result === "eaten" ? 6 : berry.result === "missed" ? 3 + berry.kind : berry.kind;
    // SetBerryYPos: caindo em fallDist * 2 tiles; comida e amassada um tile acima (EAT_FALL_DIST e MAX_FALL_DIST)
    const y = berry.result === "eaten" ? (EAT_FALL_DIST * 2 - 1) * 8 : berry.result === "missed" ? (MAX_FALL_DIST * 2 - 1) * 8 : Math.max(1, Math.min(EAT_FALL_DIST, berry.fall)) * 16;
    slots.forEach((column, slot) => {
      if (column === berry.column) blit(target, cropImage(berries, 0, frame * 16, 16, 16), slot * 24 - 8, y - 8);
    });
  }

  const sheets = { normal: await image(DIR + "dodrio.png"), shiny: await image(DIR + "dodrio-shiny.png") };
  for (const [index, player] of screen.players.slice(0, 5).entries()) {
    const pose = player.down ? POSE.down : player.head === 0 ? POSE.left : player.head === 2 ? POSE.right : POSE.middle;
    blit(target, cropImage(player.shiny ? sheets.shiny : sheets.normal, 0, pose * 64, 64, 64), dodrioX(index, count) - 32, 136 - 32);
  }

  // as bordas da árvore: BG1HOFS = x * 8 (a da esquerda vai para a esquerda) e BG2HOFS = -(x * 8)
  const shift = ((TREE_X[count] ?? 8) - 1) * 8;
  blit(target, await image(DIR + "tree-left.png"), -shift, 0);
  blit(target, await image(DIR + "tree-right.png"), shift, 0);

  if (screen.names) {
    const ctx = await createRenderContext(await loadDefaultBattleAssets(), "firered-leafgreen");
    const fonts = ctx.fonts;
    for (const [index, player] of screen.players.slice(0, 5).entries()) {
      let name = player.name;
      while (name.length > 1 && measureText(encodeText(name, fonts.charmap), fonts.faces, "small") > 46) name = name.slice(0, -1);
      const width = measureText(encodeText(name, fonts.charmap), fonts.faces, "small");
      drawText(target, encodeText(name, fonts.charmap), { fonts: fonts.faces, font: "small", x: dodrioX(index, count) - Math.floor(width / 2), y: 147, colors: { fg: NAME_FG, shadow: NAME_SHADOW, bg: null } });
    }
  }

  // UpdateStatusBarAnim: amarelos à esquerda, cinza no fim; com mais de 6 cinza os amarelos ficam vermelhos
  const status = await image(DIR + "status.png");
  const gray = Math.max(0, Math.min(10, screen.gray));
  for (let i = 0; i < 10; i++) {
    const frame = i >= 10 - gray ? 1 : gray > 6 ? 2 : 0;
    blit(target, cropImage(status, 0, frame * 16, 16, 16), i * 16 + 48 - 8, 8 - 8);
  }
  return target;
}

export async function renderDodrio(screen: DodrioScreen, scale = 2): Promise<Buffer> {
  return encodePng(await composeDodrio(screen), scale);
}
