import type { Gender } from "../../domain/personality.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import type { BattleAssets, BattleRenderVersionGroup, LoadedFonts } from "../battle-render/assets.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, cloneImage, cropImage, encodePng, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { hoennManifest } from "../hoenn-render/kit.js";

/** Um Pokémon na tela de troca (o ícone da equipe, nível, gênero, item e golpes). */
export interface TradeMon {
  species: number;
  name: string;
  level: number;
  gender: Gender;
  /** ícone 32x32 (folha 32x64 do jogo; usa o quadro 0) */
  icon?: string;
  heldItem?: string | null;
  moves: string[];
}

export interface TradeSideScreen {
  name: string;
  party: TradeMon[];
  /** Pokémon escolhido: o lado vira a caixa com os golpes dele (DrawSelectedMonScreen). */
  selected?: number;
}

export interface TradeScreen {
  versionGroup?: BattleRenderVersionGroup;
  sides: [TradeSideScreen, TradeSideScreen];
  /** Texto da linha de baixo ("Escolha um POKéMON.", "Confirmar esta troca?"). */
  message: string;
}

export const TRADE_TEXT = { chooseMon: "Escolha um POKéMON.", confirm: "Confirmar esta troca?" } as const;

// bottom.png: as bordas de baixo das caixas ficam nas 8 primeiras linhas; o botão CANCEL do jogo (tiles 24-29 das linhas
// 18-19 do gTradeMenu_Tilemap) fica abaixo delas e não entra: no Discord quem desiste aperta o botão da mensagem
export const TRADE_BOTTOM = { y: 136, height: 8 } as const;

const filesOf = (dir: string, party: string) => ({
  base: dir + "base.png",
  bottom: dir + "bottom.png",
  partyBox: dir + "party-box.png",
  movesBox: dir + "moves-box.png",
  monBox: dir + "mon-box.png",
  digits: dir + "digits.png",
  gender: dir + "gender.png",
  heldItem: party + "held-item.png",
  heldMail: party + "held-mail.png",
});

// sTradeMonSpriteCoords, sTradeMonLevelCoords, sTradeMonBoxCoords e as janelas 2-13 de sWindowTemplates (em tiles), por lado
const COLUMNS = [
  [1, 8],
  [16, 23],
] as const;
const ROWS = [5, 10, 15] as const;
const LEVEL = [
  [5, 12],
  [20, 27],
] as const;
const NAME_WINDOWS = [
  [0, 7],
  [15, 22],
] as const;
// sSelectedMonLevelGenderCoords e as janelas 14-17 (apelido e golpes do escolhido)
const SELECTED_BOX = [4, 19] as const;
const SELECTED_NAME = [2, 17] as const;
const SELECTED_MOVES = [3, 18] as const;
// sPlayerNameCoords[1]: o nome fica centrado em 56 px a partir daqui (sprites de 32x16 com centro em y = 9)
const PLAYER_NAME_X = [32, 152] as const;

// sTextColor_PartyMonNickname {TRANSPARENT, WHITE, DARK_GRAY} e os textos em sprite (text.gbapal)
const WHITE: Rgb = [255, 255, 255];
const DARK_GRAY: Rgb = [98, 98, 98];
const SPRITE_SHADOW: Rgb = [74, 74, 74];

const SCREEN_WIDTH = 240;

/** O que muda entre os jogos: a arte, a fonte (o Emerald só tem a FONT_NORMAL) e a linha e a sombra dos textos em sprite. */
interface TradeStyle {
  files: ReturnType<typeof filesOf>;
  font: string;
  nameY: number;
  shadow: Rgb;
}

const styleOf = (versionGroup: BattleRenderVersionGroup): TradeStyle =>
  versionGroup === "emerald"
    ? { files: filesOf("assets/hoenn/trade/", "assets/party/emerald/"), font: "normal", nameY: 3, shadow: hoennManifest<{ text: { shadow: Rgb } }>("trade").text.shadow }
    : { files: filesOf("assets/trade/", "assets/party/firered-leafgreen/"), font: "normal-copy-1", nameY: 2, shadow: SPRITE_SHADOW };

interface Ctx {
  assets: BattleAssets;
  fonts: LoadedFonts;
  target: RgbaImage;
  style: TradeStyle;
}

function width(ctx: Ctx, font: string, text: string): number {
  return measureText(encodeText(text, ctx.fonts.charmap), ctx.fonts.faces, font);
}

function print(ctx: Ctx, font: string, text: string, x: number, y: number, colors: { fg: Rgb; shadow: Rgb }, clip?: { x: number; y: number; width: number; height: number }): void {
  drawText(ctx.target, encodeText(text, ctx.fonts.charmap), { fonts: ctx.fonts.faces, font, x, y, colors: { ...colors, bg: null }, ...(clip ? { clip } : {}) });
}

/** Corta o texto até caber na largura (nomes do Discord podem ser longos). */
function fit(ctx: Ctx, font: string, text: string, max: number): string {
  let out = text;
  while (out.length > 1 && width(ctx, font, out) > max) out = out.slice(0, -1);
  return out;
}

async function image(ctx: Ctx, file: string): Promise<RgbaImage> {
  return ctx.assets.image(file);
}

/** PrintLevelAndGender: caixinha 6x3, dezena e unidade do nível em tiles e o símbolo de gênero em cima. */
async function levelAndGender(ctx: Ctx, mon: TradeMon, x: number, y: number, boxX: number, boxY: number): Promise<void> {
  blit(ctx.target, await image(ctx, ctx.style.files.monBox), boxX * 8, boxY * 8);
  const digits = await image(ctx, ctx.style.files.digits);
  const tens = Math.floor(mon.level / 10);
  if (tens) blit(ctx.target, cropImage(digits, Math.min(tens, 10) * 8, 0, 8, 8), x * 8, y * 8);
  blit(ctx.target, cropImage(digits, (mon.level % 10) * 8, 8, 8, 8), (x + 1) * 8, y * 8);
  // NameHasGenderSymbol: Nidoran sem apelido já tem o símbolo no nome
  if (mon.gender !== "genderless" && !/[♂♀]/.test(mon.name)) blit(ctx.target, cropImage(await image(ctx, ctx.style.files.gender), mon.gender === "male" ? 0 : 8, 0, 8, 8), (x + 1) * 8, (y - 1) * 8);
}

async function icon(ctx: Ctx, mon: TradeMon, centerX: number, centerY: number): Promise<void> {
  if (mon.icon) blit(ctx.target, cropImage(await image(ctx, mon.icon), 0, 0, 32, 32), centerX - 16, centerY - 16);
  // CreateHeldItemSpriteForTrade: sprite 8x8 preso ao ícone, deslocado (4, 10)
  if (mon.heldItem) blit(ctx.target, await image(ctx, mon.heldItem.endsWith("-mail") ? ctx.style.files.heldMail : ctx.style.files.heldItem), centerX, centerY + 6);
}

async function drawParty(ctx: Ctx, side: 0 | 1, party: TradeMon[]): Promise<void> {
  blit(ctx.target, await image(ctx, ctx.style.files.partyBox), side * 120, 0);
  for (const [index, mon] of party.slice(0, 6).entries()) {
    const column = (index % 2) as 0 | 1;
    const row = ROWS[Math.floor(index / 2) as 0 | 1 | 2];
    const col = COLUMNS[side][column];
    await levelAndGender(ctx, mon, LEVEL[side][column], row - 1, col, row - 2);
    await icon(ctx, mon, col * 8 + 14, row * 8 - 12);
    // PrintPartyMonNickname: FONT_SMALL centrado em 64 px, y = 4
    const name = mon.name.toUpperCase();
    const window = { x: NAME_WINDOWS[side][column] * 8, y: row * 8, width: 64, height: 16 };
    print(ctx, "small", name, window.x + Math.floor((64 - width(ctx, "small", name)) / 2), window.y + 4, { fg: WHITE, shadow: DARK_GRAY }, window);
  }
}

/** DrawSelectedMonScreen: a caixa dos golpes com o escolhido no centro, nível, gênero, apelido e golpes. */
async function drawSelected(ctx: Ctx, side: 0 | 1, mon: TradeMon): Promise<void> {
  blit(ctx.target, await image(ctx, ctx.style.files.movesBox), side * 120, 0);
  const box = SELECTED_BOX[side];
  await levelAndGender(ctx, mon, box + 4, 4, box, 3);
  await icon(ctx, mon, Math.floor((COLUMNS[side][0] + COLUMNS[side][1]) / 2) * 8 + 14, ROWS[0] * 8 - 12);
  const name = mon.name.toUpperCase();
  const nameWindow = { x: SELECTED_NAME[side] * 8, y: 5 * 8, width: 14 * 8, height: 16 };
  print(ctx, "small", name, nameWindow.x + Math.floor((80 - width(ctx, "small", name)) / 2), nameWindow.y + 4, { fg: WHITE, shadow: DARK_GRAY }, nameWindow);
  const movesWindow = { x: SELECTED_MOVES[side] * 8, y: 8 * 8, width: 11 * 8, height: 8 * 8 };
  const face = ctx.fonts.faces[ctx.style.font]!;
  mon.moves.slice(0, 4).forEach((move, line) => {
    const text = move.toUpperCase();
    // os nomes em português passam da caixa na FONT_NORMAL do Emerald
    const font = ctx.style.font === "normal" && width(ctx, "normal", text) > movesWindow.width ? "narrow" : ctx.style.font;
    print(ctx, font, text, movesWindow.x, movesWindow.y + line * face.maxLetterHeight, { fg: WHITE, shadow: DARK_GRAY }, movesWindow);
  });
}

export async function composeTradeScreen(screen: TradeScreen, assets?: BattleAssets): Promise<RgbaImage> {
  const battle = assets ?? (await loadDefaultBattleAssets());
  const versionGroup = screen.versionGroup ?? "firered-leafgreen";
  const style = styleOf(versionGroup);
  const ctx: Ctx = { assets: battle, fonts: await battle.fontSet(versionGroup), target: cloneImage(await battle.image(style.files.base)), style };
  blit(ctx.target, cropImage(await image(ctx, style.files.bottom), 0, 0, SCREEN_WIDTH, TRADE_BOTTOM.height), 0, TRADE_BOTTOM.y);
  for (const side of [0, 1] as const) {
    const view = screen.sides[side];
    const selected = view.selected === undefined ? undefined : view.party[view.selected];
    if (selected) await drawSelected(ctx, side, selected);
    else await drawParty(ctx, side, view.party);
    // nomes dos treinadores nas abas (centrados em 56 px)
    const name = fit(ctx, style.font, view.name, 56);
    print(ctx, style.font, name, PLAYER_NAME_X[side] + Math.floor((56 - width(ctx, style.font, name)) / 2), style.nameY, { fg: WHITE, shadow: style.shadow });
  }
  // linha de baixo: só o texto da escolha (sprite em x 24, y 150), sem o CANCEL do botão laranja
  print(ctx, style.font, screen.message, 8, 143, { fg: WHITE, shadow: style.shadow });
  if (ctx.target.width !== SCREEN_WIDTH) throw new Error("Tela de troca com largura errada");
  return ctx.target;
}

/** PNG da tela de troca (240x160, ampliado 3x como a tela de equipe). */
export async function renderTradeScreen(screen: TradeScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeTradeScreen(screen), scale);
}
