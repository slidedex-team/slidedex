import { blit, cloneImage, encodePng, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultSprites } from "../battle-render/scene.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import type { Gender } from "../../domain/personality.js";
import { emeraldKit, fitFont, hoennImage, hoennManifest, ink, print, rightX, textWidth, wrap, type EmeraldFont, type EmeraldKit } from "./kit.js";
import { frontPictures } from "./monAnim.js";

/** As telas de alugar e de trocar da Battle Factory (battle_factory_screen.c). */
export interface FactoryMon {
  species: number;
  gender: Gender;
  shiny: boolean;
  personality: number;
  name: string;
  /** A categoria da Pokédex (CopyMonCategoryText). */
  category: string;
}

export interface FactoryScreen {
  title: string;
  /** Os seis de alugar ou os três de trocar; selected: a Poké Ball vermelha. */
  mons: { mon: FactoryMon; selected: boolean }[];
  /** A Poké Ball debaixo da seta. */
  cursor?: number;
  info: string;
  /** Os Pokémon fora das Poké Balls: um no meio ou os três da confirmação. */
  shown?: FactoryMon[];
  /** O menu do canto e a opção acesa. */
  menu?: { options: string[]; cursor: number };
  /** Os botões da tela de trocar. */
  actions?: { swap?: string; cancel: string };
}

const BALL = 32;
const PICTURE = 64;
const PICTURE_Y = 32;
const PICTURES = { 1: [88], 3: [16, 88, 160] } as const;

/** BLDALPHA_BLEND(11, 4), em 5 bits por canal. */
function blendPicture(target: RgbaImage, picture: RgbaImage, left: number, top: number): void {
  for (let y = 0; y < picture.height; y++) {
    for (let x = 0; x < picture.width; x++) {
      const from = (y * picture.width + x) * 4;
      if (!picture.data[from + 3]) continue;
      const at = ((top + y) * target.width + left + x) * 4;
      for (let c = 0; c < 3; c++) {
        const value = Math.min(31, ((picture.data[from + c]! >> 3) * 11 + (target.data[at + c]! >> 3) * 4) >> 4);
        target.data[at + c] = (value << 3) | (value >> 2);
      }
    }
  }
}

const piece = (name: string) => hoennImage("frontier/factory-" + name + ".png");

function right(target: RgbaImage, kit: EmeraldKit, text: string, left: number, width: number, y: number, colors: ReturnType<typeof ink>, fonts: EmeraldFont[] = ["normal", "narrow", "small"]): void {
  const font = fitFont(kit, text, width, fonts);
  print(target, kit, font, text, left + rightX(kit, font, text, width), y, colors);
}

export async function composeFactoryScreen(screen: FactoryScreen, sprites?: SpriteRepository): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const { factoryText } = hoennManifest<{ factoryText: Rgb[] }>("frontier");
  const colors = ink(factoryText, 2, 3);
  const plain = ink(factoryText, 2, 1);
  const target = cloneImage(await piece("menu"));

  const [first, step] = screen.mons.length > 3 ? [32, 35] : [72, 48];
  const [gray, red, arrow] = await Promise.all([piece("ball-gray"), piece("ball-selected"), piece("arrow")]);
  screen.mons.forEach(({ selected }, index) => blit(target, selected ? red : gray, first + step * index - BALL / 2, 64 - BALL / 2));
  if (screen.cursor !== undefined) blit(target, arrow, first + step * screen.cursor - 8, 80);

  const shown = screen.shown ?? [];
  const places = PICTURES[shown.length === 3 ? 3 : 1];
  const frame = await piece("picture");
  for (const [index, mon] of shown.entries()) {
    const x = places[index]!;
    blendPicture(target, frame, x, PICTURE_Y);
    const pictures = await frontPictures(kit.battle, sprites ?? (await loadDefaultSprites()), mon);
    if (pictures) blit(target, pictures[0], x, PICTURE_Y, { sx: 0, sy: 0, width: PICTURE, height: PICTURE });
  }

  print(target, kit, fitFont(kit, screen.title, 94), screen.title, 2, 17, colors);
  const current = screen.cursor === undefined ? undefined : screen.mons[screen.cursor]?.mon;
  if (current) {
    // a categoria que não cabe nem na fonte menor sai sem o "POKéMON" da frente
    const fits = textWidth(kit, fitFont(kit, current.category, 118), current.category) <= 118;
    right(target, kit, fits ? current.category : current.category.replace(/^POKéMON /, ""), 120, 118, 1, colors);
    right(target, kit, current.name, 152, 86, 17, ink(factoryText, 4, 1));
  }
  print(target, kit, fitFont(kit, screen.info, 158, ["normal", "narrow"]), wrap(kit, "narrow", screen.info, 158, 1), 2, 125, colors);

  if (screen.menu) {
    const y = 112 + screen.menu.cursor * 16;
    blit(target, await piece("menu-highlight-left"), 176, y);
    blit(target, await piece("menu-highlight-right"), 208, y);
    screen.menu.options.forEach((option, index) => print(target, kit, fitFont(kit, option, 54, ["normal", "narrow", "small"]), option, 183, 113 + index * 16, plain));
  }
  if (screen.actions) {
    const [left, side] = await Promise.all([piece("action-box-left"), piece("action-box-right")]);
    if (screen.actions.swap) {
      blit(target, left, 160, 120);
      blit(target, side, 176, 120);
      blit(target, side, 208, 120);
      right(target, kit, screen.actions.swap, 168, 70, 120, plain, ["small"]);
    }
    blit(target, left, 192, 144);
    blit(target, side, 208, 144);
    right(target, kit, screen.actions.cancel, 168, 70, 144, plain, ["small"]);
  }
  return target;
}

export async function renderFactoryScreen(screen: FactoryScreen, options: { scale?: number; sprites?: SpriteRepository } = {}): Promise<Buffer> {
  return encodePng(await composeFactoryScreen(screen, options.sprites), options.scale ?? 3);
}
