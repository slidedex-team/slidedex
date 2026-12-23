import { readFile } from "node:fs/promises";
import type { Gender } from "../../domain/personality.js";
import { encodeGif } from "../battle-anim/gif.js";
import { drawText, encodeText } from "../battle-render/font.js";
import { blit, cloneImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets, loadDefaultSprites } from "../battle-render/scene.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import { spindaPic } from "../sprites/spinda.js";
import type { BattleRenderVersionGroup } from "../battle-render/assets.js";
import { renderEmeraldHatchClip } from "../hoenn-render/hatch.js";
import { paths } from "../../shared/paths.js";

/** O Pokémon que sai do ovo. */
export interface HatchMon {
  species: number;
  form?: string;
  shiny?: boolean;
  gender: Gender;
  /** As manchas do Spinda (DrawSpindaSpots no pic que sai do ovo). */
  personality?: number;
}

export interface HatchClip {
  gif: Buffer;
  png: Buffer;
  /** Duração até a última imagem (ms), sem a parada final. */
  durationMs: number;
}

const DIR = "assets/egg/";
// CreateSprite(&sSpriteTemplate_EggHatch, 120, 75), CreateEggShardSprite(120, 60), EggHatchCreateMonSprite (120, 70)
const EGG = { x: 120 - 16, y: 75 - 16 };
const SHARD = { x: 120 - 4, y: 60 - 4 };
const MON = { x: 120 - 32, y: 70 - 32 };
// sWinTemplates_EggHatch: (2, 15), 26x4 tiles; EggHatchPrintMessage em (0, 3)
const WINDOW = { x: 16, y: 120, width: 208, height: 32 };
// sEggShardVelocities (Q_8_8)
export const SHARD_VELOCITIES: [number, number][] = [
  [-384, -960], [-1280, -768], [896, -768], [-1024, -960], [512, -384], [-128, -1728], [1280, -576], [-384, -960], [1024 + 128, -384],
  [-256, -1728], [1024, -576], [-896, -960], [256, -384], [-900, -1728], [1152, -576], [-128, -1920], [256, -1152], [-640, -576], [640, -1920],
];
const SINE = Array.from({ length: 256 }, (_, i) => Math.round(Math.sin((i * Math.PI) / 128) * 256));
/** Sin(): (gSineTable[i] * amplitude) >> 8 */
const sin = (index: number, amplitude: number) => (SINE[index & 0xff]! * amplitude) >> 8;
/** Divisão do C (trunca para zero). */
const div = (a: number, b: number) => Math.trunc(a / b);

interface Shard {
  frame: number;
  vx: number;
  vy: number;
  x: number;
  y: number;
  dead?: boolean;
}

/** BlendPalette com coeficiente 0-16 para preto ou branco. */
function fade(image: RgbaImage, level: number, to: Rgb): RgbaImage {
  if (level <= 0) return image;
  const out = cloneImage(image);
  for (let i = 0; i < out.data.length; i += 4) {
    for (let c = 0; c < 3; c++) out.data[i + c] = out.data[i + c]! + Math.round(((to[c]! - out.data[i + c]!) * level) / 16);
  }
  return out;
}

let hatchText: Promise<{ text: { bg: Rgb; fg: Rgb; shadow: Rgb } }> | undefined;

/**
 * A cena de chocar (daycare.c CB2_EggHatch_1 e SpriteCB_Egg_0..5): o ovo balança e racha três vezes, as cascas
 * voam, a tela fica branca e o Pokémon aparece; depois "X saiu do Ovo!" e a pergunta do apelido.
 */
export async function renderHatchClip(mon: HatchMon, messages: { hatched: string; prompt: string }, options: { sprites?: SpriteRepository; scale?: number; seed?: number; versionGroup?: BattleRenderVersionGroup } = {}): Promise<HatchClip> {
  if (options.versionGroup === "emerald") return renderEmeraldHatchClip(mon, messages, options);
  const assets = await loadDefaultBattleAssets();
  const sprites = options.sprites ?? (await loadDefaultSprites());
  const fonts = await assets.fontSet("firered-leafgreen");
  const colors = (await (hatchText ??= readFile(paths.resolve(DIR + "hatch.json"), "utf8").then((text) => JSON.parse(text)))).text;
  const [background, eggSheet, shardSheet] = await Promise.all([assets.image(DIR + "background.png"), assets.image(DIR + "hatch.png"), assets.image(DIR + "shard.png")]);
  const eggFrames = [0, 1, 2, 3].map((i) => cropImage(eggSheet, 0, i * 32, 32, 32));
  const shardFrames = [0, 1, 2, 3].map((i) => cropImage(shardSheet, i * 8, 0, 8, 8));
  const pokemon = sprites.getPokemon(mon.species);
  const form = pokemon ? (sprites.findForm(pokemon, mon.form) ?? sprites.findForm(pokemon)) : undefined;
  const resolved = pokemon && form ? sprites.resolve({ pokemon, form }, { facing: "front", shiny: !!mon.shiny, gender: mon.gender, animated: false, versionGroup: "firered-leafgreen" }) : undefined;
  const pic = resolved ? cropImage(await assets.image(spindaPic(resolved.path, mon, "front")), 0, 0, 64, 64) : undefined;
  const yOffset = assets.set("firered-leafgreen").picCoords.front[String(mon.species)] ?? 0;

  let seed = (options.seed ?? mon.species * 2654435761) >>> 0;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 24691) >>> 0) >>> 16);
  const shards: Shard[] = [];
  let velocity = 0;
  const addShard = () => {
    const [vx, vy] = SHARD_VELOCITIES[velocity++ % SHARD_VELOCITIES.length]!;
    shards.push({ frame: random() % 4, vx, vy, x: 0, y: 0 });
  };

  const textbox = (text: string | null): RgbaImage => {
    const layer = cropImage(background, 0, 0, 240, 160);
    if (text !== null) {
      fillRect(layer, WINDOW.x, WINDOW.y, WINDOW.width, WINDOW.height, colors.bg);
      drawText(layer, encodeText(text, fonts.charmap), { fonts: fonts.faces, font: "normal", x: WINDOW.x, y: WINDOW.y + 3, colors: { ...colors, bg: null }, lineSpacing: 16 - fonts.faces.normal!.maxLetterHeight, clip: WINDOW });
    }
    return layer;
  };
  const screens = { empty: textbox(null), hatched: textbox(messages.hatched), prompt: textbox(messages.prompt) };

  const frames: RgbaImage[] = [];
  const durations: number[] = [];
  let egg: { frame: number; dx: number } | null = { frame: 0, dx: 0 };
  let monY: number | null = null;
  let screen: keyof typeof screens = "empty";
  let fadeLevel = 0;
  let fadeTo: Rgb = [0, 0, 0];
  const draw = (hold = 1) => {
    const frame = cloneImage(screens[screen]);
    const below = cloneImage(frame);
    // OBJ: cascas (prioridade 2) atrás do ovo (1); a caixa de texto (BG0) cobre o que passa dela
    for (const shard of shards) if (!shard.dead) blit(below, shardFrames[shard.frame]!, SHARD.x + div(shard.x, 256), SHARD.y + div(shard.y, 256));
    if (egg) blit(below, eggFrames[egg.frame]!, EGG.x + egg.dx, EGG.y);
    if (pic && monY !== null) blit(below, pic, MON.x, monY);
    blit(below, cropImage(frame, 0, WINDOW.y - 8, 240, 160 - (WINDOW.y - 8)), 0, WINDOW.y - 8);
    frames.push(fade(below, fadeLevel, fadeTo));
    durations.push(hold);
  };
  const tickShards = () => {
    for (const shard of shards) {
      if (shard.dead) continue;
      shard.x += shard.vx;
      shard.y += shard.vy;
      shard.vy += 100;
      if (div(shard.y, 256) > 20 && shard.vy > 0) shard.dead = true;
    }
  };
  const frame = (step?: () => void) => {
    step?.();
    tickShards();
    draw();
  };

  // estado 0-1: a tela clareia do preto (BeginNormalPaletteFade 16 -> 0) e o ovo já está lá
  fadeTo = [0, 0, 0];
  for (fadeLevel = 16; fadeLevel > 0; fadeLevel -= 2) frame();
  fadeLevel = 0;
  // estado 2: espera 30 quadros
  for (let i = 0; i < 31; i++) frame();
  // SpriteCB_Egg_0: balança 20 quadros (Sin 1); no 15º racha (anim 1) e solta uma casca
  let angle = 0;
  for (let i = 1; i <= 21; i++) {
    frame(() => {
      if (i > 20) return;
      angle = (angle + 20) & 0xff;
      egg!.dx = sin(angle, 1);
      if (i === 15) {
        egg!.frame = 1;
        addShard();
      }
    });
  }
  // SpriteCB_Egg_1: 30 quadros parado, balança 20 (Sin 2); no 15º racha mais (anim 2)
  for (let i = 0; i < 30; i++) frame();
  for (let i = 1; i <= 21; i++) {
    frame(() => {
      if (i > 20) return;
      angle = (angle + 20) & 0xff;
      egg!.dx = sin(angle, 2);
      if (i === 15) egg!.frame = 2;
    });
  }
  // SpriteCB_Egg_2: 30 parado e 38 balançando; no 15º mais duas cascas
  for (let i = 0; i < 30; i++) frame();
  for (let i = 1; i <= 39; i++) {
    frame(() => {
      if (i > 38) return;
      angle = (angle + 20) & 0xff;
      egg!.dx = sin(angle, 2);
      if (i === 15) {
        egg!.frame = 2;
        addShard();
        addShard();
      }
    });
  }
  // SpriteCB_Egg_3: 50 quadros
  for (let i = 0; i < 51; i++) frame();
  // SpriteCB_Egg_4: a tela vai para o branco e nos 4 primeiros quadros voam 4 cascas por quadro
  fadeTo = [255, 255, 255];
  for (let i = 0; i < 9; i++) {
    frame(() => {
      if (i < 4) for (let n = 0; n < 4; n++) addShard();
      fadeLevel = Math.min(16, i * 2);
    });
  }
  // SpriteCB_Egg_5: o ovo some, o Pokémon aparece e sobe 10 px; no 8º quadro a tela volta do branco
  egg = null;
  monY = MON.y + yOffset;
  for (let i = 0; i <= 41; i++) {
    frame(() => {
      if (i <= 9) monY! -= 1;
      if (i >= 8) fadeLevel = Math.max(0, 16 - (i - 8) * 2);
    });
  }
  fadeLevel = 0;
  // o choro (~1 s), a mensagem com a fanfarra MUS_EVOLVED (~3 s) e a pergunta do apelido
  draw(60);
  screen = "hatched";
  draw(200);
  screen = "prompt";
  draw(90);

  const scale = options.scale ?? 3;
  const gif = await encodeGif(frames, durations, scale, 1);
  const png = await encodePng(frames[frames.length - 1]!, scale);
  const total = durations.slice(0, -1).reduce((sum, n) => sum + n, 0);
  return { gif, png, durationMs: Math.round((total * 1000) / 60) };
}
