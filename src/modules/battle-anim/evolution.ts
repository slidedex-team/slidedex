/**
 * Tela de evolução do FireRed/LeafGreen (src/evolution_scene.c Task_EvolutionScene e src/evolution_graphics.c),
 * simulada quadro a quadro com as mesmas tarefas, sprites e fades de paleta do jogo:
 * 1. a cena aparece (fade do preto) com o Pokémon no meio e "O quê? X está evoluindo!";
 * 2. o cenário escurece e entra o fundo animado (StartBgAnimation): BG1 e BG2 girando em sentidos opostos, mesclados
 *    meio a meio, com a paleta 10 ciclando pelas cores de transition.pal (Task_UpdateBgPalette);
 * 3. EvolutionSparkles_SpiralUpward: brilhos sobem em espiral enquanto o Pokémon fica branco;
 * 4. EvolutionSparkles_ArcDown: brilhos descem em arco;
 * 5. CycleEvolutionMonSprite: as duas silhuetas brancas trocam de tamanho, cada vez mais rápido, até ficar a evolução;
 * 6. EvolutionSparkles_CircleInward e EvolutionSparkles_SprayAndFlash: brilhos fecham o círculo, a tela fica branca e
 *    volta revelando as cores da evolução;
 * 7. o cenário volta e aparece "Parabéns! Seu X evoluiu para Y!".
 * Os sons (choro, música) não existem no GIF: as esperas por eles viram tempos fixos.
 * No Emerald a cena é a mesma, mas cada Pokémon faz a própria entrada junto do choro (EvoScene_DoMonAnimAndCry) e a
 * penúltima linha de sBgAnim_PalIndexes é toda preta.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import type { Gender } from "../../domain/personality.js";
import type { BattleRenderVersionGroup } from "../battle-render/assets.js";
import { blit, createImage, cropImage, type RgbaImage } from "../battle-render/image.js";
import { drawAffineSprite, monEntrance, secondPicture, STILL, type MonEntrance, type MonPose } from "../hoenn-render/monAnim.js";
import { blendImage } from "../hoenn-render/palette.js";
import { createRenderContext, drawTextbox, loadDefaultBattleAssets, loadDefaultSprites, monSprite, type RenderBattleOptions } from "../battle-render/scene.js";

export interface EvolutionMon {
  species: number;
  form?: string;
  shiny: boolean;
  gender: Gender;
}

export interface EvolutionAnimationInput {
  kind: "evolution";
  versionGroup: BattleRenderVersionGroup;
  from: EvolutionMon;
  to: EvolutionMon;
  /** "O quê? X está evoluindo!" e "Parabéns! Seu X evoluiu para Y!" */
  messages: { start: string; end: string };
  /** semente do Random() dos brilhos (SprayAndFlash) */
  seed?: number;
  /** quadros do jogo com a mensagem final parada no fim */
  holdFrames?: number;
}

export interface EvolutionAnimationResult {
  frames: RgbaImage[];
  durations: number[];
  gameFrames: number;
}

type Rgb = readonly [number, number, number];

interface SceneAssets {
  bg1: Uint8Array;
  bg2: Uint8Array;
  transition: Rgb[];
  sparkle: { size: number; indices: Uint8Array; palette: Rgb[] };
}

let sceneAssets: Promise<SceneAssets> | undefined;

function loadSceneAssets(): Promise<SceneAssets> {
  sceneAssets ??= readFile(path.join(paths.assets, "evolution", "scene.json"), "utf8").then((text) => {
    const raw = JSON.parse(text) as { bg1: string; bg2: string; transition: Rgb[]; sparkle: { size: number; indices: string; palette: Rgb[] } };
    const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));
    return { bg1: bytes(raw.bg1), bg2: bytes(raw.bg2), transition: raw.transition, sparkle: { ...raw.sparkle, indices: bytes(raw.sparkle.indices) } };
  });
  sceneAssets.catch(() => (sceneAssets = undefined));
  return sceneAssets;
}

/** Tempos fixos no lugar dos sons e da impressão do texto (quadros do jogo). */
const MESSAGE_FRAMES = 64;
const CRY_FRAMES = 40;
const INTRO_JINGLE_FRAMES = 80;
const DEFAULT_HOLD_FRAMES = 180;
/** Limite de segurança da simulação (a cena completa tem cerca de 1700 quadros). */
const MAX_FRAMES = 4000;

const SCREEN_W = 240;
const SCREEN_H = 160;
const MON_X = 120;
const MON_Y = 64;

// gSineTable: seno * 256 truncado, 256 passos por volta
const SINE = Array.from({ length: 256 }, (_, i) => Math.trunc(Math.sin((i * Math.PI * 2) / 256) * 256));
const Sin = (angle: number, amplitude: number) => (amplitude * SINE[angle & 0xff]!) >> 8;
const Cos = (angle: number, amplitude: number) => (amplitude * SINE[(angle + 64) & 0xff]!) >> 8;
const div = (a: number, b: number) => Math.trunc(a / b);

/** sEvolutionSparkleMatrixScales (matrizes 20 a 31) */
const SPARKLE_SCALES = [0x3c0, 0x380, 0x340, 0x300, 0x2c0, 0x280, 0x240, 0x200, 0x1c0, 0x180, 0x140, 0x100];

/** sBgAnim_PaletteControl: início, fim, voltas e espera de cada etapa */
const BG_PAL_CONTROL = [
  [0, 12, 1, 6],
  [13, 36, 5, 2],
  [13, 24, 1, 2],
  [37, 49, 1, 6],
] as const;

/** sBgAnim_PalIndexes: cada linha diz qual cor de transition.pal vai em cada índice da paleta 10 */
const BG_PAL_INDEXES: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 0, 0],
  [0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 0],
  [0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 0],
  [0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 0],
  [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 11, 0, 0],
  [0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0, 0],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 0, 0],
  [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 12, 0, 0],
  [0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 12, 11, 0, 0],
  [0, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 12, 11, 10, 0, 0],
  [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 12, 11, 10, 9, 0, 0],
  [0, 6, 7, 8, 9, 10, 11, 12, 13, 12, 11, 10, 9, 8, 0, 0],
  [0, 7, 8, 9, 10, 11, 12, 13, 12, 11, 10, 9, 8, 7, 0, 0],
  [0, 8, 9, 10, 11, 12, 13, 12, 11, 10, 9, 8, 7, 6, 0, 0],
  [0, 9, 10, 11, 12, 13, 12, 11, 10, 9, 8, 7, 6, 5, 0, 0],
  [0, 10, 11, 12, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 0, 0],
  [0, 11, 12, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 0, 0],
  [0, 12, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 0, 0],
  [0, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0],
  [0, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 2, 0, 0],
  [0, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 2, 3, 0, 0],
  [0, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 2, 3, 4, 0, 0],
  [0, 9, 8, 7, 6, 5, 4, 3, 2, 1, 2, 3, 4, 5, 0, 0],
  [0, 8, 7, 6, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 0, 0],
  [0, 7, 6, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7, 0, 0],
  [0, 6, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7, 8, 0, 0],
  [0, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 0],
  [0, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 0],
  [0, 3, 2, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 0],
  [0, 2, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0, 0],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 0, 0],
  [0, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0],
  [0, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0],
  [0, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0],
  [0, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0],
  [0, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0],
  [0, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
];

type Group = "textbox" | "terrain" | "movingBg" | "pre" | "post" | "sparkle";

/** Bits das paletas de cada grupo: BG0/BG1 = caixa de texto, BG2-4 = cenário, BG10 = fundo animado, OBJ1/OBJ2 = os dois Pokémon, OBJ4 = brilho. */
const GROUP_BITS: [Group, number][] = [
  ["textbox", 0x3],
  ["terrain", 0x1c],
  ["movingBg", 1 << 10],
  ["pre", 1 << 17],
  ["post", 1 << 18],
  ["sparkle", 1 << 20],
];

interface Faded {
  color: Rgb;
  level: number;
}

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [31, 31, 31];

interface Sparkle {
  x: number;
  y: number;
  x2: number;
  y2: number;
  data: number[];
  matrix: number;
  subpriority: number;
  invisible: boolean;
  dead: boolean;
  callback: (sprite: Sparkle) => void;
  id: number;
}

interface Task {
  data: number[];
  func: (task: Task) => void;
  active: boolean;
  stop?: boolean;
}

const blendChannel = (from: number, to: number, level: number) => from + (((to - from) * level) >> 4);
const expand = (c5: number) => (c5 << 3) | (c5 >> 2);

/** BlendPalette sobre uma cor de 8 bits (mesma conversão para 5 bits do jogo). */
function fadeColor(r: number, g: number, b: number, faded: Faded): [number, number, number] {
  if (!faded.level) return [r, g, b];
  return [expand(blendChannel(r >> 3, faded.color[0], faded.level)), expand(blendChannel(g >> 3, faded.color[1], faded.level)), expand(blendChannel(b >> 3, faded.color[2], faded.level))];
}

function fadeImage(image: RgbaImage, faded: Faded): RgbaImage {
  if (!faded.level) return image;
  const data = Uint8Array.from(image.data);
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const [r, g, b] = fadeColor(data[i]!, data[i + 1]!, data[i + 2]!, faded);
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
  return { ...image, data };
}

/** Sprite com matriz afim (ST_OAM_AFFINE_NORMAL): escala em torno do centro, dentro da caixa do tamanho do sprite. */
function drawAffine(screen: RgbaImage, image: RgbaImage, centerX: number, centerY: number, matrix: number): void {
  const w = image.width;
  const h = image.height;
  const left = centerX - w / 2;
  const top = centerY - h / 2;
  for (let py = 0; py < h; py++) {
    const sy = top + py;
    if (sy < 0 || sy >= SCREEN_H) continue;
    const ty = ((((py - h / 2) * matrix) >> 8) + h / 2) | 0;
    if (ty < 0 || ty >= h) continue;
    for (let px = 0; px < w; px++) {
      const sx = left + px;
      if (sx < 0 || sx >= SCREEN_W) continue;
      const tx = ((((px - w / 2) * matrix) >> 8) + w / 2) | 0;
      if (tx < 0 || tx >= w) continue;
      const from = (ty * w + tx) * 4;
      if (!image.data[from + 3]) continue;
      const to = (sy * SCREEN_W + sx) * 4;
      screen.data[to] = image.data[from]!;
      screen.data[to + 1] = image.data[from + 1]!;
      screen.data[to + 2] = image.data[from + 2]!;
      screen.data[to + 3] = 255;
    }
  }
}

export async function evolutionAnimation(step: EvolutionAnimationInput, options: RenderBattleOptions & { frameStep?: number } = {}): Promise<EvolutionAnimationResult> {
  const assets = options.assets ?? (await loadDefaultBattleAssets());
  const sprites = options.sprites ?? (await loadDefaultSprites());
  const ctx = await createRenderContext(assets, step.versionGroup);
  const scene = await loadSceneAssets();
  const frameStep = Math.max(1, Math.floor(options.frameStep ?? 2));

  const asSceneMon = (mon: EvolutionMon) => ({ ...mon, name: "", level: 1, hp: 1, maxHp: 1, status: null });
  const blank = createImage(64, 64);
  const prePic = (await monSprite(ctx, sprites, asSceneMon(step.from), "front")) ?? blank;
  const postPic = (await monSprite(ctx, sprites, asSceneMon(step.to), "front")) ?? blank;
  const emerald = step.versionGroup === "emerald";
  const second = emerald ? { pre: await secondPicture(step.from.species, step.from.shiny), post: await secondPicture(step.to.species, step.to.shiny) } : {};
  /** EvoScene_DoMonAnimAndCry: a entrada que está rodando. */
  const entrance: { mon: "pre" | "post"; anim: MonEntrance; frame: number } = { mon: "pre", anim: { frames: 0, pose: () => STILL }, frame: -1 };
  const startEntrance = (mon: "pre" | "post", species: number) => Object.assign(entrance, { mon, anim: monEntrance(species), frame: -1 });
  const poseOf = (mon: "pre" | "post"): MonPose => (entrance.mon === mon && entrance.frame >= 0 && entrance.frame < entrance.anim.frames ? entrance.anim.pose(entrance.frame) : STILL);

  // BG3 em gBattle_BG3_X = 256: metade direita do cenário "plain" (BATTLE_TERRAIN_PLAIN), sem as plataformas
  const field = ctx.set.intro?.plain?.field;
  const terrain = field ? cropImage(await assets.image(field), 256, 0, SCREEN_W, ctx.set.textbox.y) : cropImage(await assets.image(ctx.set.backgrounds.plain ?? ctx.set.backgrounds.grass!), 0, 0, SCREEN_W, ctx.set.textbox.y);
  const textboxY = ctx.set.textbox.y;
  const textboxOf = async (text: string | null) => {
    const screen = createImage(SCREEN_W, SCREEN_H);
    await drawTextbox(screen, ctx, text === null ? { mode: "empty" } : { mode: "message", text }, "", true);
    return cropImage(screen, 0, textboxY, SCREEN_W, SCREEN_H - textboxY);
  };
  const textboxes = { empty: await textboxOf(null), start: await textboxOf(step.messages.start), end: await textboxOf(step.messages.end) };
  let textbox: keyof typeof textboxes = "empty";

  const sparkleImage: RgbaImage = createImage(scene.sparkle.size, scene.sparkle.size);
  scene.sparkle.indices.forEach((index, i) => {
    if (!index) return;
    const color = scene.sparkle.palette[index]!;
    sparkleImage.data.set([color[0], color[1], color[2], 255], i * 4);
  });

  // ---- paletas (gPlttBufferFaded por grupo, relativo ao gPlttBufferUnfaded) e fade (palette.c) ----
  const faded: Record<Group, Faded> = {
    textbox: { color: BLACK, level: 16 },
    terrain: { color: BLACK, level: 16 },
    movingBg: { color: BLACK, level: 16 },
    pre: { color: BLACK, level: 16 },
    post: { color: BLACK, level: 16 },
    sparkle: { color: BLACK, level: 16 },
  };
  /** cores de 8 bits da paleta 10 (sem fade) */
  let movingBgPalette: Rgb[] = Array.from({ length: 16 }, () => BLACK);
  const loadMovingBgPalette = (colors: Rgb[]) => {
    movingBgPalette = colors;
    faded.movingBg = { color: BLACK, level: 0 };
  };

  const fade = { active: false, bg: [] as Group[], obj: [] as Group[], delay: 0, counter: 0, y: 0, target: 0, color: BLACK, toggle: false, finishing: false, finishCounter: 0 };
  const updateFade = () => {
    if (!fade.active) return;
    if (fade.finishing) {
      if (fade.finishCounter === 4) {
        fade.active = false;
        fade.finishing = false;
        fade.finishCounter = 0;
      } else fade.finishCounter++;
      return;
    }
    if (fade.counter < fade.delay) {
      fade.counter++;
      return;
    }
    fade.counter = 0;
    for (const group of fade.toggle ? fade.obj : fade.bg) faded[group] = { color: fade.color, level: fade.y };
    fade.toggle = !fade.toggle;
    if (!fade.toggle) {
      if (fade.y === fade.target) {
        fade.bg = [];
        fade.obj = [];
        fade.finishing = true;
      } else fade.y = fade.y < fade.target ? Math.min(fade.target, fade.y + 2) : Math.max(fade.target, fade.y - 2);
    }
  };
  /** BeginNormalPaletteFade: ignorado se já houver um fade rodando; aplica o primeiro passo na hora. */
  const beginFade = (mask: number, delay: number, startY: number, targetY: number, color: Rgb) => {
    if (fade.active) return;
    const groups = GROUP_BITS.filter(([, bits]) => (mask & bits) !== 0).map(([group]) => group);
    Object.assign(fade, {
      active: true,
      bg: groups.filter((g) => g === "textbox" || g === "terrain" || g === "movingBg"),
      obj: groups.filter((g) => g === "pre" || g === "post" || g === "sparkle"),
      delay,
      counter: delay,
      y: startY,
      target: targetY,
      color,
      toggle: false,
      finishing: false,
      finishCounter: 0,
    });
    updateFade();
  };

  // ---- sprites ----
  let nextSpriteId = 0;
  let sparkles: Sparkle[] = [];
  const matrices = new Map<number, number>();
  const setSparkleMatrices = () => SPARKLE_SCALES.forEach((scale, i) => matrices.set(20 + i, scale));
  const createSparkle = (x: number, y: number, init: Partial<Sparkle> & { data: number[] }, callback: (sprite: Sparkle) => void) => {
    sparkles.push({ x, y, x2: 0, y2: 0, matrix: 31, subpriority: 0, invisible: false, dead: false, id: nextSpriteId++, ...init, callback });
  };
  const destroy = (sprite: Sparkle) => (sprite.dead = true);
  const data8 = (values: Record<number, number>) => {
    const data = Array<number>(8).fill(0);
    for (const [k, v] of Object.entries(values)) data[Number(k)] = v;
    return data;
  };

  const preEvoSparkleSet1 = (sprite: Sparkle) => {
    if (sprite.y > 8) {
      const d = sprite.data;
      sprite.y = 88 - div(d[7]! * d[7]!, 80);
      sprite.y2 = div(Sin(d[6]! & 0xff, d[5]!), 4);
      sprite.x2 = Cos(d[6]! & 0xff, d[5]!);
      d[6]! += 4;
      if (d[7]! & 1) d[5]!--;
      d[7]!++;
      sprite.subpriority = sprite.y2 > 0 ? 1 : 20;
      sprite.matrix = Math.min(31, div(d[5]!, 4) + 20);
    } else destroy(sprite);
  };
  const preEvoSparkleSet2 = (sprite: Sparkle) => {
    if (sprite.y < 88) {
      const d = sprite.data;
      sprite.y = 8 + div(d[7]! * d[7]!, 5);
      sprite.y2 = div(Sin(d[6]! & 0xff, d[5]!), 4);
      sprite.x2 = Cos(d[6]! & 0xff, d[5]!);
      d[5] = Sin((d[7]! * 4) & 0xff, 40) + 8;
      d[7]!++;
    } else destroy(sprite);
  };
  const postEvoSparkleSet1 = (sprite: Sparkle) => {
    const d = sprite.data;
    if (d[5]! > 8) {
      sprite.y2 = Sin(d[6]! & 0xff, d[5]!);
      sprite.x2 = Cos(d[6]! & 0xff, d[5]!);
      d[5]! -= d[3]!;
      d[6]! += 4;
    } else destroy(sprite);
  };
  const postEvoSparkleSet2 = (sprite: Sparkle) => {
    const d = sprite.data;
    if ((d[7]! & 3) === 0) sprite.y++;
    if (d[6]! < 128) {
      sprite.y2 = -Sin(d[6]! & 0xff, d[5]!);
      sprite.x = 120 + div(d[3]! * d[7]!, 3);
      d[6]!++;
      const mnum = 31 - div(d[6]! * 12, 128);
      if (d[6]! > 64) sprite.subpriority = 1;
      else {
        sprite.invisible = false;
        sprite.subpriority = 20;
        if (d[6]! > 112 && d[6]! & 1) sprite.invisible = true;
      }
      sprite.matrix = Math.max(20, mnum);
      d[7]!++;
    } else destroy(sprite);
  };

  // Random() do jogo (LCG de 32 bits, metade de cima)
  let rng = (step.seed ?? 0x5eed) >>> 0;
  const random = () => {
    rng = (Math.imul(rng, 1103515245) + 24691) >>> 0;
    return rng >>> 16;
  };

  // ---- tarefas ----
  const tasks: Task[] = [];
  const createTask = (func: (task: Task) => void): Task => {
    const task: Task = { data: Array<number>(16).fill(0), func, active: true };
    tasks.push(task);
    return task;
  };
  const destroyTask = (task: Task) => (task.active = false);

  // EvolutionSparkles_SpiralUpward
  const spiralUpward = () =>
    createTask((task) => {
      setSparkleMatrices();
      task.data[15] = 0;
      beginFade((1 << 17) | (1 << 18), 10, 0, 16, WHITE);
      task.func = (t) => {
        if (t.data[15]! < 64) {
          if ((t.data[15]! & 7) === 0) for (let i = 0; i < 4; i++) createSparkle(120, 88, { data: data8({ 5: 48, 6: (2 * (t.data[15]! & 0x78) + 64 * i) & 0xff, 7: 0 }), matrix: 31 }, preEvoSparkleSet1);
          t.data[15]!++;
        } else {
          t.data[15] = 96;
          t.func = (w) => {
            if (w.data[15] !== 0) w.data[15]!--;
            else destroyTask(w);
          };
        }
      };
    });
  // EvolutionSparkles_ArcDown
  const arcDown = () =>
    createTask((task) => {
      setSparkleMatrices();
      task.data[15] = 0;
      task.func = (t) => {
        if (t.data[15]! < 96) {
          if (t.data[15]! < 6) for (let i = 0; i < 9; i++) createSparkle(120, 8, { data: data8({ 5: 8, 6: 16 * i, 7: 0 }), matrix: 25, subpriority: 1 }, preEvoSparkleSet2);
          t.data[15]!++;
        } else t.func = destroyTask;
      };
    });
  // EvolutionSparkles_CircleInward
  const circleInward = () =>
    createTask((task) => {
      setSparkleMatrices();
      task.data[15] = 0;
      task.func = (t) => {
        if (t.data[15]! < 48) {
          const speed = t.data[15] === 0 ? 4 : t.data[15] === 32 ? 8 : 0;
          if (speed) for (let i = 0; i < 16; i++) createSparkle(120, 56, { data: data8({ 3: speed, 5: 120, 6: i * 16, 7: 0 }), matrix: 31, subpriority: 1 }, postEvoSparkleSet1);
          t.data[15]!++;
        } else t.func = destroyTask;
      };
    });
  // EvolutionSparkles_SprayAndFlash
  const createPostSet2 = () => createSparkle(120, 56, { data: data8({ 3: 3 - (random() % 7), 5: 48 + (random() & 63), 7: 0 }), matrix: 31, subpriority: 20 }, postEvoSparkleSet2);
  const sprayAndFlash = () =>
    createTask((task) => {
      setSparkleMatrices();
      task.data[15] = 0;
      // IsMovingBackgroundTaskRunning: pausa a troca de cores do fundo e pinta a paleta 10 de preto
      bgPaletteTask.data[6] = 1;
      loadMovingBgPalette(Array.from({ length: 16 }, () => BLACK));
      beginFade(0xfff90f1c, 0, 0, 16, WHITE);
      task.func = (t) => {
        if (t.data[15]! < 128) {
          if (t.data[15] === 0) for (let i = 0; i < 8; i++) createPostSet2();
          else if (t.data[15] === 32) beginFade(0xffff0f1c, 16, 16, 0, WHITE);
          else if (t.data[15]! < 50) {
            random();
            createPostSet2();
          }
          t.data[15]!++;
        } else
          t.func = (w) => {
            if (!fade.active) destroyTask(w);
          };
      };
    });

  // CycleEvolutionMonSprite
  /** matrix = 0: sem matriz afim (tamanho normal) */
  const mons = { pre: { visible: false, matrix: 0 }, post: { visible: false, matrix: 0 } };
  const cycleMonSprite = () => {
    faded.pre = { color: WHITE, level: 16 };
    faded.post = { color: WHITE, level: 16 };
    const task = createTask((t) => {
      t.data[5] = 0;
      t.data[6] = 8;
      t.func = choose;
    });
    task.data[3] = 256;
    task.data[4] = 16;
    const setMatrices = (t: Task) => {
      mons.pre.matrix = Math.floor(0x10000 / t.data[3]!);
      mons.post.matrix = Math.floor(0x10000 / t.data[4]!);
      matrices.set(30, mons.pre.matrix);
      matrices.set(31, mons.post.matrix);
    };
    setMatrices(task);
    mons.pre.visible = true;
    mons.post.visible = true;
    const choose = (t: Task) => {
      if (t.data[6] === 128) {
        mons.pre = { visible: false, matrix: 0 };
        mons.post = { visible: true, matrix: 0 };
        destroyTask(t);
      } else {
        t.data[6]! += 2;
        t.data[5] = t.data[5] ? 0 : 1;
        t.func = shrinkOrExpand;
      }
    };
    const shrinkOrExpand = (t: Task) => {
      const speed = t.data[6]!;
      let done = 0;
      const grow = t.data[5] ? 4 : 3;
      const shrink = t.data[5] ? 3 : 4;
      if (t.data[grow]! < 0x100 - speed) t.data[grow]! += speed;
      else {
        t.data[grow] = 0x100;
        done = 1;
      }
      if (t.data[shrink]! > 0x10 + speed) t.data[shrink]! -= speed;
      else {
        t.data[shrink] = 0x10;
        done++;
      }
      setMatrices(t);
      if (done === 2) t.func = choose;
    };
    return task;
  };

  // ---- fundo animado (StartBgAnimation, Task_UpdateBgPalette, Task_AnimateBg) ----
  let background: "terrain" | "moving" = "terrain";
  const scroll = { innerX: 0, innerY: 0, outerX: 0, outerY: 0 };
  const bgPalettes: Rgb[][] = BG_PAL_INDEXES.map((row, at) => row.map((i) => (emerald && at === BG_PAL_INDEXES.length - 2 ? BLACK : (scene.transition[i] ?? BLACK))));
  const bgPaletteTask: Task = { data: Array<number>(16).fill(0), func: () => undefined, active: false };
  const startBgAnimation = () => {
    loadMovingBgPalette(Array.from({ length: 16 }, () => BLACK));
    background = "moving";
    Object.assign(bgPaletteTask, { data: Array<number>(16).fill(0), active: true });
    bgPaletteTask.func = (t) => {
      const d = t.data;
      if (d[6]) return;
      if (d[5]!++ < 20) return;
      const control = BG_PAL_CONTROL[d[2]!]!;
      if (d[0]!++ > control[3]) {
        if (control[1] === d[1]) {
          d[3]!++;
          if (d[3] === control[2]) {
            d[3] = 0;
            d[2]!++;
          }
          d[1] = BG_PAL_CONTROL[d[2]!]?.[0] ?? 0;
        } else {
          loadMovingBgPalette(bgPalettes[d[1]!]!);
          d[0] = 0;
          d[1]!++;
        }
      }
      if (d[2] === 4) destroyTask(t);
    };
    tasks.push(bgPaletteTask);
    createTask((t) => {
      t.data[0] = (t.data[0]! + 5) & 0xff;
      t.data[1] = (t.data[0]! + 0x80) & 0xff;
      scroll.innerX = Cos(t.data[0]!, 4) + 8;
      scroll.innerY = Sin(t.data[0]!, 4) + 16;
      scroll.outerX = Cos(t.data[1]!, 4) + 8;
      scroll.outerY = Sin(t.data[1]!, 4) + 16;
      if (!bgPaletteTask.active) {
        destroyTask(t);
        scroll.innerX = 0;
        scroll.innerY = 0;
        scroll.outerX = 256;
        scroll.outerY = 0;
      }
    });
  };

  // ---- Task_EvolutionScene ----
  let state = 0;
  let wait = 0;
  let graphicsTask: Task | null = null;
  let delayTimer = 0;
  let finished = false;
  const busy = () => !!graphicsTask?.active;
  const main = () => {
    switch (state) {
      case 0:
        beginFade(0xffffffff, 0, 16, 0, BLACK);
        mons.pre.visible = true;
        state++;
        break;
      case 1:
        if (!fade.active) {
          textbox = "start";
          wait = MESSAGE_FRAMES;
          state++;
        }
        break;
      case 2:
        if (--wait <= 0) {
          wait = emerald ? startEntrance("pre", step.from.species).anim.frames : CRY_FRAMES;
          state++;
        }
        break;
      case 3:
        if (--wait <= 0) {
          wait = INTRO_JINGLE_FRAMES;
          state++;
        }
        break;
      case 4:
        if (--wait <= 0) {
          state++;
          beginFade(0x1c, 4, 0, 16, BLACK);
        }
        break;
      case 5:
        if (!fade.active) {
          startBgAnimation();
          graphicsTask = spiralUpward();
          state++;
        }
        break;
      case 6:
        if (!busy()) {
          state++;
          delayTimer = 1;
          graphicsTask = arcDown();
        }
        break;
      case 7:
        if (!busy()) {
          graphicsTask = cycleMonSprite();
          state++;
        }
        break;
      case 8:
        if (--delayTimer === 0) {
          delayTimer = 3;
          if (!busy()) state++;
        }
        break;
      case 9:
        graphicsTask = circleInward();
        state++;
        break;
      case 10:
        if (!busy()) {
          graphicsTask = sprayAndFlash();
          state++;
        }
        break;
      case 11:
        if (!busy()) state++;
        break;
      case 12:
        // RestoreBgAfterAnim: some o fundo animado, volta o cenário (paletas restauradas) com fade do preto
        background = "terrain";
        faded.terrain = { color: BLACK, level: 0 };
        beginFade(0x1c, 0, 16, 0, BLACK);
        state++;
        break;
      case 13:
        if (!fade.active) {
          wait = emerald ? startEntrance("post", step.to.species).anim.frames : CRY_FRAMES;
          state++;
        }
        break;
      case 14:
        if (--wait <= 0) {
          textbox = "end";
          wait = MESSAGE_FRAMES + (step.holdFrames ?? DEFAULT_HOLD_FRAMES);
          state++;
        }
        break;
      case 15:
        if (--wait <= 0) finished = true;
        break;
    }
  };

  // ---- composição de um quadro ----
  const fadedCache = new Map<string, RgbaImage>();
  const cachedFade = (key: string, image: RgbaImage, f: Faded) => {
    if (!f.level) return image;
    const id = key + ":" + f.color.join(",") + ":" + f.level;
    let out = fadedCache.get(id);
    if (!out) {
      out = fadeImage(image, f);
      fadedCache.set(id, out);
    }
    return out;
  };
  const render = (): RgbaImage => {
    const screen = createImage(SCREEN_W, SCREEN_H);
    if (background === "terrain") blit(screen, cachedFade("terrain", terrain, faded.terrain), 0, 0);
    else {
      const palette = movingBgPalette.map((c) => fadeColor(c[0], c[1], c[2], faded.movingBg).map((v) => v >> 3) as [number, number, number]);
      const outerHidden = scroll.outerX >= 256;
      for (let y = 0; y < textboxY; y++) {
        const row1 = ((y + scroll.innerY) & 0xff) * 256;
        const row2 = ((y + scroll.outerY) & 0xff) * 256;
        for (let x = 0; x < SCREEN_W; x++) {
          const i1 = scene.bg1[row1 + ((x + scroll.innerX) & 0xff)]!;
          const i2 = outerHidden ? 0 : scene.bg2[row2 + ((x + scroll.outerX) & 0xff)]!;
          const out = (y * SCREEN_W + x) * 4;
          let r = 0;
          let g = 0;
          let b = 0;
          if (i1 && i2) {
            const c1 = palette[i1]!;
            const c2 = palette[i2]!;
            r = Math.min(31, (c1[0] * 8 + c2[0] * 8) >> 4);
            g = Math.min(31, (c1[1] * 8 + c2[1] * 8) >> 4);
            b = Math.min(31, (c1[2] * 8 + c2[2] * 8) >> 4);
          } else if (i1 || i2) {
            const c = palette[i1 || i2]!;
            [r, g, b] = c;
          }
          screen.data[out] = expand(r);
          screen.data[out + 1] = expand(g);
          screen.data[out + 2] = expand(b);
          screen.data[out + 3] = 255;
        }
      }
    }
    // os dois Pokémon: o de antes (criado primeiro) fica por cima
    for (const which of ["post", "pre"] as const) {
      const mon = mons[which];
      if (!mon.visible) continue;
      const image = cachedFade(which, which === "pre" ? prePic : postPic, faded[which]);
      const pose = poseOf(which);
      if (pose !== STILL) {
        const picture = pose.picture ? (second[which] ?? image) : image;
        if (!pose.hidden) drawAffineSprite(screen, pose.blend ? blendImage(picture, pose.blend.level, pose.blend.color) : picture, MON_X + pose.x, MON_Y + pose.y, pose.matrix ?? [256, 0, 0, 256]);
      } else if (mon.matrix) drawAffine(screen, image, MON_X, MON_Y, mon.matrix);
      else blit(screen, image, MON_X - image.width / 2, MON_Y - image.height / 2);
    }
    const sparkleFaded = cachedFade("sparkle", sparkleImage, faded.sparkle);
    const ordered = sparkles.filter((s) => !s.dead && !s.invisible).sort((a, b) => b.subpriority - a.subpriority || b.id - a.id);
    for (const sprite of ordered) drawAffine(screen, sparkleFaded, sprite.x + sprite.x2, sprite.y + sprite.y2, matrices.get(sprite.matrix) ?? 0x100);
    blit(screen, cachedFade("textbox-" + textbox, textboxes[textbox], faded.textbox), 0, textboxY);
    return screen;
  };

  // ---- laço principal: tarefas, sprites, fade e um quadro a cada frameStep ----
  const frames: RgbaImage[] = [render()];
  const durations: number[] = [frameStep];
  let pending = 0;
  let last = frames[0]!;
  let n = 0;
  while (!finished && n < MAX_FRAMES) {
    main();
    entrance.frame++;
    for (const task of [...tasks]) if (task.active) task.func(task);
    for (let i = tasks.length - 1; i >= 0; i--) if (!tasks[i]!.active && tasks[i] !== bgPaletteTask) tasks.splice(i, 1);
    for (const sprite of sparkles) if (!sprite.dead) sprite.callback(sprite);
    sparkles = sparkles.filter((s) => !s.dead);
    updateFade();
    n++;
    pending++;
    if (pending >= frameStep) {
      last = render();
      frames.push(last);
      durations.push(frameStep);
      pending = 0;
    }
  }
  if (pending) {
    frames.push(last);
    durations.push(pending);
  }
  return { frames, durations, gameFrames: n };
}
