import { encodeGif } from "../battle-anim/gif.js";
import { drawMessageWindow } from "../battle-render/dialogue.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { fitName, loadDefaultBattleAssets, loadDefaultSprites } from "../battle-render/scene.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import type { Gender } from "../../domain/personality.js";
import { spindaPic } from "../sprites/spinda.js";
import { composeEmeraldHofFrames, composeEmeraldHofPcScreen } from "../hoenn-render/hof.js";
import type { GameArt } from "../hoenn-render/kit.js";

/**
 * A tela do Hall of Fame (hall_of_fame.c): cada Pokémon entra voando (SpriteCB_GetOnScreen, 15 px em x e 10 px em y
 * por quadro) até o lugar dele (sHallOfFame_MonFullTeamPositions com 4+, Half com até 3), com o número, o apelido, a
 * espécie, o nível e o ID na faixa de baixo (HallOfFame_PrintMonInfo); os que já passaram ficam apagados 12/16 na cor
 * HALL_OF_FAME_BG_PAL. Depois "Bem-vindo ao Hall da Fama!" com o time todo e, no fim, o jogador (RED/LEAF) em x 192
 * com a janela de nome, ID e tempo (HallOfFame_PrintPlayerInfo) e "CAMPEÃO DA LIGA! PARABÉNS!".
 */
const FULL: readonly (readonly [number, number, number, number])[] = [
  [120, 210, 120, 40],
  [326, 220, 56, 40],
  [-86, 220, 184, 40],
  [120, -62, 120, 88],
  [-70, -92, 200, 88],
  [310, -92, 40, 88],
];
const HALF: readonly (readonly [number, number, number, number])[] = [
  [120, 234, 120, 64],
  [326, 244, 56, 64],
  [-86, 244, 184, 64],
];
const BG_FADE: Rgb = [176, 192, 232];
const WHITE: Rgb = [255, 255, 255];
const DARK_GRAY: Rgb = [98, 98, 98];
const LIGHT_GRAY: Rgb = [213, 213, 205];
/** InitStandardTextBoxWindows: a janela 0 (26x4 tiles em 2,15), aqui sem moldura. */
const TEXT = { x: 16, y: 120, width: 208, height: 32 };
/** sWindowTemplate: 17x6 tiles em 2,2. */
const PLAYER_WINDOW = { left: 2, top: 2, width: 17, height: 6 };

export interface HofMon {
  species: number;
  /** SpeciesToPokedexNum = 0xFFFF (sem a National Dex e de fora de Kanto): o número vira "???". */
  dexUnknown?: boolean;
  /** O número que aparece quando não é o nacional (no Emerald, o de Hoenn enquanto não há a National Dex). */
  dexNumber?: number;
  nickname: string;
  speciesName: string;
  gender: Gender;
  level: number;
  /** OT ID (os 5 dígitos de baixo). */
  otId: number;
  shiny?: boolean;
  /** HallofFameMon.personality: as manchas do Spinda (DrawSpindaSpots). */
  personality?: number;
}

export interface HofScreen extends GameArt {
  team: HofMon[];
  player: { name: string; female: boolean; trainerId: number; playMinutes: number; /** o código do visual da Leaf (look/catalog.ts) */ look?: string };
}

export const HOF_TEXT = {
  number: "Nº ",
  level: "Nv. ",
  idNo: "IDNº",
  name: "NOME",
  time: "TEMPO",
  welcome: "Bem-vindo ao Hall da Fama!",
  champion: "CAMPEÃO DA LIGA!\nPARABÉNS!",
  /** gText_HOFNumber ("HALL OF FAME No. {STR_VAR_1}"), na barra de cima do PC. */
  pcNumber: (number: number) => "HALL DA FAMA Nº " + number,
};

/** A barra de cima do PC (CreateTopBarWindowLoadPalette): 30x2 tiles na cor 15 de stdpal_2, texto nas cores 1 e 2. */
const TOP_BAR = { height: 16, fill: [0, 123, 197] as Rgb };

function faded(source: RgbaImage, amount: number): RgbaImage {
  const out = createImage(source.width, source.height);
  out.data.set(source.data);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] === 0) continue;
    for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(out.data[i + c]! + ((BG_FADE[c]! - out.data[i + c]!) * amount) / 16);
  }
  return out;
}

function frameFill(target: RgbaImage, frame: RgbaImage, left: number, top: number, width: number, height: number): void {
  const tile = (index: number, x: number, y: number) => blit(target, frame, x * 8, y * 8, { sx: (index % 3) * 8, sy: Math.floor(index / 3) * 8, width: 8, height: 8 });
  tile(0, left - 1, top - 1);
  tile(2, left + width, top - 1);
  tile(6, left - 1, top + height);
  tile(8, left + width, top + height);
  for (let x = left; x < left + width; x++) {
    tile(1, x, top - 1);
    tile(7, x, top + height);
  }
  for (let y = top; y < top + height; y++) {
    tile(3, left - 1, y);
    tile(5, left + width, y);
  }
  fillRect(target, left * 8, top * 8, width * 8, height * 8, WHITE);
}

/** O fundo, as fotos (acesas e apagadas 12/16), o lugar de cada um e o texto, que a entrada e o PC usam. */
async function hofParts(screen: { team: HofMon[] }, sprites?: SpriteRepository) {
  const assets = await loadDefaultBattleAssets();
  const repo = sprites ?? (await loadDefaultSprites());
  const fonts = await assets.fontSet("firered-leafgreen");
  const background = await assets.image("assets/hall-of-fame/bg.png");
  const team = screen.team.slice(0, 6);
  const places = team.length > 3 ? FULL : HALF;
  const pics = await Promise.all(
    team.map(async (mon) => {
      const pokemon = repo.getPokemon(mon.species);
      const form = pokemon ? repo.findForm(pokemon) : undefined;
      const resolved = pokemon && form ? repo.resolve({ pokemon, form }, { facing: "front", shiny: Boolean(mon.shiny), gender: mon.gender, animated: false, versionGroup: "firered-leafgreen" }) : undefined;
      return resolved ? assets.image(spindaPic(resolved.path, mon, "front")) : undefined;
    }),
  );
  const dim = pics.map((pic) => (pic ? faded(pic, 12) : undefined));
  const print = (target: RgbaImage, value: string, x: number, y: number, colors = { fg: WHITE, shadow: DARK_GRAY, bg: null as Rgb | null }) =>
    drawText(target, encodeText(value, fonts.charmap), { fonts: fonts.faces, font: "normal", x, y, colors });
  const width = (value: string) => measureText(encodeText(value, fonts.charmap), fonts.faces, "normal");
  // HallOfFame_PrintMonInfo: número da Pokédex, apelido/espécie com o gênero, nível e o ID do treinador original
  const monInfo = (target: RgbaImage, mon: HofMon) => {
    print(target, HOF_TEXT.number + (mon.dexUnknown ? "???" : String(mon.species).padStart(3, "0")), TEXT.x + 16, TEXT.y + 1);
    print(target, mon.nickname, TEXT.x + 0x80 - width(mon.nickname), TEXT.y + 1);
    const sign = mon.species === 29 || mon.species === 32 ? " " : mon.gender === "male" ? "♂" : mon.gender === "female" ? "♀" : " ";
    print(target, "/" + mon.speciesName + sign, TEXT.x + 0x80, TEXT.y + 1);
    print(target, HOF_TEXT.level + mon.level, TEXT.x + 0x20, TEXT.y + 0x11);
    print(target, HOF_TEXT.idNo + String(mon.otId & 0xffff).padStart(5, "0"), TEXT.x + 0x60, TEXT.y + 0x11);
  };
  return { assets, fonts, background, team, places, pics, dim, print, width, monInfo };
}

/** Os quadros da sequência (duração em quadros do jogo, 60 por segundo). */
export async function composeHofFrames(screen: HofScreen, sprites?: SpriteRepository): Promise<{ image: RgbaImage; duration: number }[]> {
  if (screen.versionGroup === "emerald") return composeEmeraldHofFrames(screen, sprites);
  const { assets, fonts, background, team, places, pics, dim, print, width, monInfo } = await hofParts(screen, sprites);
  // os primeiros "shown" no lugar: o "lit" aceso, os outros apagados
  const base = (shown: number, lit?: number) => {
    const target = createImage(240, 160);
    blit(target, background, 0, 0);
    for (let i = 0; i < shown; i++) {
      const pic = i === lit ? pics[i] : dim[i];
      const [, , x, y] = places[i]!;
      if (pic) blit(target, pic, x - 32, y - 32);
    }
    return target;
  };
  const frames: { image: RgbaImage; duration: number }[] = [];
  team.forEach((mon, index) => {
    const [sx, sy, dx, dy] = places[index]!;
    let x = sx;
    let y = sy;
    for (let step = 0; step < 40 && (x !== dx || y !== dy); step++) {
      const target = base(index);
      if (pics[index]) blit(target, pics[index]!, x - 32, y - 32);
      frames.push({ image: target, duration: 1 });
      x = x < dx ? Math.min(dx, x + 15) : Math.max(dx, x - 15);
      y = y < dy ? Math.min(dy, y + 10) : Math.max(dy, y - 10);
    }
    const target = base(index + 1, index);
    monInfo(target, mon);
    frames.push({ image: target, duration: 120 });
  });
  // Task_Hof_PaletteFadeAndPrintWelcomeText: o time todo aceso e a mensagem centrada em 0xD0
  const welcome = createImage(240, 160);
  blit(welcome, background, 0, 0);
  team.forEach((_, index) => {
    const [, , x, y] = places[index]!;
    if (pics[index]) blit(welcome, pics[index]!, x - 32, y - 32);
  });
  print(welcome, HOF_TEXT.welcome, TEXT.x + Math.floor((0xd0 - width(HOF_TEXT.welcome)) / 2), TEXT.y + 1);
  frames.push({ image: welcome, duration: 400 });
  // Task_Hof_SpawnPlayerPic / Task_Hof_WaitAndPrintPlayerInfo: o jogador no meio, que anda até x 192
  const trainer = await assets.image("assets/battle/firered-leafgreen/trainers/front/" + (screen.player.female ? "leaf" : "red") + ".png" + (screen.player.look ? "@" + screen.player.look : ""));
  for (let px = 120; px < 192; px += 8) {
    const target = base(team.length);
    blit(target, trainer, px - 32, 72 - 32);
    frames.push({ image: target, duration: px === 120 ? 120 : 8 });
  }
  const last = base(team.length);
  blit(last, trainer, 192 - 32, 72 - 32);
  frameFill(last, await assets.image("assets/pc/std.png"), PLAYER_WINDOW.left, PLAYER_WINDOW.top, PLAYER_WINDOW.width, PLAYER_WINDOW.height);
  const left = PLAYER_WINDOW.left * 8;
  const top = PLAYER_WINDOW.top * 8;
  const inner = PLAYER_WINDOW.width * 8 - 6;
  const ink = { fg: DARK_GRAY, shadow: LIGHT_GRAY, bg: null };
  const minutes = Math.min(999 * 60 + 59, Math.max(0, screen.player.playMinutes));
  const time = String(Math.floor(minutes / 60)).padStart(3, " ") + ":" + String(minutes % 60).padStart(2, "0");
  print(last, HOF_TEXT.name, left + 4, top + 3, ink);
  const name = fitName(screen.player.name, inner - 4 - width(HOF_TEXT.name) - 6, width);
  print(last, name, left + inner - width(name), top + 3, ink);
  print(last, HOF_TEXT.idNo, left + 4, top + 18, ink);
  print(last, String(screen.player.trainerId % 100000).padStart(5, "0"), left + inner - 30, top + 18, ink);
  print(last, HOF_TEXT.time, left + 4, top + 32, ink);
  print(last, time, left + inner - 36, top + 32, ink);
  await drawMessageWindow(last, assets, fonts, HOF_TEXT.champion);
  frames.push({ image: last, duration: 60 });
  return frames;
}

export interface HofPcScreen extends GameArt {
  team: HofMon[];
  /** O número da entrada (GAME_STAT_ENTERED_HOF, menos 1 a cada time mais velho). */
  number: number;
  /** O Pokémon escolhido (aceso, na frente e com os dados embaixo). */
  selected: number;
}

/**
 * O HALL OF FAME do PC (Task_HofPC_DrawSpritesPrintText e Task_HofPC_PrintMonInfo, hall_of_fame.c:789-884): o time no
 * lugar de sempre, todos apagados 12/16 menos o escolhido, "HALL DA FAMA Nº n" na barra de cima e os dados dele embaixo.
 */
export async function composeHofPcScreen(screen: HofPcScreen, sprites?: SpriteRepository): Promise<RgbaImage> {
  if (screen.versionGroup === "emerald") return composeEmeraldHofPcScreen(screen, sprites);
  const { background, team, places, pics, dim, print, monInfo } = await hofParts(screen, sprites);
  const selected = Math.max(0, Math.min(team.length - 1, screen.selected));
  const target = createImage(240, 160);
  blit(target, background, 0, 0);
  const draw = (index: number, lit: boolean) => {
    const pic = lit ? pics[index] : dim[index];
    const [, , x, y] = places[index]!;
    if (pic) blit(target, pic, x - 32, y - 32);
  };
  team.forEach((_, index) => {
    if (index !== selected) draw(index, false);
  });
  if (team[selected]) draw(selected, true);
  fillRect(target, 0, 0, 240, TOP_BAR.height, TOP_BAR.fill);
  print(target, HOF_TEXT.pcNumber(screen.number), 4, 1);
  if (team[selected]) monInfo(target, team[selected]);
  return target;
}

export async function renderHofPcScreen(screen: HofPcScreen, options: { scale?: number; sprites?: SpriteRepository } = {}): Promise<Buffer> {
  return encodePng(await composeHofPcScreen(screen, options.sprites), options.scale ?? 3);
}

export async function renderHofAnimation(screen: HofScreen, options: { scale?: number; sprites?: SpriteRepository } = {}): Promise<{ gif: Buffer; png: Buffer }> {
  const frames = await composeHofFrames(screen, options.sprites);
  const scale = options.scale ?? 3;
  const gif = await encodeGif(frames.map((frame) => frame.image), frames.map((frame) => frame.duration), scale, 1);
  return { gif, png: await encodePng(frames.at(-1)!.image, scale) };
}
