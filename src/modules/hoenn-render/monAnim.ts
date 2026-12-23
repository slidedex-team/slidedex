import { existsSync } from "node:fs";
import { paths } from "../../shared/paths.js";
import type { BattleAssets } from "../battle-render/assets.js";
import { cropImage, type RgbaImage } from "../battle-render/image.js";
import type { Gender } from "../../domain/personality.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import { spindaPic } from "../sprites/spinda.js";
import { HOENN, hoennImage, hoennManifest } from "./kit.js";

/**
 * A entrada de cada Pokémon do Emerald (DoMonFrontSpriteAnimation): a figura troca de quadro (front_pic_anims.h) enquanto
 * o sprite se mexe (pokemon_animation.c, com a espera de sMonAnimationDelayTable). O movimento vem pronto do importador
 * (tools/scraper/hoenn/monAnims.ts), que roda o próprio C do jogo.
 */
type Frame = [x: number, y: number, a: number, b: number, c: number, d: number, color: number, level: number];

interface MonAnims {
  /** Cores de BlendPalette, com 5 bits por canal. */
  colors: [number, number, number][];
  anims: Record<string, Frame[]>;
  species: Record<string, { anim: number; delay?: number; picture?: [frame: number, duration: number][] }>;
}

export interface MonPose {
  /** O quadro da figura. */
  picture: 0 | 1;
  /** Quanto o centro anda. */
  x: number;
  y: number;
  /** A matriz do OAM em 8.8 (a, b, c, d); sem ela, o tamanho normal. */
  matrix?: readonly [number, number, number, number];
  hidden?: boolean;
  blend?: { color: readonly [number, number, number]; level: number };
}

export const STILL: MonPose = { picture: 0, x: 0, y: 0 };

export interface MonEntrance {
  /** Quantos quadros até o sprite parar (WaitAnimEnd espera o movimento e a figura). */
  frames: number;
  pose(frame: number): MonPose;
}

/** still: sem trocar a figura (o noCry do jogo, que só mexe o sprite). */
export function monEntrance(species: number, still = false): MonEntrance {
  const data = hoennManifest<MonAnims>("mon-anims");
  const entry = data.species[species];
  if (!entry) return { frames: 0, pose: () => STILL };
  const moves = data.anims[entry.anim]!;
  const delay = entry.delay ?? 0;
  const picture = still ? [] : (entry.picture ?? []);
  const pictureFrames = picture.reduce((sum, [, duration]) => sum + duration, 0);
  return {
    frames: Math.max(delay + moves.length, pictureFrames),
    pose: (frame) => {
      let at = frame;
      const shown = picture.find(([, duration]) => (at -= duration) < 0) ?? picture.at(-1);
      const move = frame < delay ? undefined : moves[Math.min(frame - delay, moves.length - 1)];
      if (!move) return { ...STILL, picture: (shown?.[0] ?? 0) as 0 | 1 };
      const [x, y, a, b, c, d, color, level] = move;
      return {
        picture: (shown?.[0] ?? 0) as 0 | 1,
        x,
        y,
        ...(a === 256 && !b && !c && d === 256 ? {} : { matrix: [a, b, c, d] as const }),
        ...(!a && !b && !c && !d ? { hidden: true } : {}),
        ...(level ? { blend: { color: data.colors[color]!, level } } : {}),
      };
    },
  };
}

/** O segundo quadro da figura; Castform, Deoxys, Spinda e Unown só têm um (HasTwoFramesAnimation). */
export async function secondPicture(species: number, shiny = false): Promise<RgbaImage | undefined> {
  if (!hoennManifest<MonAnims>("mon-anims").species[species]?.picture) return undefined;
  const file = "mon-anims/" + String(species).padStart(3, "0") + (shiny ? "-shiny" : "") + ".png";
  return existsSync(paths.resolve(HOENN + file)) ? hoennImage(file) : undefined;
}

/** Os dois quadros da figura de frente (o segundo repete o primeiro em quem só tem um). */
export async function frontPictures(assets: BattleAssets, sprites: SpriteRepository, mon: { species: number; gender: Gender; shiny?: boolean; form?: string; personality?: number }): Promise<readonly [RgbaImage, RgbaImage] | undefined> {
  const pokemon = sprites.getPokemon(mon.species);
  const form = pokemon ? (sprites.findForm(pokemon, mon.form) ?? sprites.findForm(pokemon)) : undefined;
  const resolved = pokemon && form ? sprites.resolve({ pokemon, form }, { facing: "front", shiny: !!mon.shiny, gender: mon.gender, animated: false, versionGroup: "emerald" }) : undefined;
  if (!resolved) return undefined;
  const picture = cropImage(await assets.image(spindaPic(resolved.path, mon, "front")), 0, 0, 64, 64);
  return [picture, (await secondPicture(mon.species, mon.shiny)) ?? picture];
}

/** Um sprite com matriz (ST_OAM_AFFINE_DOUBLE): centrado em (x, y), numa caixa com o dobro do tamanho. */
export function drawAffineSprite(target: RgbaImage, image: RgbaImage, x: number, y: number, matrix: readonly [number, number, number, number]): void {
  const [a, b, c, d] = matrix;
  const { width: w, height: h } = image;
  for (let dy = -h; dy < h; dy++) {
    const sy = y + dy;
    if (sy < 0 || sy >= target.height) continue;
    for (let dx = -w; dx < w; dx++) {
      const sx = x + dx;
      if (sx < 0 || sx >= target.width) continue;
      const tx = ((a * dx + b * dy) >> 8) + w / 2;
      const ty = ((c * dx + d * dy) >> 8) + h / 2;
      if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
      const from = (ty * w + tx) * 4;
      if (image.data[from + 3]) target.data.set(image.data.subarray(from, from + 4), (sy * target.width + sx) * 4);
    }
  }
}
