import type { Gender } from "../../domain/personality.js";
import type { MajorStatus } from "../../domain/pokemon/types.js";
import type { BattleRenderVersionGroup, LoadedFonts } from "../battle-render/assets.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { rightAlign } from "../battle-render/healthbox.js";
import { blit, cloneImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { barFilledPixels, hpBarColor } from "../battle-render/layout.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { PartyAssets, type PartyAssetSetRef, type PartySlotState } from "./assets.js";
import { PARTY_TEXT } from "./labels.js";
import { PARTY_LAYOUT, PARTY_SIZE, STATUS_FRAMES, iconOffset, type PartyLayout, type PartyWindow } from "./layout.js";

export interface PartyScreenMon {
  species: number;
  // apelido ou nome da espécie
  name: string;
  level: number;
  gender: Gender;
  hp: number;
  maxHp: number;
  status: MajorStatus | null;
  // id do item segurado (ex.: "oran-berry"); cartas ("*-mail") usam o ícone de carta
  heldItem?: string | null;
  // ícone 32x32 do Pokémon (quadro 0; folhas 32x64 do jogo também servem)
  icon?: string;
  // ovo: só o nome, na caixa sem a barra de HP (DisplayPartyPokemonData com MON_DATA_IS_EGG)
  egg?: boolean;
  // DisplayPartyPokemonDescriptionData: no lugar do HP, o texto do tutor e dos itens (APTO!, NÃO APTO!, Sem uso.)
  description?: string;
}

// índice do slot (0..5) ou o botão CANCEL
export type PartyCursor = number | "cancel";

export interface PartyScreen {
  versionGroup: BattleRenderVersionGroup;
  party: PartyScreenMon[];
  cursor: PartyCursor;
  // padrão: "Escolha um POKéMON." (com cancel e um só Pokémon de pé, "...ou CANCELAR."); null = sem caixa de mensagem
  message?: string | null;
  // nomes em maiúsculas como no jogo (padrão true)
  gameCase?: boolean;
  // true = o botão CANCELAR do jogo; padrão sem ele, só o fundo listrado no lugar (como na troca obrigatória depois
  // de um desmaio), porque no Discord não há botão de cancelar
  cancel?: boolean;
}

export interface RenderPartyOptions {
  scale?: number;
  assets?: PartyAssets;
}

let defaultAssets: Promise<PartyAssets> | undefined;

export function loadDefaultPartyAssets(): Promise<PartyAssets> {
  defaultAssets ??= loadDefaultBattleAssets().then((battle) => PartyAssets.load(undefined, battle));
  defaultAssets.catch(() => (defaultAssets = undefined));
  return defaultAssets;
}

interface PartyContext {
  versionGroup: BattleRenderVersionGroup;
  set: PartyAssetSetRef;
  layout: PartyLayout;
  fonts: LoadedFonts;
  assets: PartyAssets;
}

const SPECIES_NIDORAN_F = 29;
const SPECIES_NIDORAN_M = 32;

// GetPartyBoxPaletteFlags: PARTY_PAL_SELECTED (cursor) e PARTY_PAL_FAINTED (HP 0).
export function partySlotState(mon: Pick<PartyScreenMon, "hp">, selected: boolean): PartySlotState {
  if (mon.hp <= 0) return selected ? "fainted-selected" : "fainted";
  return selected ? "selected" : "default";
}

function print(target: RgbaImage, ctx: PartyContext, window: PartyWindow, font: string, text: string, x: number, y: number, colors: { fg: Rgb; shadow: Rgb; bg?: Rgb | null }): void {
  drawText(target, encodeText(text, ctx.fonts.charmap), {
    fonts: ctx.fonts.faces,
    font,
    x: window.x + x,
    y: window.y + y,
    colors: { fg: colors.fg, shadow: colors.shadow, bg: colors.bg ?? null },
    clip: window,
  });
}

function width(ctx: PartyContext, font: string, text: string): number {
  return measureText(encodeText(text, ctx.fonts.charmap), ctx.fonts.faces, font);
}

async function frame(ctx: PartyContext, sheet: { file: string; frameWidth: number; frameHeight: number }, index: number): Promise<RgbaImage> {
  return cropImage(await ctx.assets.battle.image(sheet.file), 0, index * sheet.frameHeight, sheet.frameWidth, sheet.frameHeight);
}

// GetMonAilment: FNT com HP 0, senão o status maior (PKRS não é desenhado).
function ailmentFrame(mon: PartyScreenMon): number | undefined {
  if (mon.egg) return undefined;
  if (mon.hp <= 0) return STATUS_FRAMES.fainted;
  return mon.status ? STATUS_FRAMES[mon.status] : undefined;
}

function genderSymbol(mon: PartyScreenMon): "male" | "female" | undefined {
  // DisplayPartyPokemonGender: Nidoran sem apelido não mostra o símbolo
  if ((mon.species === SPECIES_NIDORAN_F || mon.species === SPECIES_NIDORAN_M) && /^nidoran/i.test(mon.name)) return undefined;
  return mon.gender === "genderless" ? undefined : mon.gender;
}

// DisplayPartyPokemonData: caixa (BlitBitmapToPartyWindow) + apelido, nível, gênero, HP/HP máx. e barra de HP.
async function drawSlot(target: RgbaImage, ctx: PartyContext, slot: number, mon: PartyScreenMon | undefined, selected: boolean, gameCase: boolean): Promise<void> {
  const window = ctx.layout.slots[slot]!;
  const column = slot === 0 ? "main" : "wide";
  if (!mon) {
    // DrawEmptySlot (não existe versão vazia do slot grande)
    if (column === "wide") blit(target, await ctx.assets.battle.image(ctx.set.slots.wideEmpty), window.x, window.y);
    return;
  }
  const state = partySlotState(mon, selected);
  const palette = ctx.set.slotPalettes[state];
  const noHp = mon.egg || mon.description !== undefined ? ctx.set.slots[column === "main" ? "mainNoHp" : "wideNoHp"]?.[selected ? "selected" : "default"] : undefined;
  blit(target, await ctx.assets.battle.image(noHp ?? ctx.set.slots[column][state]), window.x, window.y);
  const rects = ctx.layout.infoRects[slot === 0 ? "left" : "right"];
  // sFontColorTable[0]: {TRANSPARENT, LIGHT_GRAY (3), DARK_GRAY (2)}
  const colors = { fg: palette[3]!, shadow: palette[2]! };
  const name = gameCase ? mon.name.toUpperCase() : mon.name;
  print(target, ctx, window, "small", name, rects.nickname.x, rects.nickname.y, colors);
  // FONT_NORMAL_COPY_1 no FRLG e FONT_NORMAL no Emerald (a estreita, se passar dos 64 pixels), com as cores do apelido
  const descriptionFont = ctx.versionGroup === "firered-leafgreen" ? "normal-copy-1" : width(ctx, "normal", mon.description ?? "") <= 64 ? "normal" : "narrow";
  if (mon.description !== undefined) print(target, ctx, window, descriptionFont, mon.description, rects.description.x, rects.description.y, colors);
  if (mon.egg) return;
  if (ailmentFrame(mon) === undefined) print(target, ctx, window, "small", ctx.layout.levelPrefix + String(Math.max(1, Math.trunc(mon.level))), rects.level.x, rects.level.y, colors);
  const gender = genderSymbol(mon);
  if (gender) {
    // sFontColorTable[2]: TEXT_DYNAMIC_COLOR_2/3 = cores 11/12 trocadas por sGenderMalePalIds / sGenderFemalePalIds
    const [fg, shadow] = ctx.set.gender[gender];
    print(target, ctx, window, "small", gender === "male" ? "♂" : "♀", rects.gender.x, rects.gender.y, { fg, shadow });
  }
  if (mon.description !== undefined) return;
  const hp = Math.max(0, Math.min(Math.trunc(mon.hp), Math.trunc(mon.maxHp)));
  print(target, ctx, window, "small", rightAlign(hp, 3, ctx.versionGroup) + "/", rects.hp.x, rects.hp.y, colors);
  print(target, ctx, window, "small", "/" + rightAlign(mon.maxHp, 3, ctx.versionGroup), rects.maxHp.x, rects.maxHp.y, colors);

  // DisplayPartyPokemonHPBar: 1 linha na cor 10 + 2 na cor 9; o resto da barra com as cores 13 e 2.
  const bar = rects.hpBar;
  const filled = Math.min(bar.width, barFilledPixels(hp, mon.maxHp, bar.width / 8).total);
  const [main, light] = ctx.set.hpBar[hp >= mon.maxHp ? "green" : hpBarColor(filled)];
  const x = window.x + bar.x;
  const y = window.y + bar.y;
  fillRect(target, x, y, filled, 1, light);
  fillRect(target, x, y + 1, filled, 2, main);
  if (filled < bar.width) {
    fillRect(target, x + filled, y, bar.width - filled, 1, palette[13]!);
    fillRect(target, x + filled, y + 1, bar.width - filled, 2, palette[2]!);
  }
}

// DrawStdFrameWithCustomTileAndPalette: moldura 3x3 tiles em volta da janela, interior com a cor 1, FONT_NORMAL {2, 1, 3}.
async function drawMessage(target: RgbaImage, ctx: PartyContext, text: string): Promise<void> {
  const { window, textX, textY } = ctx.layout.message;
  const palette = ctx.set.messageBox.palette;
  const frameImage = await ctx.assets.battle.image(ctx.set.messageBox.frame);
  const tile = (index: number, x: number, y: number) => blit(target, frameImage, x, y, { sx: (index % 3) * 8, sy: Math.floor(index / 3) * 8, width: 8, height: 8 });
  const right = window.x + window.width;
  const bottom = window.y + window.height;
  tile(0, window.x - 8, window.y - 8);
  tile(2, right, window.y - 8);
  tile(6, window.x - 8, bottom);
  tile(8, right, bottom);
  for (let x = window.x; x < right; x += 8) {
    tile(1, x, window.y - 8);
    tile(7, x, bottom);
  }
  for (let y = window.y; y < bottom; y += 8) {
    tile(3, window.x - 8, y);
    tile(5, right, y);
  }
  fillRect(target, window.x, window.y, window.width, window.height, palette[1]!);
  print(target, ctx, window, "normal", text, textX, textY, { fg: palette[2]!, shadow: palette[3]!, bg: palette[1]! });
}

function defaultMessage(screen: PartyScreen): string {
  const text = PARTY_TEXT[screen.versionGroup];
  // ShouldUseChooseMonText: mais de um Pokémon de pé
  const alive = screen.party.filter((mon) => mon.hp > 0).length;
  return alive > 1 || !screen.cancel ? text.chooseMon : text.chooseMonOrCancel;
}

export async function composePartyScreen(screen: PartyScreen, options: RenderPartyOptions = {}): Promise<RgbaImage> {
  const assets = options.assets ?? (await loadDefaultPartyAssets());
  const ctx: PartyContext = {
    versionGroup: screen.versionGroup,
    set: assets.set(screen.versionGroup),
    layout: PARTY_LAYOUT[screen.versionGroup],
    fonts: await assets.battle.fontSet(screen.versionGroup),
    assets,
  };
  const { set, layout } = ctx;
  const party = screen.party.slice(0, PARTY_SIZE);
  const withCancel = screen.cancel === true;
  const cancelSelected = withCancel && (screen.cursor === "cancel" || party.length === 0);
  const cursor = cancelSelected ? -1 : Math.max(0, Math.min(Math.trunc(Number(screen.cursor)) || 0, party.length - 1));
  const gameCase = screen.gameCase ?? true;
  const target = cloneImage(await assets.battle.image(set.background));

  // BG1: botão CANCEL na paleta 2 quando selecionado; Poké Ball do botão (prioridade 2) fica abaixo das janelas do BG0.
  if (cancelSelected) blit(target, await assets.battle.image(set.cancelSelected.file), set.cancelSelected.x, set.cancelSelected.y);
  const ballClosed = await frame(ctx, set.pokeball, 0);
  const ballOpen = await frame(ctx, set.pokeball, 1);
  const half = set.pokeball.frameWidth / 2;
  const { x: cancelLeft, y: cancelTop } = set.cancelSelected;
  // sem CANCELAR: o fundo listrado (período de 2 linhas) das 16 linhas de cima cobre o botão
  if (withCancel) blit(target, cancelSelected ? ballOpen : ballClosed, layout.cancel.ball.x - half, layout.cancel.ball.y - half);
  else blit(target, cropImage(target, cancelLeft, cancelTop - 16, target.width - cancelLeft, 16), cancelLeft, cancelTop);

  // BG0: janelas dos slots e do botão CANCEL.
  for (let slot = 0; slot < PARTY_SIZE; slot++) await drawSlot(target, ctx, slot, party[slot], slot === cursor, gameCase);
  if (withCancel) {
    const cancelText = PARTY_TEXT[screen.versionGroup].cancel;
    const cancelPalette = set.slotPalettes.default;
    const cancelWidth = width(ctx, "small", cancelText);
    const cancelX = Math.max(0, Math.min(layout.cancel.offset + Math.floor(Math.max(0, layout.cancel.centerWidth - cancelWidth) / 2), layout.cancel.maxRight - cancelWidth));
    print(target, ctx, layout.cancel.window, "small", cancelText, cancelX, layout.cancel.textY, { fg: cancelPalette[3]!, shadow: cancelPalette[2]! });
  }

  // Sprites (prioridade 1): Poké Ball (subprioridade 8), ícone (4), item segurado e status (0).
  for (let slot = 0; slot < party.length; slot++) {
    const { ball } = layout.sprites[slot]!;
    blit(target, slot === cursor ? ballOpen : ballClosed, ball.x - half, ball.y - half);
  }
  for (const [slot, mon] of party.entries()) {
    if (!mon.icon) continue;
    const { icon } = layout.sprites[slot]!;
    const offset = iconOffset(slot, slot === cursor);
    const image = cropImage(await assets.battle.image(mon.icon), 0, 0, 32, 32);
    blit(target, image, icon.x - 16 + offset.x, icon.y - 16 + offset.y);
  }
  for (const [slot, mon] of party.entries()) {
    const sprites = layout.sprites[slot]!;
    if (mon.heldItem) {
      const file = mon.heldItem.endsWith("-mail") ? set.heldItem.mail : set.heldItem.item;
      blit(target, await assets.battle.image(file), sprites.item.x - 4, sprites.item.y - 4);
    }
    const ailment = ailmentFrame(mon);
    if (ailment !== undefined) {
      const icon = await frame(ctx, set.statusIcons, ailment);
      blit(target, icon, sprites.status.x - set.statusIcons.frameWidth / 2, sprites.status.y - set.statusIcons.frameHeight / 2);
    }
  }

  // BG2 (prioridade 0): caixa de mensagem por cima de tudo.
  const message = screen.message === undefined ? defaultMessage(screen) : screen.message;
  if (message) await drawMessage(target, ctx, message);
  return target;
}

// PNG da tela de Pokémon (240x160 ampliado com vizinho mais próximo; escala padrão 3 = 720x480).
export async function renderPartyScreen(screen: PartyScreen, options: RenderPartyOptions = {}): Promise<Buffer> {
  return encodePng(await composePartyScreen(screen, options), options.scale ?? 3);
}
