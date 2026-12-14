import type { MajorStatus } from "../../domain/pokemon/types.js";
import type { Gender } from "../../domain/personality.js";
import type { BattleAssetSetRef, BattleAssets, BattleRenderVersionGroup, DoublesHealthboxPosition, LoadedFonts } from "./assets.js";
import { drawText, encodeText } from "./font.js";
import { blit, cloneImage, createImage, fillRect, type RgbaImage } from "./image.js";
import { HEALTHBOX, RIGHT_ALIGN_PAD, barFilledPixels, hpBarColor } from "./layout.js";

export interface HealthboxMon {
  species: number;
  name: string;
  level: number;
  gender: Gender;
  hp: number;
  maxHp: number;
  status: MajorStatus | null;
}

export interface ExpProgress {
  // experiência total, experiência do início do nível atual e do próximo nível
  current: number;
  levelStart: number;
  nextLevel: number;
}

export interface RenderContext {
  assets: BattleAssets;
  versionGroup: BattleRenderVersionGroup;
  set: BattleAssetSetRef;
  fonts: LoadedFonts;
}

type Span = { readonly from: number; readonly width: number; readonly x: number; readonly y: number };
type Point = { readonly x: number; readonly y: number };
type StatusIcon = "psn" | "par" | "slp" | "frz" | "brn";

const STATUS_ICON: Record<MajorStatus, StatusIcon> = {
  sleep: "slp",
  poison: "psn",
  toxic: "psn",
  burn: "brn",
  freeze: "frz",
  paralysis: "par",
};

const SPECIES_NIDORAN_F = 29;
const SPECIES_NIDORAN_M = 32;

export function rightAlign(value: number, digits: number, versionGroup: BattleRenderVersionGroup): string {
  const text = String(Math.max(0, Math.trunc(value))).slice(-digits);
  return RIGHT_ALIGN_PAD[versionGroup].repeat(digits - text.length) + text;
}

// AddTextPrinterAndCreateWindowOnHealthbox: janela 64x16 preenchida com a cor 2, FONT_SMALL, cores {2, 1, 3}.
function healthboxWindow(ctx: RenderContext, text: string, x: number, y: number): RgbaImage {
  const palette = ctx.set.palettes.healthbox;
  const window = createImage(64, 16);
  fillRect(window, 0, 0, 64, 16, palette[2]!);
  drawText(window, encodeText(text, ctx.fonts.charmap), {
    fonts: ctx.fonts.faces,
    font: "small",
    x,
    y,
    colors: { fg: palette[1]!, bg: palette[2]!, shadow: palette[3]! },
    // TEXT_DYNAMIC_COLOR_2 (0xB) para ♂ e TEXT_DYNAMIC_COLOR_1 (0xA) para ♀
    namedColors: { male: palette[11]!, female: palette[10]! },
    clip: { x: 0, y: 0, width: 64, height: 16 },
  });
  return window;
}

// TextIntoHealthboxObject copia as linhas 5..15 da janela (pula as 5 primeiras do tile de cima);
// HpTextIntoHealthboxObject (Emerald) copia só o tile de baixo (linhas 8..15).
function blitSpan(box: RgbaImage, window: RgbaImage, span: Span, firstRow: number): void {
  blit(box, window, span.x - span.from, span.y, {
    sx: 0,
    sy: 0,
    width: window.width,
    height: window.height,
    clip: { x: span.x, y: span.y + firstRow, width: span.width, height: 16 - firstRow },
  });
}

function copySpans(box: RgbaImage, window: RgbaImage, spans: readonly Span[], firstRow: 5 | 8): void {
  for (const span of spans) blitSpan(box, window, span, firstRow);
}

function nicknameText(mon: HealthboxMon): string {
  const plainNidoran = (mon.species === SPECIES_NIDORAN_F || mon.species === SPECIES_NIDORAN_M) && /^nidoran/i.test(mon.name);
  if (plainNidoran || mon.gender === "genderless") return mon.name;
  return mon.gender === "male" ? mon.name + "{COLOR male}♂" : mon.name + "{COLOR female}♀";
}

async function tileStrip(ctx: RenderContext, file: string, tile: number): Promise<RgbaImage> {
  const strip = await ctx.assets.image(file);
  const out = createImage(8, 8);
  blit(out, strip, -tile * 8, 0);
  return out;
}

// statusOverLabel: UpdateStatusIconInHealthbox com IsDoubleBattle() ou oponente troca os tiles "HP" da barra.
async function drawHpBar(ctx: RenderContext, box: RgbaImage, layout: { hpLabel: Point; hpBar: Point }, mon: HealthboxMon, statusOverLabel: boolean): Promise<void> {
  const { hpBar } = ctx.set;
  if (statusOverLabel && mon.status !== null) {
    // UpdateStatusIconInHealthbox: tile 0 transparente e tile 1 vira a borda esquerda
    blit(box, await ctx.assets.image(hpBar.leftBorder), layout.hpLabel.x + 8, layout.hpLabel.y);
  } else {
    blit(box, await ctx.assets.image(hpBar.label), layout.hpLabel.x, layout.hpLabel.y);
  }
  const { perTile, total } = barFilledPixels(mon.hp, mon.maxHp, hpBar.tiles);
  const strip = hpBar[hpBarColor(total)];
  for (const [i, pixels] of perTile.entries()) blit(box, await tileStrip(ctx, strip.file, pixels), layout.hpBar.x + i * 8, layout.hpBar.y);
}

async function drawStatus(ctx: RenderContext, box: RgbaImage, at: Point, icons: Record<StatusIcon, string>, status: MajorStatus | null): Promise<void> {
  if (!status) return;
  fillRect(box, at.x, at.y, 24, 8, null);
  blit(box, await ctx.assets.image(icons[STATUS_ICON[status]]), at.x, at.y);
}

export async function renderPlayerHealthbox(ctx: RenderContext, mon: HealthboxMon, exp?: ExpProgress): Promise<RgbaImage> {
  const box = cloneImage(await ctx.assets.image(ctx.set.healthbox.player.file));
  const layout = HEALTHBOX.player;
  const vg = ctx.versionGroup;
  copySpans(box, healthboxWindow(ctx, nicknameText(mon), 0, 3), layout.nick, 5);
  const level = String(Math.trunc(mon.level));
  copySpans(box, healthboxWindow(ctx, "{LV_2}" + level, 5 * (3 - level.length), 3), layout.level, 5);
  const hpRows = vg === "emerald" ? 8 : 5;
  copySpans(box, healthboxWindow(ctx, rightAlign(mon.hp, 3, vg) + "/", 4, 5), layout.hpCurrent, hpRows);
  copySpans(box, healthboxWindow(ctx, rightAlign(mon.maxHp, 3, vg), 0, 5), layout.hpMax, hpRows);
  await drawStatus(ctx, box, layout.status, ctx.set.status.player, mon.status);
  await drawHpBar(ctx, box, layout, mon, false);
  if (exp) {
    const { expBar } = ctx.set;
    const tiles = expBar.length;
    const range = Math.max(1, exp.nextLevel - exp.levelStart);
    const filled = mon.level >= 100 ? new Array<number>(tiles).fill(0) : barFilledPixels(exp.current - exp.levelStart, range, tiles).perTile;
    for (const [i, pixels] of filled.entries()) blit(box, await tileStrip(ctx, expBar.file, pixels), layout.expBar.x + i * 8, layout.expBar.y);
  }
  return box;
}

export async function renderOpponentHealthbox(ctx: RenderContext, mon: HealthboxMon, showCaughtBall: boolean): Promise<RgbaImage> {
  const box = cloneImage(await ctx.assets.image(ctx.set.healthbox.opponent.file));
  const layout = HEALTHBOX.opponent;
  copySpans(box, healthboxWindow(ctx, nicknameText(mon), 0, 3), layout.nick, 5);
  const level = String(Math.trunc(mon.level));
  copySpans(box, healthboxWindow(ctx, "{LV_2}" + level, 5 * (3 - level.length), 3), layout.level, 5);
  await drawStatus(ctx, box, layout.status, ctx.set.status.opponent, mon.status);
  await drawHpBar(ctx, box, layout, mon, true);
  // TryAddPokeballIconToHealthbox: só em batalha selvagem, espécie já capturada e sem status
  if (showCaughtBall && !mon.status) blit(box, await ctx.assets.image(ctx.set.ballCaught), layout.ballCaught.x, layout.ballCaught.y);
  return box;
}

// Healthbox de dupla (CreateBattlerHealthboxSprites, ramo IsDoubleBattle). Nome, gênero, nível, status e barra de HP.
// Os números de HP só aparecem quando o jogador aperta START na escolha de ação (SwapHpBarsWithHpText liga
// hpNumbersNoBars e UpdateHpTextInHealthboxInDoubles troca a barra pelo texto); no estado normal o jogo mostra
// só a barra, e a barra de EXP não existe na dupla (UpdateHealthboxAttribute: !isDoubles).
export async function renderDoublesHealthbox(ctx: RenderContext, mon: HealthboxMon, position: DoublesHealthboxPosition): Promise<RgbaImage> {
  const box = cloneImage(await ctx.assets.image(ctx.set.doubles.healthbox[position].file));
  const player = position === "player" || position === "player2";
  const layout = player ? HEALTHBOX.doublesPlayer : HEALTHBOX.opponent;
  copySpans(box, healthboxWindow(ctx, nicknameText(mon), 0, 3), layout.nick, 5);
  const level = String(Math.trunc(mon.level));
  copySpans(box, healthboxWindow(ctx, "{LV_2}" + level, 5 * (3 - level.length), 3), layout.level, 5);
  // GetStatusIconForBattlerId: BATTLER0/1 são os mesmos tiles da simples; BATTLER2/3 têm tiles e cor (12 + battler) próprios.
  const icons = position === "player2" || position === "opponent2" ? ctx.set.doubles.status[position] : ctx.set.status[player ? "player" : "opponent"];
  await drawStatus(ctx, box, layout.status, icons, mon.status);
  await drawHpBar(ctx, box, layout, mon, true);
  return box;
}
