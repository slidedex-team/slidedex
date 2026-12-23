import { encodeGif } from "../battle-anim/gif.js";
import { blit, cloneImage, encodePng, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultSprites } from "../battle-render/scene.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import { centerX, drawMenu, drawWindow, emeraldKit, fitFont, frameOf, hoennImage, ink, print, textWidth, windowBox, windowInk, wrap, type EmeraldKit } from "./kit.js";
import { drawAffineSprite, frontPictures } from "./monAnim.js";

/**
 * A mala do Prof. Birch com as três Poké Balls (starter_choose.c): a mão em cima da escolhida, com a categoria e o nome
 * numa faixa escurecida; escolhida, o círculo branco e o Pokémon crescem até o meio e vem a pergunta.
 */
type Pick = 0 | 1 | 2;
export interface EmeraldStarter {
  species: number;
  name: string;
  /** A categoria da Pokédex (CopyMonCategoryText), já com "POKéMON". */
  category: string;
}

export interface EmeraldStarterScreen {
  /** Treecko, Torchic e Mudkip. */
  starters: readonly [EmeraldStarter, EmeraldStarter, EmeraldStarter];
  /** A Poké Ball embaixo da mão (o jogo começa na do meio). */
  cursor?: Pick;
  /** O Pokémon já saiu da Poké Ball e falta confirmar. */
  chosen?: boolean;
  /** Moldura das janelas (OPTION, de 1 a 20). */
  frame?: number;
}

export const STARTER_TEXT = {
  trouble: "O PROF. BIRCH está em apuros!\nEscolha um POKéMON e salve ele!",
  confirm: "Você escolhe este POKéMON?",
};

const BALLS = [[60, 64], [120, 88], [180, 64]] as const;
const HANDS = [[60, 32], [120, 56], [180, 32]] as const;
/** sStarterLabelCoords, em tiles; a janela tem 13x4 e só cresce se a categoria em português não couber. */
const LABELS = [[0, 9], [16, 10], [8, 4]] as const;
const LABEL_WIDTH = 0x68;
const CENTER = { x: 120, y: 64 };
const WINDOW = { left: 3, top: 15, width: 24, height: 4 };
const YES_NO = { left: 24, top: 9, width: 5, options: ["SIM", "NÃO"], cursor: 0 };
/** AFFINEANIMCMD_FRAME: o tamanho inicial e quanto cresce por quadro, por 15 quadros. */
const GROW = { frames: 15, mon: 16, circle: 20 };

/** BLDY 7: a faixa do nome escurece tudo que está atrás dela. */
function darken(target: RgbaImage, left: number, top: number, right: number, bottom: number): void {
  for (let y = top; y < bottom; y++) {
    for (let x = Math.max(0, left); x < Math.min(target.width, right); x++) {
      const at = (y * target.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const from = target.data[at + c]! >> 3;
        const value = from - ((from * 7) >> 4);
        target.data[at + c] = (value << 3) | (value >> 2);
      }
    }
  }
}

async function drawBag(cursor: Pick): Promise<RgbaImage> {
  const [bag, balls, hand] = await Promise.all(["bag", "balls", "hand"].map((name) => hoennImage("new-game/" + name + ".png")));
  const target = cloneImage(bag!);
  BALLS.forEach(([x, y], index) => blit(target, frameOf(balls!, index === cursor ? 1 : 0, 32), x - 16, y - 16));
  blit(target, hand!, HANDS[cursor][0] - 16, HANDS[cursor][1] - 16);
  return target;
}

async function drawText(target: RgbaImage, kit: EmeraldKit, text: string, frame?: number): Promise<void> {
  await drawWindow(target, kit, WINDOW, frame);
  const box = windowBox(WINDOW);
  print(target, kit, "normal", wrap(kit, "normal", text, box.width, 2), box.x, box.y + 1, windowInk(kit), { clip: box });
}

function drawRelease(target: RgbaImage, circle: RgbaImage, mon: RgbaImage | undefined, cursor: Pick, frame: number): void {
  const at = (from: number, to: number, step: number) => (from < to ? Math.min(to, from + frame * step) : Math.max(to, from - frame * step));
  const x = at(BALLS[cursor][0], CENTER.x, 4);
  const y = at(BALLS[cursor][1], CENTER.y, 2);
  const grown = Math.min(GROW.frames, frame);
  for (const [image, step] of [[circle, GROW.circle], [mon, GROW.mon]] as const) {
    if (!image) continue;
    const inverse = Math.trunc(0x10000 / (step * (grown + 1)));
    drawAffineSprite(target, image, x, y, [inverse, 0, 0, inverse]);
  }
}

async function chosenPictures(screen: EmeraldStarterScreen, cursor: Pick, sprites?: SpriteRepository) {
  const kit = await emeraldKit();
  const pictures = await frontPictures(kit.battle, sprites ?? (await loadDefaultSprites()), { species: screen.starters[cursor].species, gender: "male" });
  return { circle: await hoennImage("new-game/circle.png"), mon: pictures?.[0] };
}

export async function composeEmeraldStarterScreen(screen: EmeraldStarterScreen, sprites?: SpriteRepository): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const cursor = screen.cursor ?? 1;
  const target = await drawBag(cursor);
  if (screen.chosen) {
    const { circle, mon } = await chosenPictures(screen, cursor, sprites);
    drawRelease(target, circle, mon, cursor, GROW.frames);
    await drawText(target, kit, STARTER_TEXT.confirm, screen.frame);
    await drawMenu(target, kit, YES_NO, screen.frame);
    return target;
  }
  const { category, name } = screen.starters[cursor];
  const font = fitFont(kit, category, LABEL_WIDTH, ["narrow", "small"]);
  const width = Math.max(LABEL_WIDTH, textWidth(kit, font, category));
  const left = Math.min(LABELS[cursor][0] * 8, 232 - width);
  const top = LABELS[cursor][1] * 8;
  darken(target, left - 4, top, left + width + 4, top + 32);
  const colors = ink(kit.ui.message, 1, 3);
  print(target, kit, font, category, left + centerX(kit, font, category, width), top + 1, colors);
  print(target, kit, "normal", name, left + centerX(kit, "normal", name, width), top + 17, colors);
  await drawText(target, kit, STARTER_TEXT.trouble, screen.frame);
  return target;
}

export async function renderEmeraldStarterScreen(screen: EmeraldStarterScreen, options: { scale?: number; sprites?: SpriteRepository } = {}): Promise<Buffer> {
  return encodePng(await composeEmeraldStarterScreen(screen, options.sprites), options.scale ?? 3);
}

/** A Poké Ball escolhida: o Pokémon cresce até o meio da tela e vem "Você escolhe este POKéMON?" com SIM/NÃO. */
export async function renderEmeraldStarterClip(screen: EmeraldStarterScreen, options: { scale?: number; sprites?: SpriteRepository } = {}): Promise<{ gif: Buffer; png: Buffer }> {
  const kit = await emeraldKit();
  const cursor = screen.cursor ?? 1;
  const { circle, mon } = await chosenPictures(screen, cursor, options.sprites);
  const bag = await drawBag(cursor);
  await drawText(bag, kit, STARTER_TEXT.trouble, screen.frame);
  const frames: RgbaImage[] = [];
  for (let frame = 0; frame <= GROW.frames; frame++) {
    const target = cloneImage(bag);
    drawRelease(target, circle, mon, cursor, frame);
    frames.push(target);
  }
  frames.push(await composeEmeraldStarterScreen({ ...screen, cursor, chosen: true }, options.sprites));
  const scale = options.scale ?? 3;
  return { gif: await encodeGif(frames, frames.map((_, i) => (i === frames.length - 1 ? 180 : 1)), scale, 1), png: await encodePng(frames.at(-1)!, scale) };
}
