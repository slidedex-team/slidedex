import type { Nature } from "../../domain/stats.js";
import type { PokemonType } from "../../domain/types.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { BattleAssets, trainerBackIdleFrame, trainerBackSheet, type BattleRenderVersionGroup } from "./assets.js";
import { drawMessageWindow, fadeToBlack } from "./dialogue.js";
import { drawText, encodeText, measureText, type FontFace } from "./font.js";
import { renderOpponentHealthbox, renderPlayerHealthbox, rightAlign, type ExpProgress, type HealthboxMon, type RenderContext } from "./healthbox.js";
import { blit, createImage, encodePng, fillRect, rotateImage, type Rgb, type RgbaImage } from "./image.js";
import { BATTLE_TEXT, typeLabel } from "./labels.js";
import {
  BALL_THROW,
  BATTLER_COORDS,
  MON_PIC_SIZE,
  MOVE_TYPE_NAME_FONT,
  SCREEN,
  TEXT_WINDOWS,
  TRAINER_BACK_CENTER,
  actionCursorPosition,
  moveCursorPosition,
  ppState,
  type TextWindow,
} from "./layout.js";
import { drawPartySummary, drawTrainerFront, placeFoeTrainers, type BallStatus, type SceneTrainer } from "./trainer.js";
import type { JudgmentPanel } from "../hoenn-render/referee.js";
import { spindaPic } from "../sprites/spinda.js";

export interface SceneMon extends HealthboxMon {
  form?: string;
  shiny: boolean;
  /** Personalidade do Spinda: as manchas do pic de frente (DrawSpindaSpots). */
  personality?: number;
  /** A natureza escolhe a variação da entrada de costas no Emerald (sBackAnimNatureModTable). */
  nature?: Nature;
  /** bola (item) em que veio, para a animação de saída */
  ball?: string;
  /** posição na equipe do treinador (EXP, troca) */
  partyIndex?: number;
  /** atrás do Substitute: no lugar dele aparece o boneco */
  substitute?: boolean;
  /** Fantasma da Pokémon Tower sem a Silph Scope: o pic do Fantasma no lugar do Pokémon */
  ghost?: boolean;
}

export interface ScenePlayerMon extends SceneMon {
  exp?: ExpProgress;
}

export interface SceneMove {
  name: string;
  type: PokemonType;
  pp: number;
  maxPp: number;
}

export type SceneTextbox =
  | { mode: "message"; text: string }
  | { mode: "action"; cursor?: number; name?: string }
  | { mode: "moves"; moves: SceneMove[]; cursor?: number }
  | { mode: "empty" };

export type BallState = "thrown" | "landed" | "shake-left" | "shake-right";

export interface SceneBall {
  item: string;
  state: BallState;
  // quadro do arco (0..34) quando state = "thrown"
  frame?: number;
}

/** Barra de Poké Balls da equipe (CreatePartyStatusSummarySprites), estados na ordem da equipe (até 6). */
export interface ScenePartyStatus {
  player?: BallStatus[] | null;
  foe?: BallStatus[] | null;
}

export interface BattleScene {
  versionGroup: BattleRenderVersionGroup;
  environment?: string;
  player?: ScenePlayerMon | null;
  foe?: SceneMon | null;
  // abertura: treinador de costas no lugar do Pokémon do jogador (id de trainerBacks: red, leaf, brendan, may...)
  playerTrainer?: string | null;
  /** Quanto o treinador de costas está fora do lugar, em pixels (Cmd_trainerslidein: ele entra pela esquerda). */
  playerTrainerX?: number;
  // batalha contra treinador: pic de frente no lugar do oponente (abertura, antes de mandar o Pokémon, ou derrotado)
  foeTrainer?: SceneTrainer | null;
  // bolas da equipe de cada lado (abertura "X quer batalhar!" e quando o treinador vai mandar o próximo)
  partyStatus?: ScenePartyStatus | null;
  wild?: boolean;
  foeCaught?: boolean;
  ball?: SceneBall | null;
  healthboxes?: { player?: boolean; foe?: boolean };
  textbox?: SceneTextbox;
  // nomes de Pokémon e golpes em maiúsculas como no jogo (padrão: true)
  gameCase?: boolean;
  /**
   * Voz do Poké Dude na Teachy TV (B_WIN_OAK_OLD_MAN): a tela escurece pela metade (BeginNormalPaletteFade 0 a 8) e a
   * mensagem aparece na moldura do campo; highlightPlayer deixa a healthbox do jogador acesa
   * (PokedudeAction_PrintMessageWithHealthboxPals).
   */
  voiceover?: { text: string; highlightPlayer?: boolean } | null;
  /** O árbitro da Battle Arena: a fala dele na caixa do campo e, no julgamento, o quadro das notas com a cena escurecida. */
  referee?: { text: string; judgment?: JudgmentPanel } | null;
}

export interface RenderBattleOptions {
  scale?: number;
  assets?: BattleAssets;
  sprites?: SpriteRepository;
}

let defaultAssets: Promise<BattleAssets> | undefined;
let defaultSprites: Promise<SpriteRepository> | undefined;

export function loadDefaultBattleAssets(): Promise<BattleAssets> {
  defaultAssets ??= BattleAssets.load();
  defaultAssets.catch(() => (defaultAssets = undefined));
  return defaultAssets;
}

export function loadDefaultSprites(): Promise<SpriteRepository> {
  defaultSprites ??= SpriteRepository.load();
  defaultSprites.catch(() => (defaultSprites = undefined));
  return defaultSprites;
}

export function displayName(name: string, gameCase: boolean): string {
  return gameCase ? name.toUpperCase() : name;
}

function windowPalette(ctx: RenderContext, window: TextWindow, ppColors?: [Rgb, Rgb]): readonly Rgb[] {
  const { palettes } = ctx.set;
  if (window.palette === "textbox") return palettes.textbox[0]!;
  if (window.palette === "pp" && ppColors) {
    const colors = [...palettes.menu];
    colors[12] = ppColors[0];
    colors[11] = ppColors[1];
    return colors;
  }
  return palettes.menu;
}

// BattlePutTextOnWindow: FillWindowPixelBuffer(fillValue) + AddTextPrinter com x/y/cores da janela.
function putTextOnWindow(target: RgbaImage, ctx: RenderContext, window: TextWindow, text: string, ppColors?: [Rgb, Rgb]): void {
  const palette = windowPalette(ctx, window, ppColors);
  fillRect(target, window.x, window.y, window.width, window.height, palette[window.fill]!);
  drawText(target, encodeText(text, ctx.fonts.charmap), {
    fonts: ctx.fonts.faces,
    font: window.font,
    x: window.x + window.textX,
    y: window.y + window.textY,
    lineSpacing: window.lineSpacing,
    colors: { fg: palette[window.fg]!, bg: palette[window.fill]!, shadow: palette[window.shadow]! },
    clip: { x: window.x, y: window.y, width: window.width + (window.overflow ?? 0), height: window.height },
  });
}

export function textWidth(fonts: Record<string, FontFace>, charmap: Record<string, number>, font: string, text: string): number {
  return measureText(encodeText(text, charmap), fonts, font);
}

/** Corta o nome no que cabe (o Discord aceita nomes que a janela do GBA não comporta). */
export function fitName(name: string, maxWidth: number, width: (text: string) => number): string {
  if (width(name) <= maxWidth) return name;
  let cut = name;
  while (cut.length > 1 && width(cut + "…") > maxWidth) cut = cut.slice(0, -1);
  return cut + "…";
}

// Quebra por palavras na largura da janela de mensagem; no máximo `maxLines` linhas.
export function wrapBattleText(text: string, fits: (line: string) => boolean, maxLines = 2): string {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/ +/)) {
      const candidate = line ? line + " " + word : word;
      if (!line || fits(candidate)) line = candidate;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1]!;
    while (last && !fits(last + "…")) last = last.slice(0, -1);
    kept[maxLines - 1] = last.trimEnd() + "…";
    return kept.join("\n");
  }
  return lines.join("\n");
}

// defaultName: Pokémon que escolhe ("O que X vai fazer?") quando o textbox de ação não traz name.
/** Tira do texto o que é só do Discord: negrito, menções e emojis personalizados. */
export function plainBattleText(text: string): string {
  return text.replace(/\*\*/g, "").replace(/<@!?\d+>/g, "").replace(/<a?:\w+:\d+>\s?/g, "").replace(/ {2,}/g, " ").trim();
}

export async function drawTextbox(target: RgbaImage, ctx: RenderContext, textbox: SceneTextbox, defaultName: string, gameCase: boolean): Promise<void> {
  const { set, fonts } = ctx;
  const windows = TEXT_WINDOWS[ctx.versionGroup];
  const y = set.textbox.y;
  if (textbox.mode === "message" || textbox.mode === "empty") {
    blit(target, await ctx.assets.image(set.textbox.message), 0, y);
    const window = windows.message;
    // a caixa do jogo só tem a fonte do GBA: emojis do Discord (<:p_1:123>) e menções não entram
    const text = textbox.mode === "message" ? plainBattleText(textbox.text) : "";
    const fits = (line: string) => textWidth(fonts.faces, fonts.charmap, window.font, line) <= window.width - window.textX;
    putTextOnWindow(target, ctx, window, wrapBattleText(text, fits));
    return;
  }
  if (textbox.mode === "action") {
    blit(target, await ctx.assets.image(set.textbox.action), 0, y);
    const name = displayName(textbox.name ?? defaultName, gameCase);
    putTextOnWindow(target, ctx, windows.actionPrompt, BATTLE_TEXT.actionPrompt(name));
    putTextOnWindow(target, ctx, windows.actionMenu, BATTLE_TEXT.actionMenu);
    const cursor = actionCursorPosition(Math.max(0, Math.min(3, textbox.cursor ?? 0)));
    blit(target, await ctx.assets.image(set.cursor), cursor.x, cursor.y);
    return;
  }
  blit(target, await ctx.assets.image(set.textbox.moves), 0, y);
  const moveWindows = [windows.move1, windows.move2, windows.move3, windows.move4];
  for (const [i, window] of moveWindows.entries()) {
    const move = textbox.moves[i];
    putTextOnWindow(target, ctx, window, move ? displayName(move.name, gameCase) : BATTLE_TEXT.noMove);
  }
  const index = Math.max(0, Math.min(textbox.moves.length - 1, textbox.cursor ?? 0));
  const selected = textbox.moves[index];
  if (selected) {
    const state = ppState(selected.pp, selected.maxPp);
    const pp = set.palettes.ppText;
    const ppColors: [Rgb, Rgb] = [pp[state * 2]!, pp[state * 2 + 1]!];
    putTextOnWindow(target, ctx, windows.pp, BATTLE_TEXT.pp, ppColors);
    putTextOnWindow(target, ctx, windows.ppRemaining, rightAlign(selected.pp, 2, ctx.versionGroup) + "/" + rightAlign(selected.maxPp, 2, ctx.versionGroup), ppColors);
    putTextOnWindow(target, ctx, windows.moveType, moveTypeText(ctx, windows.moveType, selected.type));
  }
  const cursor = moveCursorPosition(index);
  blit(target, await ctx.assets.image(set.cursor), cursor.x, cursor.y);
}

// "TIPO/" + troca de fonte para o nome do tipo, como MoveSelectionDisplayMoveType. Nomes em pt-BR mais longos
// que a janela de 64 px caem para a fonte menor e, se ainda não couberem, perdem o prefixo.
function moveTypeText(ctx: RenderContext, window: TextWindow, type: PokemonType): string {
  const { faces, charmap } = ctx.fonts;
  const label = typeLabel(type);
  const nameFont = MOVE_TYPE_NAME_FONT[ctx.versionGroup];
  const candidates = [
    BATTLE_TEXT.type + "{FONT " + nameFont + "}" + label,
    BATTLE_TEXT.type + label,
    "{FONT " + nameFont + "}" + label,
    label,
  ];
  const limit = window.width - window.textX;
  return candidates.find((text) => textWidth(faces, charmap, window.font, text) <= limit) ?? label;
}

function picKey(species: number, form: string | undefined): string[] {
  return form && form !== "default" ? [species + "-" + form, String(species)] : [species + "-default", String(species)];
}

export function coord(table: Record<string, number>, species: number, form: string | undefined): number {
  for (const key of picKey(species, form)) if (key in table) return table[key]!;
  return 0;
}

export async function monSprite(ctx: RenderContext, sprites: SpriteRepository, mon: SceneMon, facing: "front" | "back"): Promise<RgbaImage | undefined> {
  if (mon.ghost && facing === "front" && ctx.set.ghost) return ctx.assets.image(ctx.set.ghost);
  const pokemon = sprites.getPokemon(mon.species);
  if (!pokemon) return undefined;
  const form = sprites.findForm(pokemon, mon.form) ?? sprites.findForm(pokemon);
  if (!form) return undefined;
  const resolved = sprites.resolve({ pokemon, form }, { facing, shiny: mon.shiny, gender: mon.gender, animated: false, versionGroup: ctx.versionGroup });
  return resolved ? ctx.assets.image(spindaPic(resolved.path, mon, facing)) : undefined;
}

/**
 * Boneco do Substitute no lugar do Pokémon (BattleLoadSubstituteOrMonSpriteGfx): 64x64 centrado em x e em
 * y + 16 (oponente) ou y + 17 (jogador) das coordenadas do batalhador (GetSubstituteSpriteDefault_Y).
 */
export async function substituteDoll(ctx: RenderContext, facing: "front" | "back"): Promise<{ image: RgbaImage; dy: number } | undefined> {
  const file = ctx.set.substitute?.[facing];
  return file ? { image: await ctx.assets.image(file), dy: facing === "front" ? 16 : 17 } : undefined;
}

export async function sheetFrame(ctx: RenderContext, file: string, frameWidth: number, frameHeight: number, frame: number): Promise<RgbaImage> {
  const sheet = await ctx.assets.image(file);
  const out = createImage(frameWidth, frameHeight);
  blit(out, sheet, 0, -frame * frameHeight);
  return out;
}

// gSineTable: 256 passos por volta, amplitude em 1/256.
function gbaSin(angle: number, amplitude: number): number {
  return Math.trunc((Math.round(Math.sin(((angle & 0xff) * Math.PI * 2) / 256) * 256) * amplitude) / 256);
}

function ballCenter(ball: SceneBall): { x: number; y: number; angle: number } {
  const target = { x: BATTLER_COORDS.foe.x, y: BATTLER_COORDS.foe.y + BALL_THROW.targetYOffset };
  if (ball.state === "thrown") {
    const t = Math.max(0, Math.min(BALL_THROW.duration, ball.frame ?? Math.floor(BALL_THROW.duration / 2)));
    const x = BALL_THROW.start.x + Math.trunc(((target.x - BALL_THROW.start.x) * t) / BALL_THROW.duration);
    const linearY = BALL_THROW.start.y + Math.trunc(((target.y - BALL_THROW.start.y) * t) / BALL_THROW.duration);
    const phase = (Math.trunc(0x8000 / BALL_THROW.duration) * t) >> 8;
    return { x, y: linearY + gbaSin(phase, BALL_THROW.amplitude), angle: 0 };
  }
  const rest = { x: target.x, y: target.y + BALL_THROW.fall };
  if (ball.state === "shake-right") return { x: rest.x + BALL_THROW.wobbleOffset, y: rest.y, angle: -BALL_THROW.wobbleAngle };
  if (ball.state === "shake-left") return { x: rest.x - BALL_THROW.wobbleOffset, y: rest.y, angle: BALL_THROW.wobbleAngle };
  return { ...rest, angle: 0 };
}

export async function createRenderContext(assets: BattleAssets, versionGroup: BattleRenderVersionGroup): Promise<RenderContext> {
  return { assets, versionGroup, set: assets.set(versionGroup), fonts: await assets.fontSet(versionGroup) };
}

export async function composeBattleScene(scene: BattleScene, options: RenderBattleOptions = {}): Promise<RgbaImage> {
  const assets = options.assets ?? (await loadDefaultBattleAssets());
  const sprites = options.sprites ?? (await loadDefaultSprites());
  const ctx = await createRenderContext(assets, scene.versionGroup);
  const set = ctx.set;
  const gameCase = scene.gameCase ?? true;
  const screen = createImage(SCREEN.width, SCREEN.height);

  const background = set.backgrounds[scene.environment ?? "grass"] ?? set.backgrounds.grass!;
  blit(screen, await assets.image(background), 0, 0);

  const ballHidesFoe = scene.ball && scene.ball.state !== "thrown";
  const foeDoll = scene.foe?.substitute ? await substituteDoll(ctx, "front") : undefined;
  if (scene.foe && !ballHidesFoe && foeDoll) {
    blit(screen, foeDoll.image, BATTLER_COORDS.foe.x - MON_PIC_SIZE / 2, BATTLER_COORDS.foe.y + foeDoll.dy - MON_PIC_SIZE / 2);
  } else if (scene.foe && !ballHidesFoe) {
    const pic = await monSprite(ctx, sprites, scene.foe, "front");
    if (pic) {
      const { front, elevation } = set.picCoords;
      // GetGhostSpriteDefault_Y: o Fantasma fica na coordenada do batalhador, sem o deslocamento da espécie
      const y = scene.foe.ghost && set.ghost ? BATTLER_COORDS.foe.y : BATTLER_COORDS.foe.y + coord(front, scene.foe.species, scene.foe.form) - coord(elevation, scene.foe.species, scene.foe.form);
      blit(screen, pic, BATTLER_COORDS.foe.x - MON_PIC_SIZE / 2, y - MON_PIC_SIZE / 2);
    }
  }

  if (scene.foeTrainer) {
    for (const placed of placeFoeTrainers([scene.foeTrainer])) await drawTrainerFront(screen, ctx, placed.trainer.pic, placed.x);
  }

  if (scene.playerTrainer) {
    const sheet = trainerBackSheet(set, scene.playerTrainer);
    if (!sheet) throw new Error("Treinador de costas desconhecido: " + scene.playerTrainer);
    const frame = await sheetFrame(ctx, sheet.file, sheet.frameWidth, sheet.frameHeight, trainerBackIdleFrame(scene.versionGroup, scene.playerTrainer));
    blit(screen, frame, TRAINER_BACK_CENTER.x + (scene.playerTrainerX ?? 0) - sheet.frameWidth / 2, TRAINER_BACK_CENTER.y - sheet.frameHeight / 2);
  } else if (scene.player?.substitute && ctx.set.substitute) {
    const doll = (await substituteDoll(ctx, "back"))!;
    blit(screen, doll.image, BATTLER_COORDS.player.x - MON_PIC_SIZE / 2, BATTLER_COORDS.player.y + doll.dy - MON_PIC_SIZE / 2);
  } else if (scene.player) {
    const pic = await monSprite(ctx, sprites, scene.player, "back");
    if (pic) {
      const y = BATTLER_COORDS.player.y + coord(set.picCoords.back, scene.player.species, scene.player.form);
      blit(screen, pic, BATTLER_COORDS.player.x - MON_PIC_SIZE / 2, y - MON_PIC_SIZE / 2);
    }
  }

  if (scene.ball) {
    const sheet = set.balls[scene.ball.item] ?? set.balls["poke-ball"]!;
    let image = await sheetFrame(ctx, sheet.file, sheet.frameWidth, sheet.frameHeight, 0);
    const { x, y, angle } = ballCenter(scene.ball);
    if (angle) image = rotateImage(image, angle);
    blit(screen, image, x - image.width / 2, y - image.height / 2);
  }

  if (scene.partyStatus?.player) await drawPartySummary(screen, ctx, "player", scene.partyStatus.player);
  if (scene.partyStatus?.foe) await drawPartySummary(screen, ctx, "foe", scene.partyStatus.foe);

  const boxes = scene.healthboxes ?? {};
  if (scene.foe && (boxes.foe ?? true)) {
    const caught = (scene.wild ?? true) && !!scene.foeCaught;
    const box = await renderOpponentHealthbox(ctx, { ...scene.foe, name: displayName(scene.foe.name, gameCase) }, caught);
    blit(screen, box, set.healthbox.opponent.x, set.healthbox.opponent.y);
  }
  let playerBox: RgbaImage | undefined;
  if (scene.player && !scene.playerTrainer && (boxes.player ?? true)) {
    playerBox = await renderPlayerHealthbox(ctx, { ...scene.player, name: displayName(scene.player.name, gameCase) }, scene.player.exp);
    blit(screen, playerBox, set.healthbox.player.x, set.healthbox.player.y);
  }

  await drawTextbox(screen, ctx, scene.textbox ?? { mode: "empty" }, scene.player?.name ?? "", gameCase);
  if (scene.referee) {
    const { drawJudgment, drawReferee } = await import("../hoenn-render/referee.js");
    if (scene.referee.judgment) {
      fadeToBlack(screen, 8);
      const { names, ...judgment } = scene.referee.judgment;
      await drawJudgment(screen, { ...judgment, names: [displayName(names[0], gameCase), displayName(names[1], gameCase)] });
    }
    await drawReferee(screen, plainBattleText(scene.referee.text));
  }
  if (scene.voiceover) {
    fadeToBlack(screen, 8);
    if (scene.voiceover.highlightPlayer && playerBox) blit(screen, playerBox, set.healthbox.player.x, set.healthbox.player.y);
    await drawMessageWindow(screen, assets, ctx.fonts, scene.voiceover.text);
  }
  return screen;
}

// PNG da cena (240x160 ampliado com vizinho mais próximo; escala padrão 3 = 720x480).
export async function renderBattleScene(scene: BattleScene, options: RenderBattleOptions = {}): Promise<Buffer> {
  return encodePng(await composeBattleScene(scene, options), options.scale ?? 3);
}
