import { encodeGif } from "../battle-anim/gif.js";
import { blit, cloneImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { SHARD_VELOCITIES, type HatchClip, type HatchMon } from "../egg/hatchScene.js";
import { loadDefaultSprites } from "../battle-render/scene.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import { spindaPic } from "../sprites/spinda.js";
import { emeraldKit, frameOf, hoennImage, hoennManifest, print, sine } from "./kit.js";
import { drawAffineSprite, monEntrance, secondPicture, STILL } from "./monAnim.js";
import { BLACK5, blendImage, PaletteFade, WHITE5 } from "./palette.js";

/**
 * A cena de chocar do Emerald (egg_hatch.c, CB2_EggHatch). O ovo balança e racha como em Kanto, mas o Pokémon nasce em
 * (120, 75), sem a altura de cada espécie, crescendo (BATTLER_AFFINE_EMERGE), e faz a própria entrada antes da mensagem.
 */
const EGG = { x: 120, y: 75 };
/** sWinTemplates_EggHatch. */
const WINDOW = { x: 16, y: 120, width: 208, height: 32 };
const TEXTBOX_TOP = 112;
/** sAffineAnim_Battler_Emerge: começa em 0x28 e cresce 0x12 por quadro, por 12 quadros. */
const EMERGE = { from: 0x28, step: 0x12, frames: 12 };
const FANFARE = 200;
const PROMPT = 90;

interface Shard {
  frame: number;
  vx: number;
  vy: number;
  x: number;
  y: number;
}

export async function composeEmeraldHatch(mon: HatchMon, messages: { hatched: string; prompt: string }, options: { sprites?: SpriteRepository; seed?: number } = {}): Promise<{ frames: RgbaImage[]; durations: number[] }> {
  const kit = await emeraldKit();
  const sprites = options.sprites ?? (await loadDefaultSprites());
  const colors = hoennManifest<{ hatch: { bg: Rgb; fg: Rgb; shadow: Rgb } }>("trade").hatch;
  const [background, eggSheet, shardSheet] = await Promise.all(["hatch-background", "egg-hatch", "egg-shard"].map((name) => hoennImage("trade/" + name + ".png")));
  const pokemon = sprites.getPokemon(mon.species);
  const form = pokemon ? (sprites.findForm(pokemon, mon.form) ?? sprites.findForm(pokemon)) : undefined;
  const resolved = pokemon && form ? sprites.resolve({ pokemon, form }, { facing: "front", shiny: !!mon.shiny, gender: mon.gender, animated: false, versionGroup: "emerald" }) : undefined;
  const pic = resolved ? cropImage(await kit.battle.image(spindaPic(resolved.path, mon, "front")), 0, 0, 64, 64) : undefined;
  const pictures = [pic, (await secondPicture(mon.species, mon.shiny)) ?? pic] as const;
  const entrance = monEntrance(mon.species);

  const screenWith = (text: string, y: number) => {
    const image = cloneImage(background!);
    fillRect(image, WINDOW.x, WINDOW.y, WINDOW.width, WINDOW.height, colors.bg);
    print(image, kit, "normal", text, WINDOW.x, WINDOW.y + y, colors, { clip: WINDOW });
    return image;
  };
  const screens = { empty: background!, hatched: screenWith(messages.hatched, 3), prompt: screenWith(messages.prompt, 2) };
  let screen: keyof typeof screens = "empty";

  let seed = (options.seed ?? mon.species * 2654435761) >>> 0;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 24691) >>> 0) >>> 16);
  let shards: Shard[] = [];
  let velocity = 0;
  const addShards = (count: number) => {
    for (let i = 0; i < count; i++) {
      const [vx, vy] = SHARD_VELOCITIES[velocity++ % SHARD_VELOCITIES.length]!;
      shards.push({ frame: random() % 4, vx, vy, x: 0, y: 0 });
    }
  };

  const fade = new PaletteFade(16);
  const egg = { shown: true, frame: 0, x: 0, angle: 0 };
  const born = { shown: false, y: EGG.y, emerge: 0, entrance: -1 };
  const frames: RgbaImage[] = [];
  const durations: number[] = [];
  const draw = (hold = 1) => {
    const target = blendImage(cloneImage(screens[screen]), fade.bg, fade.color);
    const obj = (image: RgbaImage) => blendImage(image, fade.obj, fade.color);
    const textbox = cropImage(target, 0, TEXTBOX_TOP, 240, 160 - TEXTBOX_TOP);
    if (born.shown && pic) {
      const pose = born.entrance < 0 || born.entrance >= entrance.frames ? STILL : entrance.pose(born.entrance);
      const scale = born.entrance < 0 ? Math.trunc(0x10000 / Math.min(256, EMERGE.from + EMERGE.step * Math.min(EMERGE.frames, born.emerge))) : 256;
      const picture = pictures[pose.picture]!;
      if (!pose.hidden) drawAffineSprite(target, obj(pose.blend ? blendImage(picture, pose.blend.level, pose.blend.color) : picture), EGG.x + pose.x, born.y + pose.y, pose.matrix ?? [scale, 0, 0, scale]);
    }
    for (const shard of shards) blit(target, obj(cropImage(shardSheet!, shard.frame * 8, 0, 8, 8)), EGG.x - 4 + Math.trunc(shard.x / 256), EGG.y - 15 - 4 + Math.trunc(shard.y / 256));
    if (egg.shown) blit(target, obj(frameOf(eggSheet!, egg.frame, 32)), EGG.x - 16 + egg.x, EGG.y - 16);
    blit(target, textbox, 0, TEXTBOX_TOP);
    frames.push(target);
    durations.push(hold);
  };
  /** Um quadro de CB2_EggHatch: os sprites, a paleta e a tela. */
  const tick = (step?: () => void) => {
    step?.();
    for (const shard of shards) {
      shard.x += shard.vx;
      shard.y += shard.vy;
      shard.vy += 100;
    }
    shards = shards.filter((shard) => !(Math.trunc(shard.y / 256) > 20 && shard.vy > 0));
    fade.update();
    draw();
  };
  const wait = (count: number) => {
    for (let i = 0; i < count; i++) tick();
  };
  const shake = (count: number, amplitude: number, crack: () => void) => {
    for (let i = 1; i <= count; i++) {
      tick(() => {
        egg.angle = (egg.angle + 20) & 0xff;
        egg.x = (sine(egg.angle) * amplitude) >> 8;
        if (i === 15) crack();
      });
    }
    tick();
  };

  fade.begin(0, 16, 0, BLACK5);
  while (fade.active) tick();
  wait(31);
  shake(20, 1, () => {
    egg.frame = 1;
    addShards(1);
  });
  wait(30);
  shake(20, 2, () => (egg.frame = 2));
  wait(30);
  shake(38, 2, () => addShards(2));
  wait(51);
  // SpriteCB_Egg_Hatch: a tela vai para o branco com quatro cascas por quadro nos quatro primeiros
  for (let i = 0; i === 0 || fade.active; i++) {
    tick(() => {
      if (i === 0) fade.begin(-1, 0, 16, WHITE5);
      if (i < 4) addShards(4);
    });
  }
  egg.shown = false;
  born.shown = true;
  // SpriteCB_Egg_Reveal
  for (let i = 0; i <= 41; i++) {
    tick(() => {
      if (i === 8) fade.begin(-1, 16, 0, WHITE5);
      if (i <= 9) born.y--;
      born.emerge = i;
    });
  }
  for (let i = 0; i < entrance.frames; i++) tick(() => (born.entrance = i));
  born.entrance = entrance.frames;
  screen = "hatched";
  draw(FANFARE);
  screen = "prompt";
  draw(PROMPT);
  return { frames, durations };
}

export async function renderEmeraldHatchClip(mon: HatchMon, messages: { hatched: string; prompt: string }, options: { sprites?: SpriteRepository; scale?: number; seed?: number } = {}): Promise<HatchClip> {
  const { frames, durations } = await composeEmeraldHatch(mon, messages, options);
  const scale = options.scale ?? 3;
  const total = durations.slice(0, -1).reduce((sum, count) => sum + count, 0);
  return { gif: await encodeGif(frames, durations, scale, 1), png: await encodePng(frames.at(-1)!, scale), durationMs: Math.round((total * 1000) / 60) };
}
