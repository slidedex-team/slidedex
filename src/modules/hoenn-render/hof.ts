import { blit, cloneImage, cropImage, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultSprites } from "../battle-render/scene.js";
import { HOF_TEXT, type HofMon, type HofPcScreen, type HofScreen } from "../hall-of-fame-render/index.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import { heroOf } from "../look/catalog.js";
import { centerX, drawDialogue, drawWindow, emeraldKit, frameOf, hoennImage, hoennManifest, ink, print, rightX, sine, type EmeraldKit, type Ink } from "./kit.js";
import { drawAffineSprite, frontPictures, monEntrance, STILL, type MonPose } from "./monAnim.js";
import { blendImage, PaletteFade, type Rgb5 } from "./palette.js";

/**
 * O Hall da Fama do Emerald (hall_of_fame.c): cada Pokémon entra voando, faz a própria entrada
 * (SpriteCB_GetOnScreenAndAnimate) e mostra os dados embaixo; quando o próximo entra, os que já passaram vão até 12/16 da
 * cor RGB(16, 29, 24). Depois vêm as boas-vindas com o confete e, sem as faixas do fundo, o jogador, que anda até x 192.
 */
type Place = readonly [startX: number, startY: number, x: number, y: number];
const FULL: readonly Place[] = [
  [120, 210, 120, 40],
  [326, 220, 56, 40],
  [-86, 220, 184, 40],
  [120, -62, 120, 88],
  [-70, -92, 200, 88],
  [310, -92, 40, 88],
];
const HALF: readonly Place[] = [
  [120, 234, 120, 64],
  [326, 244, 56, 64],
  [-86, 244, 184, 64],
];
const DIM: Rgb5 = [16, 29, 24];
const DIM_LEVEL = 12;
/** A janela 0 (sStandardTextBox_WindowTemplates), sem moldura. */
const TEXT = { x: 16, y: 120, width: 216, height: 32 };
const PLAYER_WINDOW = { left: 2, top: 2, width: 14, height: 6 };
const PLAYER = { x: 120, y: 72, end: 192 };
/** Um quadro do GIF a cada dois do jogo. */
const STEP = 2;

interface Obj {
  y: number;
  draw(target: RgbaImage): void;
}

/** SortSprites: na mesma prioridade, quem está mais embaixo fica na frente. */
const drawObjs = (target: RgbaImage, objs: Obj[]) => {
  for (const obj of [...objs].reverse().sort((a, b) => a.y - b.y)) obj.draw(target);
};

async function parts(team: HofMon[], sprites?: SpriteRepository) {
  const kit = await emeraldKit();
  const repo = sprites ?? (await loadDefaultSprites());
  const mons = team.slice(0, 6);
  const places = mons.length > 3 ? FULL : HALF;
  const pictures = await Promise.all(mons.map((mon) => frontPictures(kit.battle, repo, mon)));
  const text = ink(kit.ui.message, 1, 2);
  const dimmed = new Map<string, RgbaImage>();
  const dim = (index: number, picture: 0 | 1, level: number) => {
    const key = index + "/" + picture + "/" + level;
    const image = dimmed.get(key) ?? blendImage(pictures[index]![picture], level, DIM);
    dimmed.set(key, image);
    return image;
  };
  const mon = (index: number, level: number, at: { x: number; y: number } = { x: places[index]![2], y: places[index]![3] }, pose: MonPose = STILL): Obj => ({
    y: at.y,
    draw: (target) => {
      if (!pictures[index] || pose.hidden) return;
      const picture = pose.blend ? blendImage(pictures[index][pose.picture], pose.blend.level, pose.blend.color) : dim(index, pose.picture, level);
      if (pose.matrix) drawAffineSprite(target, picture, at.x + pose.x, at.y + pose.y, pose.matrix);
      else blit(target, picture, at.x + pose.x - 32, at.y + pose.y - 32);
    },
  });
  return { kit, mons, places, text, mon };
}

/** HallOfFame_PrintMonInfo. */
function printMonInfo(target: RgbaImage, kit: EmeraldKit, colors: Ink, mon: HofMon): void {
  const at = (value: string, x: number, y: number) => print(target, kit, "normal", value, TEXT.x + x, TEXT.y + y, colors);
  at(HOF_TEXT.number + (mon.dexUnknown ? "???" : String(mon.dexNumber ?? mon.species).padStart(3, "0")), 0x10, 1);
  at(mon.nickname, rightX(kit, "normal", mon.nickname, 0x80), 1);
  const sign = mon.species === 29 || mon.species === 32 ? "" : mon.gender === "male" ? "♂" : mon.gender === "female" ? "♀" : "";
  at("/" + mon.speciesName + sign, 0x80, 1);
  at(HOF_TEXT.level + mon.level, 0x24, 0x11);
  at(HOF_TEXT.idNo + String(mon.otId & 0xffff).padStart(5, "0"), 0x68, 0x11);
}

export async function composeEmeraldHofFrames(screen: HofScreen, sprites?: SpriteRepository, seed = 1): Promise<{ image: RgbaImage; duration: number }[]> {
  const { kit, mons, places, text, mon } = await parts(screen.team, sprites);
  const [background, plain, confetti] = await Promise.all(["hof", "hof-plain", "confetti"].map((name) => hoennImage("ending/" + name + ".png")));
  const frames: { image: RgbaImage; duration: number }[] = [];
  const fade = new PaletteFade();
  const emit = (objs: Obj[], duration: number, back = background!, over?: (target: RgbaImage) => void) => {
    const image = cloneImage(back);
    drawObjs(image, objs);
    over?.(image);
    frames.push({ image, duration });
  };

  for (const [index, entry] of mons.entries()) {
    const [startX, startY, endX, endY] = places[index]!;
    const at = { x: startX, y: startY };
    const entrance = monEntrance(entry.species);
    let playing = -1;
    if (index) fade.begin(0, 0, DIM_LEVEL, DIM);
    const others = () => mons.slice(0, index).map((_, i) => mon(i, fade.obj));
    for (let frame = 0; playing < entrance.frames || fade.active; frame++) {
      if (frame % STEP === 0) {
        const pose = playing >= 0 && playing < entrance.frames ? entrance.pose(playing) : STILL;
        emit(others(), STEP, background!, (target) => mon(index, 0, at, pose).draw(target));
      }
      if (at.x !== endX || at.y !== endY) {
        at.x += Math.sign(endX - at.x) * 15;
        at.y += Math.sign(endY - at.y) * 10;
      } else playing++;
      fade.update();
    }
    emit(others(), 120, background!, (target) => {
      mon(index, 0).draw(target);
      printMonInfo(target, kit, text, entry);
    });
  }

  // Task_Hof_DoConfetti: um papel a cada 4 quadros enquanto faltarem mais de 110
  let state = seed >>> 0;
  const random = () => ((state = (Math.imul(state, 1103515245) + 24691) >>> 0) >>> 16);
  let papers: { x: number; y: number; fall: number; drift: number; angle: number; extra: number; color: number }[] = [];
  const team = (level: number) => mons.map((_, i) => mon(i, level));
  const welcome = (target: RgbaImage) => print(target, kit, "normal", HOF_TEXT.welcome, TEXT.x + centerX(kit, "normal", HOF_TEXT.welcome, 0xd0), TEXT.y + 1, text);
  for (let left = 400; left > 0; ) {
    if (left % STEP === 0) {
      const falling = papers.map((paper): Obj => {
        const top = paper.y + paper.fall - 4;
        return { y: top + 32, draw: (target) => blit(target, frameOf(confetti!, paper.color, 8), paper.x + paper.drift - 4, top) };
      });
      emit([...team(0), ...falling], STEP, background!, welcome);
    }
    left--;
    if ((left & 3) === 0 && left > 110) papers.push({ x: random() % 240, y: -(random() % 8), fall: 0, drift: 0, angle: 0, color: random() % 17, extra: random() & 3 ? 0 : 1 });
    papers = papers.filter((paper) => paper.fall <= 120);
    for (const paper of papers) {
      paper.fall += 1 + paper.extra;
      paper.drift = Math.trunc((((random() % 4) + 8) * sine(paper.angle)) / 256);
      paper.angle = (paper.angle + 4) & 0xff;
    }
  }

  // Task_Hof_WaitToDisplayPlayer: BLDALPHA(0, n) tira as faixas do fundo
  fade.begin(0, 0, DIM_LEVEL, DIM);
  for (let frame = 0; fade.active; frame++) {
    if (frame % STEP === 0) emit(team(fade.obj), STEP, plain!);
    fade.update();
  }
  const trainer = cropImage(await kit.battle.image("assets/battle/emerald/trainers/front/" + heroOf(screen.player.female) + ".png" + (screen.player.look ? "@" + screen.player.look : "")), 0, 0, 64, 64);
  for (let x = PLAYER.x; x < PLAYER.end; x += STEP) emit(team(DIM_LEVEL), x === PLAYER.x ? 120 : STEP, plain!, (target) => blit(target, trainer, x - 32, PLAYER.y - 32));

  const last = cloneImage(plain!);
  drawObjs(last, team(DIM_LEVEL));
  blit(last, trainer, PLAYER.end - 32, PLAYER.y - 32);
  await drawWindow(last, kit, PLAYER_WINDOW, screen.frame, kit.ui.text[1]![1]!);
  const colors = ink(kit.ui.text[1]!, 2, 3);
  const minutes = Math.min(999 * 60 + 59, Math.max(0, screen.player.playMinutes));
  const rows: [string, string][] = [
    [HOF_TEXT.name, screen.player.name],
    [HOF_TEXT.idNo, String(screen.player.trainerId % 100000).padStart(5, "0")],
    [HOF_TEXT.time, String(Math.floor(minutes / 60)).padStart(3, " ") + ":" + String(minutes % 60).padStart(2, "0")],
  ];
  rows.forEach(([label, value], row) => {
    print(last, kit, "normal", label, PLAYER_WINDOW.left * 8, PLAYER_WINDOW.top * 8 + 1 + row * 16, colors);
    print(last, kit, "normal", value, PLAYER_WINDOW.left * 8 + rightX(kit, "normal", value, 0x70), PLAYER_WINDOW.top * 8 + 1 + row * 16, colors);
  });
  await drawDialogue(last, kit, HOF_TEXT.champion);
  frames.push({ image: last, duration: 180 });
  return frames;
}

/** Task_HofPC_DrawSpritesPrintText e Task_HofPC_PrintMonInfo: o escolhido aceso e na frente, e o número na barra de cima. */
export async function composeEmeraldHofPcScreen(screen: HofPcScreen, sprites?: SpriteRepository): Promise<RgbaImage> {
  const { kit, mons, text, mon } = await parts(screen.team, sprites);
  const { topBar } = hoennManifest<{ topBar: { bg: Rgb; fg: Rgb; shadow: Rgb } }>("ending");
  const target = cloneImage(await hoennImage("ending/hof.png"));
  const selected = Math.max(0, Math.min(mons.length - 1, screen.selected));
  drawObjs(target, mons.map((_, i) => mon(i, DIM_LEVEL)).filter((_, i) => i !== selected));
  fillRect(target, 0, 0, 240, 16, topBar.bg);
  print(target, kit, "normal", HOF_TEXT.pcNumber(screen.number), 4, 1, { fg: topBar.fg, shadow: topBar.shadow });
  if (mons[selected]) {
    mon(selected, 0).draw(target);
    printMonInfo(target, kit, text, mons[selected]);
  }
  return target;
}
