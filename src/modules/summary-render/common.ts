import type { Gender } from "../../domain/personality.js";
import type { PokemonType } from "../../domain/types.js";
import type { LoadedFonts } from "../battle-render/assets.js";
import { drawText, encodeText, measureText, type TextToken } from "../battle-render/font.js";
import { blit, cropImage, type Rgb, type RgbaImage } from "../battle-render/image.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import { spindaPic } from "../sprites/spinda.js";
import type { SummaryAssets, SummarySheetRef, SummaryVersionGroup } from "./assets.js";
import type { SummaryEggOrigin, SummaryMemoInput, SummaryMemoOrigin, SummaryText } from "./labels.js";
import type { TextWindow } from "./vram.js";

/**
 * Páginas: FRLG tem info, skills, moves e move-detail (PSS_PAGE_MOVES_INFO, com o cursor). O Emerald tem info,
 * skills, moves (BATTLE MOVES), move-detail (A em BATTLE MOVES), contest-moves e contest-detail.
 */
export type SummaryPage = "info" | "skills" | "moves" | "move-detail" | "contest-moves" | "contest-detail";
export type SummaryStatus = "sleep" | "poison" | "toxic" | "paralysis" | "burn" | "freeze";
export type SummaryContestCategory = "cool" | "beauty" | "cute" | "smart" | "tough";

export interface SummaryMove {
  /** Nome interno (data/generated/gen3/moves.json "name", ex.: "vine-whip"): acha os dados de concurso do Emerald. */
  id?: string;
  /** Nome exibido (gMoveNames). */
  name: string;
  type: PokemonType;
  pp: number;
  maxPp: number;
  /** null/0/1 = "---" (power <= 1). */
  power: number | null;
  /** null/0 = "---". */
  accuracy: number | null;
  /** gMoveDescriptionPointers (já com as quebras de linha do jogo ou curta o bastante para a janela). */
  description: string;
  /** Emerald: sobrescreve gContestMoves/gContestEffects do manifesto (descrição em pt-BR, por exemplo). */
  contest?: { category?: SummaryContestCategory; appeal?: number; jam?: number; description?: string };
}

export interface SummaryMon {
  /** Nº nacional da espécie. */
  species: number;
  /** SpeciesToPokedexNum = 0xFFFF (FireRed sem a National Dex e espécie de fora de Kanto): o número vira "???". */
  dexUnknown?: boolean;
  /** Emerald: o nº que a tela mostra (o de Hoenn sem a National Dex); null = 0xFFFF, sem número. Padrão = species. */
  dexNumber?: number | null;
  form?: string;
  shiny?: boolean;
  /** Personalidade: as manchas do Spinda no pic de frente (DrawSpindaSpots). */
  personality?: number;
  gender?: Gender | null;
  /** Nome da espécie (gSpeciesNames). */
  speciesName: string;
  /** Apelido; padrão = nome da espécie. */
  nickname?: string;
  level: number;
  /** Nome da natureza como no jogo (ex.: "DOCILE"). */
  nature: string;
  ability: { name: string; description: string };
  heldItem?: { name: string } | null;
  /** Bola (chave de battle-assets: "poke-ball", "great-ball"…); padrão "poke-ball". */
  ball?: string;
  otName: string;
  otGender?: "male" | "female";
  /** OT ID: mostra os 16 bits baixos com 5 dígitos. */
  otId: number;
  /** Nível de encontro; 0 = chocado (vira 5). */
  metLevel: number;
  /** Lugar de encontro já com o nome do jogo (ex.: "PALLET TOWN"); null = sem lugar conhecido. */
  metLocation?: string | null;
  /** Frase do memo; padrão "met" ("hatched" quando metLevel = 0). */
  origin?: SummaryMemoOrigin;
  /** PokeSum_PrintTrainerMemo_Mon_NotHeldByOT: de outro treinador (o OT ID não é o do dono); o memo do FRLG muda. */
  notHeldByOt?: boolean;
  types: PokemonType[];
  hp: number;
  maxHp: number;
  stats: { attack: number; defense: number; spAttack: number; spDefense: number; speed: number };
  /** EXP total, EXP do nível atual e do próximo (null no nível 100). */
  exp: { current: number; levelStart: number; nextLevel: number | null };
  status?: SummaryStatus | null;
  /** Pokérus: "infected" = ícone PKRS; "cured" = símbolo de curado (o rostinho). */
  pokerus?: "infected" | "cured" | null;
  /** Marcações (bit 0 círculo, 1 quadrado, 2 triângulo, 3 coração). */
  markings?: number;
  /** Emerald: número de fitas. */
  ribbons?: number;
  /** Ovo: ciclos que faltam (MON_DATA_FRIENDSHIP) e de onde veio (sEggOriginTexts). Só a página INFO existe. */
  egg?: { cycles: number; origin: SummaryEggOrigin };
  /** Até 4 golpes; null/ausente = espaço vazio ("-"). */
  moves: (SummaryMove | null | undefined)[];
}

export interface SummaryInput {
  versionGroup: SummaryVersionGroup;
  page: SummaryPage;
  /** move-detail/contest-detail: posição do cursor (0-3, os golpes; sem o CANCEL do jogo). Padrão 0. */
  moveCursor?: number;
  mon: SummaryMon;
}

export interface SummaryContext {
  input: SummaryInput;
  mon: SummaryMon;
  assets: SummaryAssets;
  sprites: SpriteRepository;
  fonts: LoadedFonts;
  text: SummaryText;
}

// Códigos de controle que o encodeText de battle-render não conhece: F9 06 ({PP}) e F9 07 ({ID}) do charmap.txt.
const EXTRA_GLYPHS: Record<string, number> = { PP: 0x106, ID: 0x107 };

export function tokens(ctx: SummaryContext, text: string): TextToken[] {
  const out: TextToken[] = [];
  for (const part of text.split(/(\{PP\}|\{ID\})/)) {
    const glyph = /^\{(PP|ID)\}$/.exec(part);
    if (glyph) out.push({ type: "glyph", id: EXTRA_GLYPHS[glyph[1]!]! });
    else if (part) out.push(...encodeText(part, ctx.fonts.charmap));
  }
  return out;
}

/** GetStringWidth(font, str, 0). */
export function textWidth(ctx: SummaryContext, text: string, font = "normal"): number {
  return measureText(tokens(ctx, text), ctx.fonts.faces, font);
}

/** GetStringRightAlignXOffset: totalWidth - largura (0 se não couber). */
export function rightAlignX(ctx: SummaryContext, text: string, totalWidth: number, font = "normal"): number {
  const width = textWidth(ctx, text, font);
  return width < totalWidth ? totalWidth - width : 0;
}

/** GetStringCenterAlignXOffset: (totalWidth - largura) / 2 (0 se não couber). */
export function centerAlignX(ctx: SummaryContext, text: string, totalWidth: number, font = "normal"): number {
  const width = textWidth(ctx, text, font);
  return width < totalWidth ? Math.trunc((totalWidth - width) / 2) : 0;
}

/**
 * Descrições do jogo já vêm com as quebras de linha ("\n"); texto corrido (pt-BR, por exemplo) é quebrado por
 * palavra para caber em width pixels, até maxLines linhas.
 */
export function wrapText(ctx: SummaryContext, text: string, width: number, maxLines: number, font = "normal"): string {
  if (text.includes("\n")) return text.split("\n").slice(0, maxLines).join("\n");
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? line + " " + word : word;
    if (!line || textWidth(ctx, candidate, font) <= width) line = candidate;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines).join("\n");
}

/**
 * O texto em português costuma ser mais comprido que o do jogo: se não couber em maxLines linhas na fonte normal,
 * vai na pequena (mais estreita), cortado nas linhas que couberem.
 */
export function fitText(ctx: SummaryContext, text: string, width: number, maxLines: number): { text: string; font: string } {
  if (text.includes("\n") || wrapText(ctx, text, width, maxLines + 1).split("\n").length <= maxLines) return { text: wrapText(ctx, text, width, maxLines), font: "normal" };
  return { text: wrapText(ctx, text, width, maxLines, "small"), font: "small" };
}

export interface PrintOptions {
  palette: Rgb[];
  /** Cores {fundo, texto, sombra}; o fundo é sempre TEXT_COLOR_TRANSPARENT (FillWindowPixelBuffer(0)). */
  colors: readonly [number, number, number];
  font?: string;
  lineSpacing?: number;
}

/** AddTextPrinterParameterized3/4 numa janela: x/y relativos a ela, o que passa da borda é cortado. */
export function print(window: TextWindow, ctx: SummaryContext, text: string, x: number, y: number, options: PrintOptions): { width: number; height: number } {
  const { palette, colors } = options;
  return drawText(window.pixels, tokens(ctx, text), {
    fonts: ctx.fonts.faces,
    font: options.font ?? "normal",
    x,
    y,
    lineSpacing: options.lineSpacing ?? 0,
    colors: { fg: palette[colors[1]]!, shadow: palette[colors[2]]!, bg: null },
    clip: { x: 0, y: 0, width: window.pixels.width, height: window.pixels.height },
  });
}

/** BlitBitmapToWindow / BlitMenuInfoIcon: imagem pronta dentro da janela. */
export function blitToWindow(window: TextWindow, image: RgbaImage, x: number, y: number): void {
  blit(window.pixels, image, x, y);
}

/** Quadro n de uma folha (quadros empilhados ou lado a lado). */
export async function sheetFrame(ctx: SummaryContext, sheet: SummarySheetRef, frame: number): Promise<RgbaImage> {
  const image = await ctx.assets.battle.image(sheet.file);
  const vertical = sheet.direction === "vertical";
  return cropImage(image, vertical ? 0 : frame * sheet.frameWidth, vertical ? frame * sheet.frameHeight : 0, sheet.frameWidth, sheet.frameHeight);
}

export function image(ctx: SummaryContext, file: string): Promise<RgbaImage> {
  return ctx.assets.battle.image(file);
}

/** ConvertIntToDecimalStringN com STR_CONV_MODE_LEADING_ZEROS. */
export function leadingZeros(value: number, digits: number): string {
  return String(clampInt(value, 0, 10 ** digits - 1)).padStart(digits, "0");
}

/** ConvertIntToDecimalStringN com STR_CONV_MODE_LEFT_ALIGN. */
export function leftAlign(value: number, digits: number): string {
  return String(clampInt(value, 0, 10 ** digits - 1));
}

export function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(Number.isFinite(value) ? value : 0)));
}

const SPECIES_NIDORAN_F = 29;
const SPECIES_NIDORAN_M = 32;

/** BufferMonInfo / PrintGenderSymbol: sem símbolo para os Nidoran com o nome da espécie (ou sem gênero). */
export function genderSymbol(mon: SummaryMon): "♂" | "♀" | "" {
  if (!mon.gender || mon.gender === "genderless") return "";
  const nidoran = mon.species === SPECIES_NIDORAN_F || mon.species === SPECIES_NIDORAN_M;
  if (nidoran && (mon.nickname ?? mon.speciesName) === mon.speciesName) return "";
  return mon.gender === "female" ? "♀" : "♂";
}

/** AILMENT_* (PSN, PRZ, SLP, FRZ, BRN, PKRS, FNT) = quadro da folha + 1; 0 = nenhum. */
export function ailment(mon: SummaryMon, withPokerus: boolean): number {
  if (mon.hp <= 0) return 7;
  switch (mon.status) {
    case "poison":
    case "toxic":
      return 1;
    case "paralysis":
      return 2;
    case "sleep":
      return 3;
    case "freeze":
      return 4;
    case "burn":
      return 5;
  }
  return withPokerus && mon.pokerus === "infected" ? 6 : 0;
}

export function memoOrigin(mon: SummaryMon): SummaryMemoOrigin {
  return mon.origin ?? (mon.metLevel === 0 ? "hatched" : "met");
}

/** A entrada do memo (PokeSum_PrintTrainerMemo_Mon e BufferMonTrainerMemo): metLevel 0 vira 5 (EGG_HATCH_LEVEL). */
export function memoInput(mon: SummaryMon): SummaryMemoInput {
  return { nature: mon.nature, level: mon.metLevel || 5, location: mon.metLocation ?? null, origin: memoOrigin(mon), ...(mon.notHeldByOt ? { notHeldByOt: true } : {}) };
}

/** Sprite de frente (64x64) do repositório de sprites, já na versão do jogo. */
export async function monPic(ctx: SummaryContext): Promise<RgbaImage | undefined> {
  const { sprites, mon } = ctx;
  const pokemon = sprites.getPokemon(mon.species);
  if (!pokemon) return undefined;
  const form = sprites.findForm(pokemon, mon.form) ?? sprites.findForm(pokemon);
  if (!form) return undefined;
  const gender = mon.gender ?? "genderless";
  const resolved = sprites.resolve({ pokemon, form }, { facing: "front", shiny: !!mon.shiny, gender, animated: false, versionGroup: ctx.input.versionGroup });
  return resolved ? image(ctx, spindaPic(resolved.path, mon, "front")) : undefined;
}

/** gMonFrontPic_Egg (tools/scraper/egg). */
export const EGG_PIC = "assets/egg/front.png";

/** Ícone 32x32 (quadro 0) do Pokémon. */
export async function monIcon(ctx: SummaryContext): Promise<RgbaImage | undefined> {
  const { sprites, mon } = ctx;
  const pokemon = sprites.getPokemon(mon.species);
  if (!pokemon) return undefined;
  const form = sprites.findForm(pokemon, mon.form) ?? sprites.findForm(pokemon);
  const path = form ? sprites.iconPath({ pokemon, form }) : undefined;
  if (!path) return undefined;
  try {
    return cropImage(await image(ctx, path), 0, 0, 32, 32);
  } catch {
    return undefined;
  }
}

/** gBallSpriteTemplates: quadro 0 (16x16) da bola de captura. */
export async function ballImage(ctx: SummaryContext): Promise<RgbaImage> {
  const balls = ctx.assets.battle.set(ctx.input.versionGroup).balls;
  const sheet = balls[ctx.mon.ball ?? "poke-ball"] ?? balls["poke-ball"]!;
  return cropImage(await image(ctx, sheet.file), 0, 0, sheet.frameWidth, sheet.frameHeight);
}

/** IsMonSpriteNotFlipped: as espécies sem gSpeciesInfo[].noFlip aparecem espelhadas no resumo. */
export function monFlipped(ctx: SummaryContext): boolean {
  return !ctx.assets.manifest.noFlip[ctx.input.versionGroup].includes(ctx.mon.species);
}
