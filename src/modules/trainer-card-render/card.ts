import type { LoadedFonts } from "../battle-render/assets.js";
import { paintBold, relabel, type Relabel } from "../battle-render/relabel.js";
import { drawText, encodeText, measureText, type TextColors } from "../battle-render/font.js";
import { rightAlign } from "../battle-render/healthbox.js";
import { blit, cloneImage, cropImage, encodePng, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { fitName, loadDefaultBattleAssets } from "../battle-render/scene.js";
import { TrainerCardAssets, type TrainerCardAssetSetRef, type TrainerCardGender, type TrainerCardVersionGroup } from "./assets.js";
import { TRAINER_CARD_TEXT, type TrainerCardText } from "./labels.js";
import { TRAINER_CARD_LAYOUT, type TrainerCardLayout } from "./layout.js";

export interface TrainerCardTime {
  hours: number;
  minutes: number;
}

/** MON_ICON_TINT_* (LoadMonIconGfx): tom aplicado aos ícones da foto do verso do FRLG. */
export type TrainerCardIconTint = "normal" | "black" | "pink" | "sepia";

export interface TrainerCardBack {
  /** Tempo de jogo da primeira entrada no Hall da Fama (GAME_STAT_FIRST_HOF_PLAY_TIME); null/ausente = linha some. */
  hallOfFameDebut?: { hours: number; minutes: number; seconds: number } | null;
  /** Batalhas link (limitadas a 9999 cada, GetCappedGameStat); a linha some com 0 vitórias e 0 derrotas. */
  linkBattles?: { wins: number; losses: number } | null;
  /** Trocas de Pokémon (GAME_STAT_POKEMON_TRADES); a linha some com 0. */
  trades?: number | null;
  /** FRLG: trocas e batalhas no Union Room (GAME_STAT_NUM_UNION_ROOM_BATTLES); some com 0. */
  unionRoom?: number | null;
  /** FRLG: pontos do Berry Crush (GAME_STAT_BERRY_CRUSH_POINTS); some com 0. */
  berryCrush?: number | null;
  /** FRLG: ícones (caminhos, quadro 0 de 32x32) da foto do Game Corner de Celadon (VAR_TRAINER_CARD_MON_ICON_1..6). */
  icons?: (string | null | undefined)[];
  iconTint?: TrainerCardIconTint;
  /** FRLG: níveis 0..4 dos adesivos [Hall da Fama, Ovos, Vitórias link] (veja trainerCardStickerLevel). */
  stickers?: number[];
  /** Emerald: Pokéblocks feitos com amigos (GAME_STAT_POKEBLOCKS_WITH_FRIENDS); some com 0. */
  pokeblocks?: number | null;
  /** Emerald: Contests link vencidos (GAME_STAT_WON_LINK_CONTEST, até 999); some com 0. */
  contests?: number | null;
  /** Emerald: Battle Points do cartão (frontier.cardBattlePoints); some com 0. */
  battlePoints?: number | null;
}

export interface TrainerCardInput {
  versionGroup: TrainerCardVersionGroup;
  side: "front" | "back";
  gender: TrainerCardGender;
  name: string;
  /** ID do treinador (16 bits baixos do OT ID), mostrado com 5 dígitos. */
  trainerId: number;
  money: number;
  /** Pokémon capturados; null = ainda sem Pokédex (FLAG_SYS_POKEDEX_GET), a linha some. */
  pokedex: number | null;
  playTime: TrainerCardTime;
  /** 0..4 (trainerCardStars): cor do cartão e estrelas desenhadas. */
  stars: number;
  /** Insígnias 1..8 (FLAG_BADGE01_GET..FLAG_BADGE08_GET). */
  badges: boolean[];
  /** Outra foto 64x64 (caminho); padrão = a do jogo (Red/Leaf no FRLG, Brendan/May no Emerald). */
  trainerPic?: string;
  back?: TrainerCardBack;
  /** Cartão de link (front_link.bin): mostra a frase do perfil (4 palavras do Easy Chat) e não desenha insígnias. */
  link?: { profile: [string, string, string, string] };
  /** O ":" do tempo pisca a cada 60 quadros (BlinkTimeColon); false = quadro com ele apagado. */
  timeColonVisible?: boolean;
}

export interface RenderTrainerCardOptions {
  scale?: number;
  assets?: TrainerCardAssets;
}

let defaultAssets: Promise<TrainerCardAssets> | undefined;

export function loadDefaultTrainerCardAssets(): Promise<TrainerCardAssets> {
  defaultAssets ??= loadDefaultBattleAssets().then((battle) => TrainerCardAssets.load(undefined, battle));
  defaultAssets.catch(() => (defaultAssets = undefined));
  return defaultAssets;
}

type ColorKind = "text" | "stat";

interface Segment {
  text: string;
  color: ColorKind;
}

interface CardContext {
  input: TrainerCardInput;
  set: TrainerCardAssetSetRef;
  layout: TrainerCardLayout;
  text: TrainerCardText;
  fonts: LoadedFonts;
  assets: TrainerCardAssets;
}

// FONT_NORMAL nos dois jogos (sTrainerCardFontIds[1] no pokefirered, FONT_NORMAL no pokeemerald).
const FONT = "normal";

// sTrainerCardTextColors = {TRANSPARENT, DARK_GRAY, LIGHT_GRAY}; sTrainerCardStatColors = {TRANSPARENT, RED, LIGHT_RED}.
function colors(ctx: CardContext, kind: ColorKind): TextColors {
  const palette = ctx.set.textPalette;
  return kind === "text" ? { fg: palette[2]!, shadow: palette[3]!, bg: null } : { fg: palette[4]!, shadow: palette[5]!, bg: null };
}

function width(ctx: CardContext, text: string): number {
  return measureText(encodeText(text, ctx.fonts.charmap), ctx.fonts.faces, FONT);
}

/** AddTextPrinterParameterized3 na janela de texto (x/y relativos a ela; o que passa da janela é cortado). */
function print(target: RgbaImage, ctx: CardContext, text: string, x: number, y: number, color: ColorKind = "text"): number {
  const window = ctx.layout.textWindow;
  return drawText(target, encodeText(text, ctx.fonts.charmap), { fonts: ctx.fonts.faces, font: FONT, x: window.x + x, y: window.y + y, colors: colors(ctx, color), clip: window }).width;
}

/** Texto com {COLOR}/{SHADOW} no meio (gText_WinsLosses, gText_NumBP...): um trecho após o outro. */
function printSegments(target: RgbaImage, ctx: CardContext, segments: Segment[], x: number, y: number): void {
  for (const segment of segments) x += print(target, ctx, segment.text, x, y, segment.color);
}

function segmentsWidth(ctx: CardContext, segments: Segment[]): number {
  return segments.reduce((sum, segment) => sum + width(ctx, segment.text), 0);
}

/** GetStringRightAlignXOffset: totalWidth - largura (0 se não couber). */
function rightAlignX(textWidth: number, totalWidth: number): number {
  return textWidth < totalWidth ? totalWidth - textWidth : 0;
}

/** GetStringCenterAlignXOffset: (totalWidth - largura) / 2 (0 se não couber). */
function centerAlignX(textWidth: number, totalWidth: number): number {
  return textWidth < totalWidth ? Math.trunc((totalWidth - textWidth) / 2) : 0;
}

const clampInt = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.trunc(Number.isFinite(value) ? value : 0)));

/** ConvertIntToDecimalStringN com STR_CONV_MODE_LEADING_ZEROS. */
const leadingZeros = (value: number, digits: number) => String(clampInt(value, 0, 10 ** digits - 1)).padStart(digits, "0");

/** ConvertIntToDecimalStringN com STR_CONV_MODE_LEFT_ALIGN. */
const leftAlign = (value: number, digits: number) => String(clampInt(value, 0, 10 ** digits - 1));

/** ConvertIntToDecimalStringN com STR_CONV_MODE_RIGHT_ALIGN (CHAR_SPACE no FRLG, CHAR_SPACER no Emerald). */
const rightAligned = (ctx: CardContext, value: number, digits: number) => rightAlign(clampInt(value, 0, 10 ** digits - 1), digits, ctx.input.versionGroup);

// PrintTimeOnCard / SetPlayerCardData: horas até 999 e minutos até 59; Hall da Fama acima de 999 h vira 999:59:59.
function playTime(time: TrainerCardTime): TrainerCardTime {
  return { hours: clampInt(time.hours, 0, 999), minutes: clampInt(time.minutes, 0, 59) };
}

function hofTime(ctx: CardContext, debut: NonNullable<TrainerCardBack["hallOfFameDebut"]>): string {
  const capped = debut.hours > 999;
  const hours = capped ? 999 : clampInt(debut.hours, 0, 999);
  const minutes = capped ? 59 : clampInt(debut.minutes, 0, 59);
  const seconds = capped ? 59 : clampInt(debut.seconds, 0, 59);
  // BufferHofDebutTime: horas RIGHT_ALIGN 3, ":" (gText_Colon2), minutos e segundos com 2 dígitos.
  return `${rightAligned(ctx, hours, 3)}:${leadingZeros(minutes, 2)}:${leadingZeros(seconds, 2)}`;
}

/** SetDataFromTrainerCard: hasHofResult = hofDebutHours || hofDebutMinutes || hofDebutSeconds. */
function hasHofResult(back: TrainerCardBack | undefined): back is TrainerCardBack & { hallOfFameDebut: { hours: number; minutes: number; seconds: number } } {
  const debut = back?.hallOfFameDebut;
  return !!debut && (debut.hours > 0 || debut.minutes > 0 || debut.seconds > 0);
}

/** SetDataFromTrainerCard: hasLinkResults = linkBattleWins || linkBattleLosses (cada um limitado a 9999). */
function linkResults(back: TrainerCardBack | undefined): { wins: number; losses: number } | null {
  const link = back?.linkBattles;
  if (!link) return null;
  const wins = clampInt(link.wins, 0, 9999);
  const losses = clampInt(link.losses, 0, 9999);
  return wins || losses ? { wins, losses } : null;
}

const positive = (value: number | null | undefined, max: number): number => clampInt(value ?? 0, 0, max);

// ---------------------------------------------------------------------------------------------------------------
// Frente

// pokefirered: PrintNameOnCardFront, PrintIdOnCard, PrintMoneyOnCard, PrintPokedexOnCard, PrintTimeOnCard,
// PrintProfilePhraseOnCard (cardType CARD_TYPE_FRLG = índice 0 das tabelas sTrainerCard*Positions).
function printFrontFrlg(target: RgbaImage, ctx: CardContext): void {
  const { input, text } = ctx;
  print(target, ctx, fitName(text.name + input.name, ctx.layout.textWindow.width - 0x14, (line) => width(ctx, line)), 0x14, 0x1d);
  print(target, ctx, text.idNo + leadingZeros(input.trainerId & 0xffff, 5), 0x8e, 0x0a);

  // gText_TrainerCardYen + dinheiro LEFT_ALIGN 6; x = -122 - 6 * StringLength(buffer) em u8 (termina em ~134).
  const money = "¥" + leftAlign(input.money, 6);
  print(target, ctx, text.money, 20, 56);
  print(target, ctx, money, (-122 - 6 * money.length) & 0xff, 56);

  if (input.pokedex !== null) {
    // ConvertIntToDecimalStringN(buffer, caughtMonsCount, 0 = LEFT_ALIGN, 3); x = -120 - 6 * StringLength (u8).
    const count = leftAlign(input.pokedex, 3);
    print(target, ctx, text.pokedex, 20, 72);
    print(target, ctx, count, (-120 - 6 * count.length) & 0xff, 72);
  }

  // Horas RIGHT_ALIGN 3 em x = 0x65, ":" em 0x77, minutos com 2 dígitos em 0x7C, todos em y = 0x58.
  const time = playTime(input.playTime);
  print(target, ctx, text.time, 20, 88);
  print(target, ctx, rightAligned(ctx, time.hours, 3), 0x65, 0x58);
  if (input.timeColonVisible !== false) print(target, ctx, ":", 0x77, 0x58);
  print(target, ctx, leadingZeros(time.minutes, 2), 0x7c, 0x58);

  if (input.link) {
    // Linha 1 em y = 0x73, linha 2 em y = 0x82; 2ª palavra em GetStringWidth(1ª) + 16.
    const [a, b, c, d] = input.link.profile;
    print(target, ctx, a, 10, 0x73);
    print(target, ctx, b, width(ctx, a) + 16, 0x73);
    print(target, ctx, c, 10, 0x82);
    print(target, ctx, d, width(ctx, c) + 16, 0x82);
  }
}

// pokeemerald: as mesmas funções com isHoenn = TRUE.
function printFrontEmerald(target: RgbaImage, ctx: CardContext): void {
  const { input, text } = ctx;
  print(target, ctx, text.name + input.name, 16, 33);
  const id = text.idNo + leadingZeros(input.trainerId & 0xffff, 5);
  print(target, ctx, id, centerAlignX(width(ctx, id), 96) + 120, 9);

  // gText_PokedollarVar1 ("¥{STR_VAR_1}", dinheiro LEFT_ALIGN 6) alinhado à direita em 128.
  const money = "¥" + leftAlign(input.money, 6);
  print(target, ctx, text.money, 16, 57);
  print(target, ctx, money, rightAlignX(width(ctx, money), 128), 57);

  if (input.pokedex !== null) {
    const count = leftAlign(input.pokedex, 3);
    print(target, ctx, text.pokedex, 16, 73);
    print(target, ctx, count, rightAlignX(width(ctx, count), 128), 73);
  }

  // x = 128 - (largura de ":" + 30); horas RIGHT_ALIGN 3, ":" em x + 18, minutos logo depois do ":".
  const time = playTime(input.playTime);
  const colonWidth = width(ctx, ":");
  let x = 128 - (colonWidth + 30);
  print(target, ctx, text.time, 16, 89);
  print(target, ctx, rightAligned(ctx, time.hours, 3), x, 89);
  x += 18;
  if (input.timeColonVisible !== false) print(target, ctx, ":", x, 89);
  x += colonWidth;
  print(target, ctx, leadingZeros(time.minutes, 2), x, 89);

  if (input.link) {
    // yOffsetsLine1/2[isHoenn] = 104/120; 2ª palavra em GetStringWidth(1ª) + 14.
    const [a, b, c, d] = input.link.profile;
    print(target, ctx, a, 8, 104);
    print(target, ctx, b, width(ctx, a) + 14, 104);
    print(target, ctx, c, 8, 120);
    print(target, ctx, d, width(ctx, c) + 14, 120);
  }
}

// Os rótulos que o cartão do FRLG traz desenhados em inglês: o título, "BADGES" e "TRAINER:" do verso.
const FRLG_FRONT_LABELS: Relabel[] = [
  { box: [16, 19, 98, 11], ref: 14, text: "CARTÃO DE TREINADOR", center: [16, 128], top: 21, font: "normal", fg: "auto", shadow: "auto" },
  { box: [19, 121, 30, 7], ref: 17, text: "INSÍGNIAS", top: 121, fg: "auto" },
];
const FRLG_BACK_LABELS: Relabel[] = [{ box: [84, 23, 50, 8], ref: 82, text: "TREINADOR:", top: 24, bold: true, fg: "auto" }];
// Emerald: "TRAINER CARD" (letra preta na pílula azul) e "BADGES" (letra grossa branca com contorno, sobre as listras)
const EMERALD_FRONT_LABELS: Relabel[] = [{ box: [21, 20, 94, 8], ref: 20, text: "CARTÃO DE TREINADOR", center: [20, 115], top: 21, fg: [0, 0, 0], shadow: [65, 139, 197] }];

function relabelEmeraldBadges(target: RgbaImage): void {
  const at = (x: number, y: number): Rgb => {
    const i = (y * target.width + x) * 4;
    return [target.data[i]!, target.data[i + 1]!, target.data[i + 2]!];
  };
  const ink = at(25, 113);
  const outline = at(24, 113);
  for (let y = 113; y <= 118; y++) {
    const fill = at(21, y);
    for (let x = 22; x <= 72; x++) {
      const i = (y * target.width + x) * 4;
      [target.data[i], target.data[i + 1], target.data[i + 2]] = fill;
    }
  }
  paintBold(target, "INSÍGNIAS", 25, 113, ink, outline);
}

async function drawFront(target: RgbaImage, ctx: CardContext): Promise<void> {
  const { input, set, layout, assets } = ctx;
  // BG3: FillBgTilemapBufferRect(3, 143, 15, y, stars, 1, 4).
  const star = await assets.battle.image(set.star);
  for (let i = 0; i < clampInt(input.stars, 0, 4); i++) blit(target, star, layout.stars.x + i * 8, layout.stars.y);
  // Insígnias só fora do link (if (!isLink)).
  if (!input.link) {
    const sheet = await assets.battle.image(set.badges.file);
    const size = set.badges.size;
    for (let i = 0; i < set.badges.count; i++) {
      if (input.badges[i]) blit(target, sheet, layout.badges.x + i * layout.badges.step, layout.badges.y, { sx: i * size, sy: 0, width: size, height: size });
    }
  }
  // CreateTrainerCardTrainerPic: foto 64x64 na janela 2 (BG3).
  const pic = await assets.battle.image(input.trainerPic ?? set.trainerPic[input.gender]);
  blit(target, pic, layout.trainerPic.x, layout.trainerPic.y, { width: 64, height: 64 });
  if (input.versionGroup === "firered-leafgreen") printFrontFrlg(target, ctx);
  else printFrontEmerald(target, ctx);
}

// ---------------------------------------------------------------------------------------------------------------
// Verso

// pokefirered: PrintNameOnCardBack, PrintHofDebutTimeOnCard, PrintLinkBattleResultsOnCard, PrintTradesStringOnCard,
// PrintUnionStringOnCard, PrintBerryCrushStringOnCard (rótulos em sTrainerCardHofDebutXPositions[0] = 10).
function printBackFrlg(target: RgbaImage, ctx: CardContext): void {
  const { input, text } = ctx;
  const back = input.back;
  // o nome anda 8 pixels para a direita: "TREINADOR:" é mais comprido que "TRAINER:"
  print(target, ctx, fitName(input.name, ctx.layout.textWindow.width - 0x8a - 8, (line) => width(ctx, line)), 0x8a + 8, 0x0b);
  if (hasHofResult(back)) {
    print(target, ctx, text.hallOfFameDebut, 10, 35);
    print(target, ctx, hofTime(ctx, back.hallOfFameDebut), 164, 35, "stat");
  }
  const link = linkResults(back);
  if (link) {
    // gText_WinLossRatio = "W:{CLEAR_TO 0x30}L:" em x = 130; vitórias e derrotas RIGHT_ALIGN 4 em 144 e 192.
    print(target, ctx, text.linkBattles, 10, 51);
    print(target, ctx, `${text.wins}{CLEAR_TO 48}${text.losses}`, 130, 51);
    print(target, ctx, rightAligned(ctx, link.wins, 4), 144, 51, "stat");
    print(target, ctx, rightAligned(ctx, link.losses, 4), 192, 51, "stat");
  }
  const trades = positive(back?.trades, 0xffff);
  if (trades) {
    print(target, ctx, text.trades, 10, 67);
    print(target, ctx, rightAligned(ctx, trades, 5), 186, 67, "stat");
  }
  const union = positive(back?.unionRoom, 0xffff);
  if (union) {
    print(target, ctx, text.unionRoom, 10, 83);
    print(target, ctx, rightAligned(ctx, union, 5), 186, 83, "stat");
  }
  const berryCrush = positive(back?.berryCrush, 0xffff);
  if (berryCrush) {
    print(target, ctx, text.berryCrush, 10, 99);
    print(target, ctx, rightAligned(ctx, berryCrush, 5), 186, 99, "stat");
  }
}

// pokeemerald: PrintStatOnBackOfCard(top, ...) = rótulo em x 16 e valor alinhado à direita em 216, y = top * 16 + 33.
function printBackEmerald(target: RgbaImage, ctx: CardContext): void {
  const { input, text } = ctx;
  const back = input.back;
  const header = text.playersCard(input.name);
  print(target, ctx, header, rightAlignX(width(ctx, header), 216), 9);
  const stat = (top: number, label: string, value: Segment[]) => {
    const y = top * 16 + 33;
    print(target, ctx, label, 16, y);
    printSegments(target, ctx, value, rightAlignX(segmentsWidth(ctx, value), 216), y);
  };
  if (hasHofResult(back)) stat(0, text.hallOfFameDebut, [{ text: hofTime(ctx, back.hallOfFameDebut), color: "stat" }]);
  const link = linkResults(back);
  if (link) {
    // gText_WinsLosses: "W:" + vitórias (LEFT_ALIGN 4, vermelho) + "  L:" + derrotas (LEFT_ALIGN 4, vermelho).
    stat(1, text.linkBattles, [
      { text: text.wins, color: "text" },
      { text: leftAlign(link.wins, 4), color: "stat" },
      { text: "  " + text.losses, color: "text" },
      { text: leftAlign(link.losses, 4), color: "stat" },
    ]);
  }
  const trades = positive(back?.trades, 0xffff);
  if (trades) stat(2, text.trades, [{ text: rightAligned(ctx, trades, 5), color: "stat" }]);
  const pokeblocks = positive(back?.pokeblocks, 0xffff);
  if (pokeblocks) stat(3, text.pokeblocks, [{ text: rightAligned(ctx, pokeblocks, 5), color: "stat" }]);
  const contests = positive(back?.contests, 999);
  if (contests) stat(4, text.contests, [{ text: rightAligned(ctx, contests, 5), color: "stat" }]);
  const bp = positive(back?.battlePoints, 0xffff);
  if (bp) stat(5, text.battlePoints, [{ text: rightAligned(ctx, bp, 5), color: "stat" }, { text: text.battlePointsSuffix, color: "text" }]);
}

// TintPalette_CustomTone / TintPalette_SepiaTone (palette.c) sobre as cores do ícone (5 bits por canal).
const TINTS: Record<Exclude<TrainerCardIconTint, "normal">, [number, number, number]> = {
  black: [0, 0, 0],
  pink: [500, 330, 310],
  // Q_8_8(1.2), Q_8_8(1.0), Q_8_8(0.94)
  sepia: [307, 256, 240],
};

export function tintColor(color: Rgb, tint: TrainerCardIconTint): Rgb {
  if (tint === "normal") return color;
  const [r, g, b] = color.map((channel) => channel >> 3) as [number, number, number];
  // Q_8_8(0.3), Q_8_8(0.59), Q_8_8(0.1133)
  const gray = (r * 76 + g * 151 + b * 29) >> 8;
  const [rt, gt, bt] = TINTS[tint];
  const channel = (tone: number) => Math.min(31, ((tone * gray) & 0xffff) >> 8);
  return [channel(rt), channel(gt), channel(bt)].map((value) => (value << 3) | (value >> 2)) as unknown as Rgb;
}

function tintImage(image: RgbaImage, tint: TrainerCardIconTint): RgbaImage {
  if (tint === "normal") return image;
  const out = cloneImage(image);
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3] === 0) continue;
    out.data.set(tintColor([out.data[i]!, out.data[i + 1]!, out.data[i + 2]!], tint), i);
  }
  return out;
}

async function drawBack(target: RgbaImage, ctx: CardContext): Promise<void> {
  const { input, set, layout, assets } = ctx;
  const back = input.back;
  // DrawCardBackStats: marca nas linhas de trocas (e Union Room/Berry Crush no FRLG, Contests no Emerald).
  const mark = await assets.battle.image(set.statMark[input.gender][clampInt(input.stars, 0, 4)]!);
  const marks = layout.statMarks;
  const shown = {
    trades: positive(back?.trades, 0xffff) > 0,
    unionRoom: positive(back?.unionRoom, 0xffff) > 0,
    berryCrush: positive(back?.berryCrush, 0xffff) > 0,
    contests: positive(back?.contests, 999) > 0,
  };
  for (const key of Object.keys(shown) as (keyof typeof shown)[]) {
    const point = marks[key];
    if (point && shown[key]) blit(target, mark, point.x, point.y);
  }
  if (layout.icons && back?.icons) {
    for (let i = 0; i < Math.min(6, back.icons.length); i++) {
      const file = back.icons[i];
      if (!file) continue;
      const icon = tintImage(cropImage(await assets.battle.image(file), 0, 0, 32, 32), back.iconTint ?? "normal");
      blit(target, icon, layout.icons.x + i * layout.icons.step, layout.icons.y);
    }
  }
  if (layout.stickers && set.stickers && back?.stickers) {
    for (let type = 0; type < Math.min(3, back.stickers.length); type++) {
      const level = clampInt(back.stickers[type] ?? 0, 0, 4);
      if (level) blit(target, await assets.battle.image(set.stickers[type]![level - 1]!), layout.stickers.x + type * layout.stickers.step, layout.stickers.y);
    }
  }
  if (input.versionGroup === "firered-leafgreen") printBackFrlg(target, ctx);
  else printBackEmerald(target, ctx);
}

// ---------------------------------------------------------------------------------------------------------------

/** Monta a tela 240x160: BG2 (fundo) + BG0 (cartão) + BG3 (estrelas/insígnias/foto/ícones) + BG1 (textos). */
export async function composeTrainerCard(input: TrainerCardInput, assets?: TrainerCardAssets): Promise<RgbaImage> {
  const loaded = assets ?? (await loadDefaultTrainerCardAssets());
  const set = loaded.set(input.versionGroup);
  const ctx: CardContext = {
    input,
    set,
    layout: TRAINER_CARD_LAYOUT[input.versionGroup],
    text: TRAINER_CARD_TEXT[input.versionGroup],
    fonts: await loaded.battle.fontSet(input.versionGroup),
    assets: loaded,
  };
  const stars = clampInt(input.stars, 0, 4);
  const target = cloneImage(await loaded.battle.image(set.background[input.gender][stars]!));
  const side = input.side === "back" ? "back" : input.link ? "frontLink" : "front";
  blit(target, await loaded.battle.image(set.card[side][stars]!), 0, 0);
  // front_link.bin não tem o "BADGES" (o lugar é da frase do perfil): só o título é traduzido
  if (input.versionGroup === "firered-leafgreen") relabel(target, ctx.fonts, input.side === "back" ? FRLG_BACK_LABELS : side === "frontLink" ? FRLG_FRONT_LABELS.slice(0, 1) : FRLG_FRONT_LABELS);
  else if (side === "front") {
    relabel(target, ctx.fonts, EMERALD_FRONT_LABELS);
    relabelEmeraldBadges(target);
  }
  if (input.side === "back") await drawBack(target, ctx);
  else await drawFront(target, ctx);
  return target;
}

export async function renderTrainerCard(input: TrainerCardInput, options: RenderTrainerCardOptions = {}): Promise<Buffer> {
  return encodePng(await composeTrainerCard(input, options.assets), options.scale ?? 1);
}
