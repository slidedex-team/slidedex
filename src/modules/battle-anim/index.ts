/**
 * Animações de batalha Gen 3 (FRLG/Emerald) renderizadas como GIF. O bytecode de data/battle_anim_scripts.s e o
 * código de src/battle_anim*.c dos decomps rodam numa máquina GBA emulada (runtime/machine.ts) sobre a cena do
 * renderer estático (src/modules/battle-render): cenário e caixa de texto viram BG3/BG0, Pokémon viram sprites
 * reais (paleta própria em OBJ_PLTT_ID(battler)) e healthboxes viram sprites de prioridade 1.
 *
 * Fallback: se o golpe não tiver script ou usar algo que o runtime não implementa, a animação vira o piscar de
 * dano do alvo (battle_controller_*.c DoHitAnimBlinkSpriteEffect: alterna invisible a cada 4 quadros por 32).
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { NATURES } from "../../domain/stats.js";
import { paths } from "../../shared/paths.js";
import { trainerBackIdleFrame, trainerBackSheet, type BattleRenderVersionGroup } from "../battle-render/assets.js";
import type { DoubleBattleScene, DoubleScenePosition } from "../battle-render/double.js";
import { renderDoublesHealthbox, renderOpponentHealthbox, renderPlayerHealthbox, type RenderContext } from "../battle-render/healthbox.js";
import { blit, createImage, flipHorizontal, type RgbaImage } from "../battle-render/image.js";
import {
  composeBattleScene,
  createRenderContext,
  displayName,
  loadDefaultBattleAssets,
  loadDefaultSprites,
  monSprite,
  sheetFrame,
  type BattleScene,
  type RenderBattleOptions,
  type SceneMon,
  type SceneTextbox,
} from "../battle-render/scene.js";
import { composeDoubleBattleScene } from "../battle-render/double.js";
import { DOUBLE_SPRITE_SUBPRIORITY, PARTY_SUMMARY, TRAINER_BACK_CENTER, partySummaryBallCorner, partySummaryBarRect } from "../battle-render/layout.js";
import { partySummaryTiles, placeFoeTrainers, placePlayerTrainers, trainerFrontCorner, trainerFrontFile, type BallStatus, type PartnerTrainer, type SceneTrainer } from "../battle-render/trainer.js";
import { loadBattleAnimPacks, type BattleAnimPacks } from "./assets.js";
import { encodeGif, encodeGifFrames, gifContainer } from "./gif.js";
import { evolutionAnimation, type EvolutionAnimationInput } from "./evolution.js";
import { BattleAnimMachine, type MachineBattler, type MachineScene } from "./runtime/machine.js";
import { Unsupported } from "./runtime/memory.js";

export type AnimBattlerPosition = DoubleScenePosition;

export interface RenderAnimationOptions extends RenderBattleOptions {
  /** ampliação vizinho-mais-próximo (padrão 3 = 720x480) */
  scale?: number;
  /** quadros do jogo (60 fps) por quadro do GIF (padrão 2 = 30 fps) */
  frameStep?: number;
  /** limite de quadros do jogo (padrão 1200 = 20 s) */
  maxFrames?: number;
}

export interface RenderedAnimation {
  gif: Buffer;
  /** quadros no GIF */
  frames: number;
  /** quadros do jogo simulados (60 fps) */
  gameFrames: number;
  /** motivo quando caiu no fallback (piscar de dano); null quando rodou o script do decomp */
  fallback: string | null;
}

export interface MoveAnimationInput {
  scene: BattleScene | DoubleBattleScene;
  /** id do golpe (gBattleAnims_Moves) ou nome ("tackle", "Thunder Shock") */
  move: number | string;
  attacker: AnimBattlerPosition;
  target: AnimBattlerPosition;
  versionGroup?: BattleRenderVersionGroup;
  /** gAnimMovePower / gAnimMoveDmg (golpes que escalam o tremor com poder/dano) */
  power?: number;
  damage?: number;
  /** gAnimMoveTurn (golpes de dois turnos: 0 = preparo, 1 = ataque) */
  turn?: number;
}

export type StatName = "attack" | "defense" | "speed" | "sp-attack" | "sp-defense" | "accuracy" | "evasion";
export type StatusAnimation = "poison" | "confusion" | "burn" | "infatuation" | "sleep" | "paralysis" | "freeze" | "curse" | "nightmare";

export type GeneralAnimation =
  | { kind: "stat"; stat: StatName | "multiple"; stages: 1 | 2 | -1 | -2 }
  | { kind: "status"; status: StatusAnimation }
  /** label de gBattleAnims_General/gBattleAnims_Special sem prefixo: "Rain", "LeechSeedDrain", "BallThrow"... */
  | { kind: "general" | "special"; name: string; ball?: number; ballCase?: number; arg?: number };

export interface GeneralAnimationInput {
  scene: BattleScene | DoubleBattleScene;
  animation: GeneralAnimation;
  attacker: AnimBattlerPosition;
  target?: AnimBattlerPosition;
  versionGroup?: BattleRenderVersionGroup;
}

const BATTLER_ID: Record<AnimBattlerPosition, number> = { player: 0, foe: 1, player2: 2, foe2: 3 };
const STAT_DEFINE: Record<StatName, string> = {
  attack: "STAT_ATK", defense: "STAT_DEF", speed: "STAT_SPEED", "sp-attack": "STAT_SPATK", "sp-defense": "STAT_SPDEF", accuracy: "STAT_ACC", evasion: "STAT_EVASION",
};
const STATUS_LABEL: Record<StatusAnimation, string> = {
  poison: "Status_Poison", confusion: "Status_Confusion", burn: "Status_Burn", infatuation: "Status_Infatuation", sleep: "Status_Sleep",
  paralysis: "Status_Paralysis", freeze: "Status_Freeze", curse: "Status_Curse", nightmare: "Status_Nightmare",
};
/** items.h ITEM_POKE_BALL (igual no FRLG e no Emerald): bola de AnimTask_ThrowBall via gLastUsedItem */
const ITEM_POKE_BALL = 4;
/** items.h ITEM_MASTER_BALL..ITEM_PREMIER_BALL (iguais no FRLG e no Emerald) */
const BALL_ITEMS: Record<string, number> = {
  "master-ball": 1, "ultra-ball": 2, "great-ball": 3, "poke-ball": 4, "safari-ball": 5, "net-ball": 6,
  "dive-ball": 7, "nest-ball": 8, "repeat-ball": 9, "timer-ball": 10, "luxury-ball": 11, "premier-ball": 12,
};

/** Item da bola ("great-ball") no índice do jogo; qualquer outro vira Poké Ball. */
export function ballItemId(ball: string | undefined): number {
  return (ball && BALL_ITEMS[ball]) || ITEM_POKE_BALL;
}

/** DoHitAnimBlinkSpriteEffect: 32 quadros, alterna a cada 4 */
const HIT_BLINK_FRAMES = 32;

function isDouble(scene: BattleScene | DoubleBattleScene): scene is DoubleBattleScene {
  return "mons" in scene;
}

let movesByName: Promise<Map<string, { id: number; power: number }>> | undefined;

async function moveInfo(move: number | string): Promise<{ id: number; power: number }> {
  movesByName ??= readFile(paths.gen3Data + "/moves.json", "utf8").then((text) => {
    const map = new Map<string, { id: number; power: number }>();
    for (const m of JSON.parse(text) as { id: number; name: string; displayName: string; power: number | null }[]) {
      const info = { id: m.id, power: m.power ?? 0 };
      for (const key of [String(m.id), m.name, m.displayName.toLowerCase(), m.name.replace(/-/g, " ")]) map.set(key, info);
    }
    return map;
  });
  const key = typeof move === "number" ? String(move) : move.trim().toLowerCase();
  const found = (await movesByName).get(key) ?? (await movesByName).get(key.replace(/\s+/g, "-"));
  if (found) return found;
  if (typeof move === "number") return { id: move, power: 0 };
  throw new Error("Golpe desconhecido: " + move);
}

/** Cena estática -> cena da máquina (cenário/caixa de texto, pics e healthboxes separados). */
async function buildMachineScene(scene: BattleScene | DoubleBattleScene, packs: BattleAnimPacks, options: RenderBattleOptions, otherSides = false): Promise<MachineScene> {
  const assets = options.assets ?? (await loadDefaultBattleAssets());
  const sprites = options.sprites ?? (await loadDefaultSprites());
  const ctx = await createRenderContext(assets, scene.versionGroup);
  const gameCase = scene.gameCase ?? true;
  const toSpecies = (national: number) => packs.data.nationalToSpecies[national] || national;
  const battlers: MachineBattler[] = [];
  const entrance = async (mon: SceneMon, position: AnimBattlerPosition): Promise<Pick<MachineBattler, "secondPic" | "nature">> => {
    if (position.startsWith("player")) return mon.nature ? { nature: NATURES.indexOf(mon.nature) } : {};
    const file = "assets/hoenn/mon-anims/" + String(mon.species).padStart(3, "0") + (mon.shiny ? "-shiny" : "") + ".png";
    return scene.versionGroup === "emerald" && !mon.ghost && existsSync(paths.resolve(file)) ? { secondPic: await assets.image(file) } : {};
  };
  const pic = (mon: SceneMon, position: AnimBattlerPosition) => monSprite(ctx, sprites, mon, position.startsWith("player") ? "back" : "front");
  const named = (mon: SceneMon) => ({ ...mon, name: displayName(mon.name, gameCase) });
  const hpPercent = (mon: SceneMon) => (mon.maxHp ? (100 * mon.hp) / mon.maxHp : 100);
  let background: RgbaImage;
  if (isDouble(scene)) {
    const chooser = (scene.active && scene.mons[scene.active]) || scene.mons.player || scene.mons.player2;
    background = await composeDoubleBattleScene({ ...scene, mons: {}, textbox: withName(scene.textbox, chooser?.name) }, { ...options, assets, sprites });
    for (const position of ["player", "foe", "player2", "foe2"] as const) {
      const mon = scene.mons[position];
      if (!mon || (scene.playerTrainer && position.startsWith("player"))) continue;
      const hb = ctx.set.doubles.healthbox[position === "foe" ? "opponent" : position === "foe2" ? "opponent2" : position];
      battlers.push({
        battler: BATTLER_ID[position],
        species: toSpecies(mon.species),
        pic: (await pic(mon, position)) ?? null,
        healthbox: { image: await renderDoublesHealthbox(ctx, named(mon), position === "foe" ? "opponent" : position === "foe2" ? "opponent2" : position), x: hb.x, y: hb.y },
        level: mon.level,
        hpPercent: hpPercent(mon),
        ball: ballItemId(mon.ball),
        shiny: mon.shiny,
        ...(await entrance(mon, position)),
        ...(await battlerExtras(mon, (form) => monSprite(ctx, sprites, { ...mon, form }, position.startsWith("player") ? "back" : "front"))),
      });
    }
  } else {
    const boxes = scene.healthboxes ?? {};
    background = await composeBattleScene(
      { ...scene, player: null, foe: null, ball: null, textbox: withName(scene.textbox, scene.player?.name) },
      { ...options, assets, sprites },
    );
    if (scene.player && !scene.playerTrainer) {
      const box = boxes.player ?? true ? { image: await renderPlayerHealthbox(ctx, named(scene.player), scene.player.exp), ...ctx.set.healthbox.player } : null;
      battlers.push({ battler: 0, species: toSpecies(scene.player.species), pic: (await pic(scene.player, "player")) ?? null, healthbox: box && { image: box.image, x: box.x, y: box.y }, level: scene.player.level, hpPercent: hpPercent(scene.player), ball: ballItemId(scene.player.ball), shiny: scene.player.shiny, ...(await entrance(scene.player, "player")), ...(await battlerExtras(scene.player, (form) => monSprite(ctx, sprites, { ...scene.player!, form }, "back"))) });
    }
    if (scene.foe) {
      const caught = (scene.wild ?? true) && !!scene.foeCaught;
      const box = boxes.foe ?? true ? { image: await renderOpponentHealthbox(ctx, named(scene.foe), caught), ...ctx.set.healthbox.opponent } : null;
      battlers.push({ battler: 1, species: toSpecies(scene.foe.species), ...(scene.foe.ghost ? { ghost: true } : {}), pic: (await pic(scene.foe, "foe")) ?? null, healthbox: box && { image: box.image, x: box.x, y: box.y }, level: scene.foe.level, hpPercent: hpPercent(scene.foe), ball: ballItemId(scene.foe.ball), shiny: scene.foe.shiny, ...(await entrance(scene.foe, "foe")), ...(await battlerExtras(scene.foe, (form) => monSprite(ctx, sprites, { ...scene.foe!, form }, "front"))) });
    }
  }
  // Transform carrega a pic do alvo do lado do atacante: cada Pokémon em campo também com a outra face.
  const extraPics: NonNullable<MachineScene["extraPics"]> = [];
  if (otherSides) {
    const field = isDouble(scene)
      ? (Object.entries(scene.mons) as [AnimBattlerPosition, SceneMon | null | undefined][])
      : ([["player", scene.player], ["foe", scene.foe]] as [AnimBattlerPosition, SceneMon | null | undefined][]);
    for (const [position, mon] of field) {
      if (!mon) continue;
      const front = position.startsWith("player");
      const image = await monSprite(ctx, sprites, mon, front ? "front" : "back");
      if (image) extraPics.push({ species: toSpecies(mon.species), front, pic: image });
    }
  }
  return { double: isDouble(scene), battlers, background, textboxY: ctx.set.textbox.y, extraPics };
}

/** forms do Castform na ordem de gBattleMonForms (CASTFORM_NORMAL, _FIRE, _WATER, _ICE) */
const CASTFORM_FORMS = ["default", "sunny", "rainy", "snowy"] as const;
const NATIONAL_CASTFORM = 351;

/** gBattleMonForms de um Castform pela form da cena */
export function castformFormIndex(form: string | undefined): number {
  return Math.max(0, CASTFORM_FORMS.indexOf((form ?? "default") as (typeof CASTFORM_FORMS)[number]));
}

/** Substitute e as formas do Castform de um batalhador da cena. */
async function battlerExtras(mon: SceneMon, formPic: (form: string) => Promise<RgbaImage | undefined>): Promise<Pick<MachineBattler, "substitute" | "castformPics" | "castformForm">> {
  const extras: Pick<MachineBattler, "substitute" | "castformPics" | "castformForm"> = {};
  if (mon.substitute) extras.substitute = true;
  if (mon.species === NATIONAL_CASTFORM) {
    extras.castformPics = await Promise.all(CASTFORM_FORMS.map(async (form) => (await formPic(form)) ?? null));
    extras.castformForm = castformFormIndex(mon.form);
  }
  return extras;
}

function withName(textbox: SceneTextbox | undefined, name: string | undefined): SceneTextbox | undefined {
  if (textbox?.mode === "action" && !textbox.name && name) return { ...textbox, name };
  return textbox;
}

interface RunResult {
  frames: RgbaImage[];
  durations: number[];
  gameFrames: number;
}

/** Roda a máquina até o script terminar, guardando um quadro a cada frameStep quadros do jogo. */
function run(machine: BattleAnimMachine, frameStep: number, maxFrames: number, beforeFrame?: (n: number) => boolean): RunResult {
  const frames: RgbaImage[] = [machine.render()];
  const durations: number[] = [frameStep];
  let n = 0;
  let pending = 0;
  let last: RgbaImage | null = frames[0]!;
  while (n < maxFrames) {
    const more = beforeFrame ? beforeFrame(n) : machine.animActive && !machine.stopWhen?.();
    if (!more) break;
    // o quadro que não entra no GIF não é desenhado; com beforeFrame (que pode mexer no jogo antes do próximo
    // quadro) todos são desenhados na hora, porque o último pulado não daria para desenhar depois
    last = beforeFrame || pending + 1 >= frameStep ? machine.frame() : machine.skipFrame();
    n++;
    pending++;
    if (pending >= frameStep) {
      frames.push(last!);
      durations.push(frameStep);
      pending = 0;
    }
  }
  if (pending) {
    frames.push(last ?? machine.drawSkipped());
    durations.push(pending);
  }
  return { frames, durations, gameFrames: n };
}

/** DoHitAnimBlinkSpriteEffect (battle_controller_player.c/opponent.c) no alvo. */
function runFallback(machine: BattleAnimMachine, target: number, frameStep: number): RunResult {
  const id = machine.R.gBattlerSpriteIds[target];
  const sprite = id < 64 ? machine.G.gSprites[id] : null;
  return run(machine, frameStep, HIT_BLINK_FRAMES + 1, (n) => {
    if (!sprite || n > HIT_BLINK_FRAMES) return false;
    if (n === HIT_BLINK_FRAMES) sprite.invisible = 0;
    else if (n % 4 === 0) sprite.invisible ^= 1;
    return true;
  });
}

/** otherSides: o script troca a pic de um Pokémon pela de outro (Transform). */
type Launch = ((machine: BattleAnimMachine, packs: BattleAnimPacks) => string | null) & { otherSides?: boolean; standingTrainer?: boolean };

/** AnimSetCenterToCornerVecX (sCenterToCornerVecXs do Emerald): quanto cada comando do arremesso anda para a direita. */
const STANDING_THROW_X = [0, 16, 16, 0, 0];

interface StandingTrainer {
  frames: RgbaImage[];
  idle: number;
  anim: [number, number][];
  corner: { x: number; y: number };
}

/** O treinador que joga do lugar dele (Safari e Wally do Emerald), com os quadros da folha. */
async function loadStandingTrainer(scene: BattleScene | DoubleBattleScene, options: RenderAnimationOptions): Promise<StandingTrainer | null> {
  const id = scene.playerTrainer;
  const ctx = await createRenderContext(options.assets ?? (await loadDefaultBattleAssets()), scene.versionGroup);
  const sheet = id ? trainerBackSheet(ctx.set, id) : undefined;
  if (!id || !sheet) return null;
  const count = Math.max(1, Math.round((await ctx.assets.image(sheet.file)).height / sheet.frameHeight));
  return {
    frames: await Promise.all(Array.from({ length: count }, (_, i) => sheetFrame(ctx, sheet.file, sheet.frameWidth, sheet.frameHeight, i))),
    idle: trainerBackIdleFrame(scene.versionGroup, id),
    anim: throwAnim(id, scene.versionGroup),
    corner: { x: TRAINER_BACK_CENTER.x - sheet.frameWidth / 2, y: TRAINER_BACK_CENTER.y - sheet.frameHeight / 2 },
  };
}

/** Põe o treinador na posição 0 e liga o SpriteCB_TrainerThrowObject (battle_main.c:3002) nele. */
function placeStandingTrainer(machine: BattleAnimMachine, trainer: StandingTrainer): void {
  const { R, G, S } = machine;
  const id = machine.imageSprite(trainer.frames[trainer.idle] ?? trainer.frames[0]!, trainer.corner.x, trainer.corner.y);
  const sprite = G.gSprites[id];
  sprite.oam.priority = 2;
  sprite.subpriority = DOUBLE_SPRITE_SUBPRIORITY.player;
  // os quadros vêm da folha, não da VRAM: o AnimateSprite do jogo fica parado
  sprite.animPaused = 1;
  R.gBattlerSpriteIds[0] = id;
  R.SpriteCB_TrainerThrowObject = (self: typeof sprite) => {
    let command = 0;
    let left = trainer.anim[0]![1];
    const show = () => {
      self.animCmdIndex = command;
      self.oam.$rgba = trainer.frames[trainer.anim[command]![0]] ?? trainer.frames[0]!;
      self.x2 = STANDING_THROW_X[command] ?? 0;
    };
    self.animEnded = 0;
    self.callback = () => {
      if (--left > 0) return;
      if (command === trainer.anim.length - 1) {
        self.animEnded = 1;
        self.oam.$rgba = trainer.frames[trainer.idle] ?? trainer.frames[0]!;
        self.x2 = 0;
        self.callback = S.SpriteCallbackDummy;
        return;
      }
      left = trainer.anim[++command]![1];
      show();
    };
    show();
  };
  S.BuildOamBuffer();
}

/** moves.h MOVE_TRANSFORM (igual no FRLG e no Emerald) */
const MOVE_TRANSFORM = 144;

async function render(
  scene: BattleScene | DoubleBattleScene,
  versionGroup: BattleRenderVersionGroup | undefined,
  options: RenderAnimationOptions,
  target: AnimBattlerPosition,
  launch: Launch,
): Promise<RenderedAnimation> {
  const { result, fallback } = await play(scene, versionGroup, options, target, launch);
  const gif = await encodeGif(result.frames, result.durations, Math.max(1, Math.floor(options.scale ?? 3)));
  return { gif, frames: result.frames.length, gameFrames: result.gameFrames, fallback };
}

async function play(
  scene: BattleScene | DoubleBattleScene,
  versionGroup: BattleRenderVersionGroup | undefined,
  options: RenderAnimationOptions,
  target: AnimBattlerPosition,
  launch: Launch,
): Promise<{ result: RunResult; fallback: string | null }> {
  const vg = versionGroup ?? scene.versionGroup;
  const packs = await loadBattleAnimPacks(vg);
  const trainer = launch.standingTrainer && !isDouble(scene) ? await loadStandingTrainer({ ...scene, versionGroup: vg }, options) : null;
  const staged = trainer && !isDouble(scene) ? { ...scene, player: null, playerTrainer: null, healthboxes: { ...scene.healthboxes, player: false } } : scene;
  const machineScene = await buildMachineScene({ ...staged, versionGroup: vg }, packs, options, launch.otherSides ?? false);
  const frameStep = Math.max(1, Math.floor(options.frameStep ?? 2));
  const maxFrames = options.maxFrames ?? 1200;
  let result: RunResult | null = null;
  let fallback: string | null = null;
  try {
    const machine = new BattleAnimMachine(packs, machineScene);
    machine.versionGroup = vg;
    if (trainer) placeStandingTrainer(machine, trainer);
    fallback = launch(machine, packs);
    if (!fallback) result = run(machine, frameStep, maxFrames);
  } catch (error) {
    fallback = error instanceof Unsupported ? "símbolo do decomp sem suporte: " + error.symbol : "erro no script: " + (error instanceof Error ? error.message : String(error));
  }
  if (!result) result = runFallback(new BattleAnimMachine(packs, machineScene), BATTLER_ID[target], frameStep);
  return { result, fallback };
}

/** Animação de um golpe (gBattleAnims_Moves[move]) com o atacante e o alvo dados. */
export async function renderMoveAnimation(input: MoveAnimationInput, options: RenderAnimationOptions = {}): Promise<RenderedAnimation> {
  return render(input.scene, input.versionGroup, options, input.target, await moveLauncher(input));
}

async function moveLauncher(input: Omit<MoveAnimationInput, "scene">): Promise<Launch> {
  const move = await moveInfo(input.move);
  const launch: Launch = (machine, packs) => {
    const table = packs.data.tables.gBattleAnims_Moves!;
    if (move.id <= 0 || move.id >= table.length - 1) return "golpe sem script: " + move.id;
    machine.launchMove(move.id, BATTLER_ID[input.attacker], BATTLER_ID[input.target], { power: input.power ?? move.power, damage: input.damage ?? 0, turn: input.turn ?? 1 });
    return null;
  };
  launch.otherSides = move.id === MOVE_TRANSFORM;
  return launch;
}

/** Animações gerais: mudança de atributo, status, clima/efeitos de turno e especiais (Poké Ball, troca...). */
export async function renderGeneralAnimation(input: GeneralAnimationInput, options: RenderAnimationOptions = {}): Promise<RenderedAnimation> {
  return render(input.scene, input.versionGroup, options, input.target ?? input.attacker, generalLauncher(input));
}

/** Animações em que o treinador de costas joga alguma coisa sem sair do lugar (gBattlerSpriteIds[B_POSITION_PLAYER_LEFT] é ele). */
const STANDING_TRAINER = new Set(["Special_BallThrowWithTrainer", "General_PokeblockThrow"]);

function generalLauncher(input: Omit<GeneralAnimationInput, "scene">): Launch {
  const target = input.target ?? input.attacker;
  const launch: Launch = (machine, packs) => {
    const { tableNames, defines } = packs.data;
    const attacker = BATTLER_ID[input.attacker];
    const targetId = BATTLER_ID[target];
    const anim = input.animation;
    const find = (table: string, label: string) => {
      const index = tableNames[table]?.indexOf(label) ?? -1;
      if (index < 0) throw new Error("Animação inexistente em " + table + ": " + label);
      return index;
    };
    if (anim.kind === "stat") {
      // battle_script_commands.c Cmd_playstatchangeanimation: statAnimId = startingStatAnimId + stat, com
      // startingStatAnimId = STAT_ANIM_{PLUS,MINUS}{1,2} - 1 no FRLG e sem o -1 no Emerald
      const down = anim.stages < 0;
      const sharply = Math.abs(anim.stages) >= 2;
      const start = defines["STAT_ANIM_" + (down ? "MINUS" : "PLUS") + (sharply ? 2 : 1)]! - (machine.versionGroup === "firered-leafgreen" ? 1 : 0);
      const base = anim.stat === "multiple" ? defines["STAT_ANIM_MULTIPLE_" + (down ? "MINUS" : "PLUS") + (sharply ? 2 : 1)]! : start + defines[STAT_DEFINE[anim.stat]]!;
      machine.launchTable("gBattleAnims_General", find("gBattleAnims_General", "General_StatsChange"), attacker, attacker, base);
      return null;
    }
    if (anim.kind === "status") {
      machine.launchTable("gBattleAnims_StatusConditions", find("gBattleAnims_StatusConditions", STATUS_LABEL[anim.status]), attacker, attacker);
      return null;
    }
    const table = anim.kind === "special" ? "gBattleAnims_Special" : "gBattleAnims_General";
    const label = (anim.kind === "special" ? "Special_" : "General_") + anim.name;
    machine.R.gLastUsedItem = anim.ball ?? ITEM_POKE_BALL;
    // PlayerHandleBallThrowAnim: animationData->ballThrowCaseId (BALL_NO_SHAKES..BALL_3_SHAKES_SUCCESS)
    if (anim.ballCase !== undefined) machine.R.gBattleSpritesDataPtr.animationData.ballThrowCaseId = anim.ballCase;
    if (label.startsWith("Special_BallThrow")) {
      // PlayerHandleBallThrowAnim liga gDoingBattleAnim e CompleteOnSpecialAnimDone segue a batalha quando ele
      // desliga: na captura isso é no começo da música (SpriteCB_BallThrow_CaptureMon, quadro 95), com a bola parada
      machine.R.gDoingBattleAnim = 1;
      machine.stopWhen = () => !machine.R.gDoingBattleAnim;
    }
    // animationData->animArg: General_TurnTrap lê o golpe que prende; General_LeechSeedDrain lê quem drena de quem
    // (AnimTask_GetBattlersFromArg: atacante no byte baixo, alvo no alto)
    const arg = anim.arg ?? (label === "General_LeechSeedDrain" ? attacker | (targetId << 8) : 0);
    machine.launchTable(table, find(table, label), attacker, targetId, arg);
    return null;
  };
  const anim = input.animation;
  launch.standingTrainer = (anim.kind === "special" || anim.kind === "general") && STANDING_TRAINER.has((anim.kind === "special" ? "Special_" : "General_") + anim.name);
  return launch;
}

/** Um passo de uma sequência: golpe, animação geral, barra de HP, desmaio ou a cena parada por alguns quadros. */
export type AnimationStep =
  | ({ kind: "move" } & MoveAnimationInput)
  | ({ kind: "general" } & GeneralAnimationInput)
  | { kind: "still"; scene: BattleScene | DoubleBattleScene; frames: number }
  | HpAnimationInput
  | FaintAnimationInput
  | SendOutAnimationInput
  | ExpAnimationInput
  | LevelUpAnimationInput
  | IntroSlideAnimationInput
  | PartySummaryAnimationInput;

/** Passos que renderSequenceBody aceita: os da batalha e a tela de evolução. */
export type SequenceStep = AnimationStep | EvolutionAnimationInput;

/**
 * Abertura da batalha (battle_intro.c HandleIntroSlide + BattleIntroSlide1/2/3): a tela abre a partir de uma faixa
 * no meio, as duas metades do cenário deslizam em sentidos opostos (ScanlineEffect em BG3HOFS) trazendo o Pokémon
 * selvagem ou o treinador de um lado e o jogador do outro, com a camada de entrada do terreno no BG1 por cima.
 * A cena traz os Pokémon selvagens em campo; os treinadores vêm em back/fronts.
 */
export interface IntroSlideAnimationInput {
  kind: "intro-slide";
  scene: BattleScene | DoubleBattleScene;
  /** treinador de costas do jogador (PlayerHandleDrawTrainerPic) */
  back: string;
  /** batalha multi: o parceiro (LinkPartnerHandleDrawTrainerPic); o da Battle Tower entra de frente, com BattleIntroSlidePartner */
  partnerBack?: PartnerTrainer;
  /** treinadores do oponente (OpponentHandleDrawTrainerPic); sem eles, os Pokémon da cena são selvagens */
  fronts?: SceneTrainer[];
}

/**
 * Pokémon saindo da Poké Ball (StartSendOutAnim + pokeball.c DoPokeballSendOutAnimation) e a healthbox dele
 * entrando de lado (StartHealthboxSlideIn). A cena já traz o Pokémon novo, que começa escondido.
 */
export interface SendOutAnimationInput {
  kind: "send-out";
  scene: BattleScene | DoubleBattleScene;
  side: AnimBattlerPosition;
  /** o outro Pokémon do mesmo lado saindo junto (abertura de batalha dupla: Task_StartSendOutAnim manda os dois) */
  partner?: AnimBattlerPosition;
  /**
   * Abertura: o treinador sai de cena enquanto a bola é jogada. back = id do treinador de costas (o jogador,
   * PlayerHandleIntroTrainerBallThrow); fronts = pics do oponente (OpponentHandleIntroTrainerBallThrow).
   */
  trainer?: { back: string; partnerBack?: PartnerTrainer } | { fronts: SceneTrainer[] };
  /** Pokémon selvagem já em campo: só a healthbox entra (SpriteCB_WildMonShowHealthbox) */
  healthboxOnly?: boolean;
  /** abertura contra treinador: a barra de Poké Balls desse lado sai enquanto o treinador joga a bola */
  summary?: PartySummaryInput;
}

/** Barra de EXP do Pokémon do jogador (batalha simples) indo de from até to, em EXP total dentro do nível de scene.player.exp. */
export interface ExpAnimationInput {
  kind: "exp";
  scene: BattleScene;
  from: number;
  to: number;
}

/** Special_LevelUp: a borda da healthbox pisca em azul (AnimTask_FlashHealthboxOnLevelUp). */
export interface LevelUpAnimationInput {
  kind: "level-up";
  scene: BattleScene | DoubleBattleScene;
  side: AnimBattlerPosition;
}

/**
 * Dano ou cura: o alvo pisca (hitanimation, só em dano de golpe) e a barra de HP desce ou sobe até o valor novo
 * (healthbarupdate). A cena traz o Pokémon com o HP antigo.
 */
export interface HpAnimationInput {
  kind: "hp";
  scene: BattleScene | DoubleBattleScene;
  side: AnimBattlerPosition;
  from: number;
  to: number;
  blink: boolean;
}

/** Desmaio: o Pokémon some descendo e a healthbox dele sai junto. A cena traz o Pokémon ainda em campo. */
export interface FaintAnimationInput {
  kind: "faint";
  scene: BattleScene | DoubleBattleScene;
  side: AnimBattlerPosition;
}

/** B_HEALTHBAR_NUM_TILES * 8: pixels da barra de HP */
const HEALTHBAR_PIXELS = 48;

/**
 * Valor mostrado pela barra de HP em cada quadro até chegar no novo: battle_interface.c CalcNewBarValue com
 * toAdd = 1, chamada uma vez por quadro. Com HP máximo de 48 ou mais anda 1 de HP por quadro; abaixo disso anda
 * 1 pixel da barra por quadro (HP em ponto fixo Q24.8).
 */
export function hpBarFrames(maxHp: number, from: number, to: number): number[] {
  return barFrames(maxHp, from, to, HEALTHBAR_PIXELS, 1);
}

/** B_EXPBAR_NUM_TILES * 8: pixels da barra de EXP */
const EXPBAR_PIXELS = 64;

/**
 * Experiência mostrada pela barra de EXP em cada quadro (valores relativos ao começo do nível): MoveBattleBar com
 * EXP_BAR, em que toAdd = EXP ganha / pixels que a barra anda (GetScaledExpFraction), uns 1 pixel por quadro.
 */
export function expBarFrames(levelSize: number, from: number, to: number): number[] {
  const scaled = (value: number) => Math.trunc((Math.max(0, Math.min(levelSize, value)) * EXPBAR_PIXELS) / levelSize);
  const pixels = Math.abs(scaled(from) - scaled(to)) & 0xff;
  const toAdd = Math.abs(Math.trunc((to - from) / (pixels || 1)));
  return barFrames(levelSize, from, to, EXPBAR_PIXELS, Math.max(1, toAdd));
}

/** battle_interface.c CalcNewBarValue chamada uma vez por quadro até o valor novo. */
function barFrames(maxHp: number, from: number, to: number, pixels: number, toAdd: number): number[] {
  const values: number[] = [];
  const received = from - to;
  const target = Math.max(0, Math.min(maxHp, to));
  const small = maxHp < pixels;
  let current = small ? from << 8 : from;
  for (let guard = 0; guard < 4096; guard++) {
    if (small ? target === current >> 8 && (current & 0xff) === 0 : target === current) break;
    let value: number;
    if (small) {
      const step = Math.trunc((maxHp << 8) / pixels);
      if (received < 0) {
        current += step;
        value = current >> 8;
        if (value >= target) {
          current = target << 8;
          value = target;
        }
      } else {
        current -= step;
        value = current >> 8;
        if ((current & 0xff) > 0) value++;
        if (value <= target) {
          current = target << 8;
          value = target;
        }
      }
    } else {
      current = received < 0 ? Math.min(target, current + toAdd) : Math.max(target, current - toAdd);
      value = current;
    }
    values.push(value);
  }
  return values;
}

function monAtPosition(scene: BattleScene | DoubleBattleScene, position: AnimBattlerPosition): SceneMon | null | undefined {
  if (isDouble(scene)) return scene.mons[position];
  return position === "player" ? scene.player : position === "foe" ? scene.foe : undefined;
}

/** A mesma healthbox que buildMachineScene põe na cena, para um Pokémon com outro HP. */
async function healthboxImage(ctx: RenderContext, scene: BattleScene | DoubleBattleScene, position: AnimBattlerPosition, mon: SceneMon): Promise<RgbaImage> {
  const named = { ...mon, name: displayName(mon.name, scene.gameCase ?? true) };
  if (isDouble(scene)) return renderDoublesHealthbox(ctx, named, position === "foe" ? "opponent" : position === "foe2" ? "opponent2" : position);
  if (position === "player") return renderPlayerHealthbox(ctx, named, (mon as { exp?: Parameters<typeof renderPlayerHealthbox>[2] }).exp);
  return renderOpponentHealthbox(ctx, named, (scene.wild ?? true) && !!scene.foeCaught);
}

/** Máquina com a cena e um roteiro por quadro (true = continua), no lugar de um script de animação do decomp. */
async function playScripted(
  scene: BattleScene | DoubleBattleScene,
  options: RenderAnimationOptions,
  script: (machine: BattleAnimMachine) => (n: number) => boolean,
): Promise<RunResult> {
  const packs = await loadBattleAnimPacks(scene.versionGroup);
  const machine = new BattleAnimMachine(packs, await buildMachineScene(scene, packs, options));
  machine.versionGroup = scene.versionGroup;
  return run(machine, Math.max(1, Math.floor(options.frameStep ?? 2)), options.maxFrames ?? 1200, script(machine));
}

async function hpAnimation(step: HpAnimationInput, options: RenderAnimationOptions): Promise<RunResult> {
  const mon = monAtPosition(step.scene, step.side);
  const values = mon ? hpBarFrames(mon.maxHp, step.from, step.to) : [];
  const images = new Map<number, RgbaImage>();
  if (mon) {
    const ctx = await createRenderContext(options.assets ?? (await loadDefaultBattleAssets()), step.scene.versionGroup);
    for (const hp of new Set(values)) images.set(hp, await healthboxImage(ctx, step.scene, step.side, { ...mon, hp }));
  }
  const battler = BATTLER_ID[step.side];
  return playScripted({ ...step.scene }, options, (machine) => {
    const spriteId = machine.R.gBattlerSpriteIds[battler];
    const sprite = spriteId < 64 ? machine.G.gSprites[spriteId] : null;
    const boxId = machine.R.gHealthboxSpriteIds[battler];
    const box = boxId < 64 ? machine.G.gSprites[boxId] : null;
    const blink = step.blink && sprite ? HIT_BLINK_FRAMES + 1 : 0;
    return (n) => {
      // battle_controller_*.c DoHitAnimBlinkSpriteEffect: alterna invisible a cada 4 quadros e volta visível no 32
      if (n < blink) {
        if (n === HIT_BLINK_FRAMES) sprite.invisible = 0;
        else if (n % 4 === 0) sprite.invisible ^= 1;
        return true;
      }
      const hp = values[n - blink];
      if (hp === undefined) return false;
      const image = images.get(hp);
      if (box && image) box.oam.$rgba = image;
      return true;
    };
  });
}

async function faintAnimation(step: FaintAnimationInput, options: RenderAnimationOptions): Promise<RunResult> {
  const battler = BATTLER_ID[step.side];
  return playScripted(step.scene, options, (machine) => {
    const { R, G, S } = machine;
    const spriteId = R.gBattlerSpriteIds[battler];
    const sprite = spriteId < 64 ? G.gSprites[spriteId] : null;
    const boxId = R.gHealthboxSpriteIds[battler];
    const box = boxId < 64 ? G.gSprites[boxId] : null;
    if (!sprite || sprite.invisible) return () => false;
    let gone = false;
    let finished = false;
    if (battler & 1) {
      // battle_main.c SpriteCB_FaintOpponentMon / SpriteCB_AnimFaintOpponent: a cada 2 quadros desce 8 pixels e
      // apaga uma linha de tiles de baixo para cima, como se afundasse no chão
      const tiles = machine.battlerTiles.get(battler);
      const yOffset = S.gMonFrontPicCoords?.[sprite.data[2]]?.y_offset ?? 0;
      sprite.data[3] = 8 - Math.trunc(yOffset / 8);
      sprite.data[4] = 1;
      sprite.callback = (self: typeof sprite) => {
        if (--self.data[4] !== 0) return;
        self.data[4] = 2;
        self.y2 += 8;
        if (--self.data[3] < 0) {
          self.invisible = 1;
          self.callback = S.SpriteCallbackDummy;
          gone = true;
        } else {
          tiles?.fill(0, self.data[3] << 8, (self.data[3] << 8) + 0x100);
          S.StartSpriteAnim(self, 0);
        }
      };
    } else {
      // battle_controller_player.c PlayerHandleFaintAnimation + SpriteCB_FaintSlideAnim: desce 5 pixels por quadro
      // e FreeMonSpriteAfterFaintAnim tira o sprite quando passa da tela
      sprite.data[1] = 0;
      sprite.data[2] = 5;
      sprite.callback = (self: typeof sprite) => {
        self.x2 += self.data[1];
        self.y2 += self.data[2];
      };
    }
    return () => {
      if (finished) return false;
      if (!(battler & 1) && sprite.y + sprite.y2 > 160) {
        sprite.invisible = 1;
        sprite.callback = S.SpriteCallbackDummy;
        gone = true;
      }
      // HideHealthboxAfterMonFaint / SetHealthboxSpriteInvisible: a healthbox some quando o sprite acaba
      if (gone) {
        if (box) box.invisible = 1;
        finished = true;
      }
      return true;
    };
  });
}

const REG_DISPCNT = 0x00;
/** DISPCNT_WIN0_ON | DISPCNT_WIN1_ON */
const DISPCNT_WINDOWS = 0x6000;
const REG_BG1CNT = 0x0a;
const REG_BG2CNT = 0x0c;
const REG_WININ = 0x48;
const REG_WINOUT = 0x4a;
const REG_BLDCNT = 0x50;
const REG_BLDALPHA = 0x52;
const REG_BLDY = 0x54;
/** BLDCNT_TGT2_ALL e BLDCNT_EFFECT_BLEND */
const BLDCNT_TGT2_ALL = 0x3f00;
const BLDCNT_EFFECT_BLEND = 0x40;
/** BLDCNT_TGT1_BG1 | BLDCNT_EFFECT_BLEND | BLDCNT_TGT2_BG3 | BLDCNT_TGT2_OBJ */
const INTRO_BLEND = 0x02 | 0x40 | 0x800 | 0x1000;
/** REG_ADDR_BG3HOFS e SCANLINE_EFFECT_DMACNT_16BIT (sIntroScanlineParams16Bit) */
const REG_ADDR_BG3HOFS = 0x0400001c;
const SCANLINE_EFFECT_DMACNT_16BIT = 0xa2600001;
/** sBattleIntroSlideFuncs: BattleIntroSlide1/2/3 por terreno (BATTLE_TERRAIN_GRASS ... BATTLE_TERRAIN_PLAIN) */
const INTRO_SLIDE = [1, 1, 2, 2, 2, 1, 1, 1, 3, 3] as const;
const TERRAIN_LONG_GRASS = 1;
const TERRAIN_SAND = 2;
const TERRAIN_UNDERWATER = 3;
const TERRAIN_WATER = 4;
/** RGB(8, 8, 8) de SpriteCB_EnemyMon */
const WILD_INTRO_FADE = 8 | (8 << 5) | (8 << 10);
/** paleta OBJ 1 (o oponente da esquerda): SpriteCB_EnemyMon só escurece essa, mesmo em dupla */
const WILD_INTRO_PALETTES = 0x20000;

/** y2 do jogador e do parceiro e -gBattle_BG0_Y na abertura do Multi */
const MULTI_INTRO_DOWN = 48;

/** trig.c Cos2: cosseno em graus, Q4.12 (gSineDegreeTable) */
function cos2(degrees: number): number {
  return Math.round(Math.cos((degrees * Math.PI) / 180) * 4096);
}

/**
 * BattleIntroSlidePartner: com o parceiro da Battle Tower, a tela abre em cima e embaixo. Os adversários entram pela faixa
 * de cima e o jogador e o parceiro, de frente, pela de baixo; no fim a faixa preta do meio fecha e os dois sobem com o
 * chão deles e com a caixa de texto.
 */
async function multiIntroAnimation(step: IntroSlideAnimationInput, options: RenderAnimationOptions): Promise<RunResult> {
  const assets = options.assets ?? (await loadDefaultBattleAssets());
  const ctx = await createRenderContext(assets, step.scene.versionGroup);
  const layers = ctx.set.intro?.[step.scene.environment ?? "link"] ?? ctx.set.intro?.link;
  if (!layers?.multi) throw new Error("Sem o cenário da abertura do Multi: rode a extração battle-scene");
  const [field, opponent, player] = await Promise.all([layers.field, layers.multi.opponent, layers.multi.player].map((file) => assets.image(file)));
  const foes = await Promise.all(
    placeFoeTrainers(step.fronts ?? []).map(async (placed) => {
      const image = await assets.image(trainerFrontFile(ctx.set, placed.trainer.pic)!);
      return { image, corner: trainerFrontCorner(ctx, placed.trainer.pic, placed.x, image) };
    }),
  );
  const own = await placePlayerTrainers(ctx, step.back, step.partnerBack);
  const scene = { ...(step.scene as DoubleBattleScene), mons: {}, playerTrainer: null, partnerTrainer: null, foeTrainers: null, partyStatus: null };
  return playScripted(scene, options, (machine) => {
    const { R, G, S } = machine;
    machine.multiIntroLayers(field!, opponent!, player!);
    // CB2_InitBattleInternal
    R.gBattle_WIN0H = 240;
    R.gBattle_WIN0V = 159;
    R.gBattle_WIN1H = 240;
    R.gBattle_WIN1V = 32;
    R.SetGpuReg(REG_WININ, 0);
    R.SetGpuReg(REG_WINOUT, 0);
    let sliding = false;
    const sprites = [...own.map(({ frames, corner }) => ({ image: frames[0]!, corner, speed: -2, down: MULTI_INTRO_DOWN })), ...foes.map((foe) => ({ ...foe, speed: 2, down: 0 }))].map(({ image, corner, speed, down }) => {
      const sprite = G.gSprites[machine.imageSprite(image, corner.x, corner.y)];
      sprite.x2 = speed > 0 ? -240 : 240;
      sprite.y2 = down;
      // SpriteCB_TrainerSlideIn e SpriteCB_TrainerSlideVertical
      sprite.callback = (self: { x2: number; y2: number; callback: unknown }) => {
        if (!sliding) return;
        if (self.x2 !== 0) self.x2 += speed;
        else if (self.y2 !== 0) self.y2 -= 2;
        else self.callback = S.SpriteCallbackDummy;
      };
      return sprite;
    });
    S.AnimateSprites();
    S.BuildOamBuffer();
    let state = 0;
    let shift = 1;
    return () => {
      switch (state) {
        case 0:
          state = 1;
          break;
        case 1:
          state = 2;
          R.SetGpuReg(REG_BG1CNT, 2 | (2 << 2) | (28 << 8) | 0x4000);
          R.SetGpuReg(REG_BG2CNT, 2 | (2 << 2) | (30 << 8) | 0x4000);
          R.SetGpuReg(REG_DISPCNT, R.GetGpuReg(REG_DISPCNT) | DISPCNT_WINDOWS);
          R.SetGpuReg(REG_WININ, 0x3e00);
          R.SetGpuReg(REG_WINOUT, 0x3f3f);
          R.gBattle_BG0_Y = -MULTI_INTRO_DOWN & 0xffff;
          R.gBattle_BG1_X = 240;
          R.gBattle_BG2_X = -240 & 0xffff;
          break;
        case 2:
          R.gBattle_WIN0V = (R.gBattle_WIN0V + 0x100) & 0xffff;
          if ((R.gBattle_WIN0V & 0xff00) !== 0x100) R.gBattle_WIN0V--;
          if ((R.gBattle_WIN0V & 0xff00) === 0x2000) {
            state = 3;
            shift = 240;
            sliding = true;
          }
          break;
        case 3:
          if ((R.gBattle_WIN0V & 0xff00) !== 0x4c00) R.gBattle_WIN0V = (R.gBattle_WIN0V + 0x3fc) & 0xffff;
          if (shift) shift -= 2;
          R.gBattle_BG1_X = shift;
          R.gBattle_BG2_X = -shift & 0xffff;
          if (!shift) state = 4;
          break;
        case 4:
          R.gBattle_BG0_Y = (R.gBattle_BG0_Y + 2) & 0xffff;
          R.gBattle_BG2_Y = (R.gBattle_BG2_Y + 2) & 0xffff;
          if ((R.gBattle_WIN0V & 0xff00) !== 0x5000) R.gBattle_WIN0V = (R.gBattle_WIN0V + 0xff) & 0xffff;
          if (!R.gBattle_BG0_Y) {
            machine.clearIntroEntry();
            // BattleIntroSlideEnd
            for (const name of ["gBattle_BG1_X", "gBattle_BG1_Y", "gBattle_BG2_X", "gBattle_BG2_Y"]) R[name] = 0;
            R.SetGpuReg(REG_WININ, 0x3f3f);
            state = 5;
          }
          break;
        default:
          return sprites.some((sprite) => sprite.callback !== S.SpriteCallbackDummy);
      }
      return true;
    };
  });
}

async function introSlideAnimation(step: IntroSlideAnimationInput, options: RenderAnimationOptions): Promise<RunResult> {
  if (typeof step.partnerBack === "object") return multiIntroAnimation(step, options);
  const assets = options.assets ?? (await loadDefaultBattleAssets());
  const ctx = await createRenderContext(assets, step.scene.versionGroup);
  const layers = ctx.set.intro?.[step.scene.environment ?? "grass"] ?? ctx.set.intro?.grass;
  const field = layers ? await assets.image(layers.field) : null;
  const entry = layers ? await assets.image(layers.entry) : null;
  const terrain = layers?.terrain ?? 0;
  const slide = INTRO_SLIDE[terrain] ?? 3;
  // os treinadores entram como sprites, então saem da cena (e a barra de Poké Balls só aparece depois)
  const trainers: { image: RgbaImage; x: number; y: number; speed: number }[] = [];
  for (const { frames, idle, corner } of await placePlayerTrainers(ctx, step.back, step.partnerBack)) {
    // PlayerHandleDrawTrainerPic / LinkPartnerHandleDrawTrainerPic: x2 = DISPLAY_WIDTH, data[0] = -2
    trainers.push({ image: frames[idle] ?? frames[0]!, x: corner.x, y: corner.y, speed: -2 });
  }
  for (const placed of placeFoeTrainers(step.fronts ?? [])) {
    const file = trainerFrontFile(ctx.set, placed.trainer.pic);
    if (!file) continue;
    // OpponentHandleDrawTrainerPic: x2 = -DISPLAY_WIDTH, data[0] = 2
    const image = await assets.image(file);
    const corner = trainerFrontCorner(ctx, placed.trainer.pic, placed.x, image);
    trainers.push({ image, x: corner.x, y: corner.y, speed: 2 });
  }
  const scene: BattleScene | DoubleBattleScene = isDouble(step.scene)
    ? { ...step.scene, mons: step.fronts ? {} : { foe: step.scene.mons.foe ?? null, foe2: step.scene.mons.foe2 ?? null }, playerTrainer: null, partnerTrainer: null, foeTrainers: null, partyStatus: null }
    : { ...step.scene, player: null, ...(step.fronts ? { foe: null } : {}), playerTrainer: null, foeTrainer: null, partyStatus: null, healthboxes: { player: false, foe: false } };
  return playScripted(scene, options, (machine) => {
    const { R, G, S } = machine;
    if (field && entry) machine.introLayers(field, entry);
    // CB2_InitBattleInternal: tela fechada numa linha no meio, metades do BG3 deslocadas 240 px
    R.gBattle_WIN0H = 240;
    R.gBattle_WIN0V = (80 << 8) | 81;
    R.SetGpuReg(REG_WININ, 0);
    R.SetGpuReg(REG_WINOUT, 0);
    R.gBattle_BG1_X = 0;
    R.gBattle_BG1_Y = 0;
    // gBattleBgTemplates: BG1 com prioridade 0 durante a abertura (por cima dos sprites)
    R.SetGpuReg(REG_BG1CNT, (28 << 8) | 0x8000);
    const buffers = G.gScanlineEffectRegBuffers;
    for (let i = 0; i < 160; i++) {
      buffers[0][i] = i < 80 ? 0xf0 : 0xff10;
      buffers[1][i] = i < 80 ? 0xf0 : 0xff10;
    }
    S.ScanlineEffect_SetParams({ dmaDest: R.intToPtr(REG_ADDR_BG3HOFS, "u16"), dmaControl: SCANLINE_EFFECT_DMACNT_16BIT, initState: 1, unused9: 0 });
    let sliding = false;
    const slideIn = (sprite: { x2: number; data: number[]; callback: unknown }, speed: number) => {
      sprite.x2 = speed > 0 ? -240 : 240;
      sprite.data[0] = speed;
      // SpriteCB_TrainerSlideIn / SpriteCB_MoveWildMonToRight: anda enquanto gIntroSlideFlags & 1 estiver limpo
      sprite.callback = (self: typeof sprite) => {
        if (!sliding) return;
        self.x2 += self.data[0]!;
        if (self.x2 === 0) self.callback = S.SpriteCallbackDummy;
      };
    };
    for (const trainer of trainers) slideIn(G.gSprites[machine.imageSprite(trainer.image, trainer.x, trainer.y)], trainer.speed);
    for (let battler = 0; battler < 4; battler++) {
      const boxId = R.gHealthboxSpriteIds[battler];
      if (boxId < 64) G.gSprites[boxId].invisible = 1;
      if (!(battler & 1) || step.fronts) continue;
      const spriteId = R.gBattlerSpriteIds[battler];
      if (spriteId < 64 && !G.gSprites[spriteId].invisible) slideIn(G.gSprites[spriteId], 2);
    }
    // SpriteCB_EnemyMon: o selvagem entra escurecido (BeginNormalPaletteFade 10/16 para RGB(8, 8, 8))
    if (!step.fronts) {
      S.BeginNormalPaletteFade(WILD_INTRO_PALETTES, 0, 10, 10, WILD_INTRO_FADE);
      S.UpdatePaletteFade();
    }
    S.AnimateSprites();
    S.BuildOamBuffer();
    let state = 0;
    const data = [0, 0, 0, 0, 0, 0, 0];
    return () => {
      if (state === 5) return false;
      if (slide === 1) R.gBattle_BG1_X = (R.gBattle_BG1_X + 6) & 0xffff;
      else if (slide === 3) R.gBattle_BG1_X = (R.gBattle_BG1_X + 8) & 0xffff;
      else {
        if (terrain === TERRAIN_SAND || terrain === TERRAIN_WATER) R.gBattle_BG1_X = (R.gBattle_BG1_X + 8) & 0xffff;
        else if (terrain === TERRAIN_UNDERWATER) R.gBattle_BG1_X = (R.gBattle_BG1_X + 6) & 0xffff;
        if (terrain === TERRAIN_WATER) {
          R.gBattle_BG1_Y = (Math.trunc(cos2(data[6]!) / 512) - 8) & 0xffff;
          data[6] = data[6]! + (data[6]! < 180 ? 4 : 6);
          if (data[6] === 360) data[6] = 0;
        }
      }
      switch (state) {
        case 0:
          if (slide === 2) data[4] = 16;
          if (slide === 3) {
            R.SetGpuReg(REG_BLDCNT, INTRO_BLEND);
            R.SetGpuReg(REG_BLDALPHA, 0x0808);
            R.SetGpuReg(REG_BLDY, 0);
            data[4] = 0x0808;
          }
          data[2] = 1;
          state = 1;
          break;
        case 1:
          if (--data[2]! === 0) {
            state = 2;
            R.SetGpuReg(REG_WININ, 0x3f);
          }
          break;
        case 2:
          R.gBattle_WIN0V = (R.gBattle_WIN0V - 0xff) & 0xffff;
          if ((R.gBattle_WIN0V & 0xff00) === 0x3000) {
            state = 3;
            data[2] = 240;
            data[3] = 32;
            data[5] = 1;
            sliding = true;
          }
          break;
        case 3: {
          if (slide === 1) {
            if (data[3]) data[3]--;
            else if (terrain === TERRAIN_LONG_GRASS) {
              if (R.gBattle_BG1_Y !== 0xffb0) R.gBattle_BG1_Y = (R.gBattle_BG1_Y - 2) & 0xffff;
            } else if (R.gBattle_BG1_Y !== 0xffc8) R.gBattle_BG1_Y = (R.gBattle_BG1_Y - 1) & 0xffff;
          } else if (data[3]) {
            if (--data[3]! === 0 && slide === 2) {
              R.SetGpuReg(REG_BLDCNT, INTRO_BLEND);
              R.SetGpuReg(REG_BLDALPHA, 15);
              R.SetGpuReg(REG_BLDY, 0);
            }
          } else if (data[4]! & (slide === 2 ? 0x1f : 0xf) && --data[5]! === 0) {
            // EVA - 1, EVB + 1: a camada de entrada some aos poucos
            data[4] = data[4]! + 0xff;
            data[5] = slide === 2 ? 4 : 6;
          }
          if (R.gBattle_WIN0V & 0xff00) R.gBattle_WIN0V = (R.gBattle_WIN0V - 0x3fc) & 0xffff;
          if (data[2]) data[2] -= 2;
          const target = buffers[G.gScanlineEffect.srcBuffer];
          for (let i = 0; i < 160; i++) target[i] = (i < 80 ? data[2]! : -data[2]!) & 0xffff;
          if (!data[2]) {
            G.gScanlineEffect.state = 3;
            state = 4;
            machine.clearIntroEntry();
            R.SetGpuReg(REG_BG1CNT, (28 << 8) | 0x8000);
            R.SetGpuReg(REG_BG2CNT, (30 << 8) | 0x4000);
          }
          break;
        }
        case 4:
          // BattleIntroSlideEnd
          R.gBattle_BG1_X = 0;
          R.gBattle_BG1_Y = 0;
          R.gBattle_BG2_X = 0;
          R.gBattle_BG2_Y = 0;
          R.SetGpuReg(REG_BLDCNT, 0);
          R.SetGpuReg(REG_BLDALPHA, 0);
          R.SetGpuReg(REG_BLDY, 0);
          R.SetGpuReg(REG_WININ, 0x3f3f);
          R.SetGpuReg(REG_WINOUT, 0x3f3f);
          state = 5;
          return true;
      }
      if (slide !== 1 && state !== 4) R.SetGpuReg(REG_BLDALPHA, data[4]! & 0xffff);
      return true;
    };
  });
}

/** Barra de Poké Balls de um lado (battle_interface.c CreatePartyStatusSummarySprites). */
export interface PartySummaryInput {
  side: "player" | "foe";
  statuses: BallStatus[];
  /** dois treinadores no lado do oponente (BATTLE_TYPE_MULTI na ordem das bolas) */
  multi?: boolean;
}

/**
 * Barras entrando (CreatePartyStatusSummarySprites com isBattleStart): a cena já traz a mensagem do desafio e as
 * barras entram como sprites (SpriteCB_PartySummaryBar e SpriteCB_PartySummaryBall_OnBattleStart).
 */
export interface PartySummaryAnimationInput {
  kind: "party-summary";
  scene: BattleScene | DoubleBattleScene;
  summaries: PartySummaryInput[];
}

type SummarySprite = { x: number; x2: number; data: number[]; invisible: number; callback: unknown; oam: { objMode: number } };

interface SummarySprites {
  opponent: boolean;
  bar: SummarySprite;
  /** na ordem de ballIconSpritesIds */
  balls: SummarySprite[];
}

/** A barra e as bolas como sprites, nas posições de drawPartySummary (o renderer da imagem parada). */
async function summarySprites(ctx: RenderContext, machine: BattleAnimMachine, input: PartySummaryInput): Promise<SummarySprites> {
  const { bar, balls } = ctx.set.partySummary;
  const y = PARTY_SUMMARY[input.side].y;
  const rect = partySummaryBarRect(input.side, y);
  const barImage = await ctx.assets.image(bar);
  const strip = await ctx.assets.image(balls.file);
  const size = PARTY_SUMMARY.ballSize;
  const sprite = (image: RgbaImage, x: number, y: number) => machine.G.gSprites[machine.imageSprite(image, x, y)] as SummarySprite;
  return {
    opponent: input.side === "foe",
    bar: sprite(rect.flip ? flipHorizontal(barImage) : barImage, rect.x, rect.y),
    balls: partySummaryTiles(input.statuses, input.side, ctx.versionGroup, input.multi).map((tile, i) => {
      const ball = createImage(size, size);
      blit(ball, strip, -tile * size, 0);
      const at = partySummaryBallCorner(input.side, i, y);
      return sprite(ball, at.x, at.y);
    }),
  };
}

/** CreatePartyStatusSummarySprites (isBattleStart): a barra desliza 5 px por quadro e as bolas chegam uma a uma. */
function enterSummary(machine: BattleAnimMachine, sprites: SummarySprites): () => boolean {
  const { opponent, bar, balls } = sprites;
  const dummy = machine.S.SpriteCallbackDummy;
  bar.x2 = opponent ? -100 : 100;
  const speed = opponent ? 5 : -5;
  // SpriteCB_PartySummaryBar
  bar.callback = (self: SummarySprite) => {
    if (self.x2 !== 0) self.x2 += speed;
  };
  balls.forEach((ball, i) => {
    ball.x2 = opponent ? -120 : 120;
    let timer = opponent ? (6 - i) * 7 + 10 : i * 7 + 10;
    let sum = 0;
    // SpriteCB_PartySummaryBall_OnBattleStart: espera, depois acelera (56/16 px por quadro a mais) até parar no lugar
    ball.callback = (self: SummarySprite) => {
      if (timer > 0) {
        timer--;
        return;
      }
      const step = (sum + 56) & 0xffff;
      sum = step & 0xfff0;
      if (opponent) self.x2 = Math.min(0, self.x2 + (step >> 4));
      else self.x2 = Math.max(0, self.x2 - (step >> 4));
      if (self.x2 === 0) self.callback = dummy;
    };
  });
  return () => bar.x2 !== 0 || balls.some((ball) => ball.callback !== dummy);
}

/**
 * Task_HidePartyStatusSummary na abertura (o treinador joga a bola): as bolas saem uma a uma acelerando, a barra
 * também, e tudo some em transparência (BLDALPHA 16/0 até 0/16, 1 passo a cada 2 quadros).
 */
function exitSummary(machine: BattleAnimMachine, sprites: SummarySprites): () => boolean {
  const { R, S } = machine;
  const { opponent, bar, balls } = sprites;
  R.SetGpuReg(REG_BLDCNT, BLDCNT_TGT2_ALL | BLDCNT_EFFECT_BLEND);
  R.SetGpuReg(REG_BLDALPHA, 16);
  for (const sprite of [bar, ...balls]) sprite.oam.objMode = 1;
  for (let i = 0; i < balls.length; i++) {
    const ball = balls[opponent ? balls.length - 1 - i : i]!;
    let timer = 7 * i;
    let sum = 0;
    // SpriteCB_PartySummaryBall_Exit
    ball.callback = (self: SummarySprite) => {
      if (timer > 0) {
        timer--;
        return;
      }
      const step = (sum + 56) & 0xffff;
      sum = step & 0xfff0;
      self.x2 += opponent ? step >> 4 : -(step >> 4);
      if (self.x + self.x2 > 248 || self.x + self.x2 < -8) {
        self.invisible = 1;
        self.callback = S.SpriteCallbackDummy;
      }
    };
  }
  // sEnterSpeed /= 2 e SpriteCB_PartySummaryBar_Exit
  const enter = Math.trunc((opponent ? 5 : -5) / 2);
  let exit = 0;
  bar.callback = (self: SummarySprite) => {
    exit += 32;
    self.x2 += enter > 0 ? exit >> 4 : -(exit >> 4);
    exit &= 0xf;
  };
  let timer = 0;
  let weight = 16;
  let stage = 1;
  return () => {
    if (stage === 1) {
      if (timer++ % 2 === 0 && --weight >= 0) R.SetGpuReg(REG_BLDALPHA, weight | ((16 - weight) << 8));
      if (weight === 0) stage = 2;
      return true;
    }
    if (stage === 2) {
      weight--;
      if (weight === -1) for (const sprite of [bar, ...balls]) sprite.invisible = 1;
      else if (weight === -3) {
        R.SetGpuReg(REG_BLDCNT, 0);
        R.SetGpuReg(REG_BLDALPHA, 0);
        stage = 3;
      }
      return true;
    }
    return false;
  };
}

async function partySummaryAnimation(step: PartySummaryAnimationInput, options: RenderAnimationOptions): Promise<RunResult> {
  const ctx = await createRenderContext(options.assets ?? (await loadDefaultBattleAssets()), step.scene.versionGroup);
  const packs = await loadBattleAnimPacks(step.scene.versionGroup);
  const scene = { ...step.scene, partyStatus: null };
  const machine = new BattleAnimMachine(packs, await buildMachineScene(scene, packs, options));
  machine.versionGroup = step.scene.versionGroup;
  const entering = await Promise.all(step.summaries.map(async (summary) => enterSummary(machine, await summarySprites(ctx, machine, summary))));
  machine.S.AnimateSprites();
  machine.S.BuildOamBuffer();
  return run(machine, Math.max(1, Math.floor(options.frameStep ?? 2)), options.maxFrames ?? 1200, () => entering.some((busy) => busy()));
}

/** pokeball.h POKEBALL_PLAYER_SENDOUT / POKEBALL_OPPONENT_SENDOUT */
const POKEBALL_PLAYER_SENDOUT = 0xff;
const POKEBALL_OPPONENT_SENDOUT = 0xfe;
/** gSprites além de MAX_SPRITES: inerte (não entra em AnimateSprites/BuildOamBuffer) */
const INERT_SPRITE = 255;

/** battle_main.c sPlayerThrowXTranslation: centerToCornerVecX do jogador em cada comando da animação de arremesso (FRLG) */
const PLAYER_THROW_X = [-32, -16, -16, -32, -32];
/** back_pic_anims.h: animação 1 (arremesso) de cada treinador de costas, [quadro, duração] */
const THROW_ANIM_KANTO: [number, number][] = [[1, 20], [2, 6], [3, 6], [4, 24], [0, 1]];
const THROW_ANIM_HOENN: [number, number][] = [[1, 24], [2, 9], [3, 24], [0, 9]];
const THROW_ANIM_RS: [number, number][] = [[0, 24], [1, 9], [2, 24], [0, 9], [3, 50]];

function throwAnim(id: string, versionGroup: BattleRenderVersionGroup): [number, number][] {
  if (/^(red|leaf)(@|$)/.test(id)) return THROW_ANIM_KANTO;
  if (versionGroup === "emerald") return THROW_ANIM_RS;
  return THROW_ANIM_HOENN;
}

/** battle_anim_mons.c InitAnimLinearTranslation + AnimTranslateLinear: deslocamento em x2 depois de n quadros */
function linearOffset(from: number, to: number, duration: number, n: number): number {
  const step = Math.trunc(((to - from) * 256) / duration);
  const moved = (Math.abs(step) * Math.min(n, duration)) >> 8;
  return step < 0 ? -moved : moved;
}

interface SlidingTrainer {
  sprite: { x2: number; invisible: number; oam: { $rgba: RgbaImage } };
  frames: RgbaImage[];
  /** [quadro da folha, duração] (animação de arremesso) ou um quadro fixo */
  anim: [number, number][];
  shift: number[];
  from: number;
  to: number;
  duration: number;
  baseX: number;
}

async function sendOutAnimation(step: SendOutAnimationInput, options: RenderAnimationOptions): Promise<RunResult> {
  const positions = [step.side, ...(step.partner ? [step.partner] : [])];
  const ctx = step.trainer ? await createRenderContext(options.assets ?? (await loadDefaultBattleAssets()), step.scene.versionGroup) : null;
  const trainerImages: { frames: RgbaImage[]; corner: { x: number; y: number }; anim: [number, number][]; shift: number[]; to: number; duration: number }[] = [];
  if (ctx && step.trainer && "back" in step.trainer) {
    const { back, partnerBack } = step.trainer;
    const front = typeof partnerBack === "object";
    for (const [index, { id, frames, x, corner }] of (await placePlayerTrainers(ctx, back, partnerBack)).entries()) {
      const anim: [number, number][] = front ? [[0, 1]] : throwAnim(id, step.scene.versionGroup);
      // PlayerThrowBall_StartAnimLinearTranslation (FRLG) desloca o jogador a cada comando; o parceiro
      // (LinkPartnerHandleIntroTrainerBallThrow) usa StartAnimLinearTranslation sem esse deslocamento
      const shift = index === 0 && step.scene.versionGroup === "firered-leafgreen" ? PLAYER_THROW_X.map((offset) => offset + frames[0]!.width / 2) : anim.map(() => 0);
      // IntroTrainerBallThrow leva x a -40 em 50 quadros
      trainerImages.push({ frames, corner, anim, shift, to: -40 - x, duration: 50 });
    }
  } else if (ctx && step.trainer && "fronts" in step.trainer) {
    for (const placed of placeFoeTrainers(step.trainer.fronts)) {
      const file = trainerFrontFile(ctx.set, placed.trainer.pic);
      if (!file) continue;
      const image = await ctx.assets.image(file);
      // OpponentHandleIntroTrainerBallThrow: x vai a 280 em 35 quadros
      trainerImages.push({ frames: [image], corner: trainerFrontCorner(ctx, placed.trainer.pic, placed.x, image), anim: [[0, 1]], shift: [0], to: 280 - placed.x, duration: 35 });
    }
  }
  const player = !!step.trainer && "back" in step.trainer;
  // Task_StartSendOutAnim: o jogador espera 31 quadros com a animação de arremesso, o parceiro da multi 24
  // (battle_controller_link_partner.c); o oponente manda na hora
  const sendAt = player ? 32 : step.trainer ? 1 : 0;
  const partnerSendAt = player && step.trainer && "back" in step.trainer && step.trainer.partnerBack ? 25 : sendAt;
  const summaryCtx = step.summary ? (ctx ?? (await createRenderContext(options.assets ?? (await loadDefaultBattleAssets()), step.scene.versionGroup))) : null;
  let summary: SummarySprites | null = null;
  const packs = await loadBattleAnimPacks(step.scene.versionGroup);
  const scene = await buildMachineScene(step.scene, packs, options);
  const machine = new BattleAnimMachine(packs, scene);
  machine.versionGroup = step.scene.versionGroup;
  if (summaryCtx && step.summary) summary = await summarySprites(summaryCtx, machine, step.summary);
  return run(machine, Math.max(1, Math.floor(options.frameStep ?? 2)), options.maxFrames ?? 1200, ((machine: BattleAnimMachine) => {
    const { R, G, S } = machine;
    const battlers = positions.map((position) => {
      const battler = BATTLER_ID[position];
      const spriteId = R.gBattlerSpriteIds[battler];
      const boxId = R.gHealthboxSpriteIds[battler];
      return {
        battler,
        sprite: spriteId < 64 ? G.gSprites[spriteId] : null,
        box: boxId < 64 ? G.gSprites[boxId] : null,
        slot: R.sidx(R.gBattleSpritesDataPtr.healthBoxesData, battler),
        state: "waiting" as "waiting" | "ball" | "shiny" | "sliding" | "done",
        mon: (battler & 1 ? R.gEnemyParty : R.gPlayerParty)[battler >> 1],
      };
    }).filter((entry) => entry.sprite);
    if (!battlers.length) return () => false;
    // Emerald: o Pokémon faz a animação de entrada da espécie e só depois dela o sprite volta a SpriteCallbackDummy
    const animates = !!S.BattleAnimateFrontSprite;
    const entered = (entry: (typeof battlers)[number]) => !!entry.slot.finishedShinyMonAnim && (!animates || entry.sprite.callback === S.SpriteCallbackDummy);
    // StartSendOutAnim: o Pokémon começa invisível e a healthbox só aparece depois da bola
    for (const entry of battlers) {
      if (!step.healthboxOnly) entry.sprite.invisible = 1;
      if (entry.box) entry.box.invisible = 1;
    }
    // selvagem vindo da abertura: continua escurecido (SpriteCB_EnemyMon) até a healthbox entrar
    if (step.healthboxOnly) {
      S.BeginNormalPaletteFade(WILD_INTRO_PALETTES, 0, 10, 10, WILD_INTRO_FADE);
      // a abertura já terminou esse fade: BeginNormalPaletteFade ignora um fade novo enquanto outro está ativo
      for (let i = 0; i < 16 && G.gPaletteFade.active; i++) S.UpdatePaletteFade();
      S.TransferPlttBuffer();
    }
    const trainers: SlidingTrainer[] = trainerImages.map((t) => {
      const id = machine.imageSprite(t.frames[t.anim[0]![0]] ?? t.frames[0]!, t.corner.x, t.corner.y);
      return { sprite: G.gSprites[id], frames: t.frames, anim: t.anim, shift: t.shift, from: 0, to: t.to, duration: t.duration, baseX: t.corner.x };
    });
    S.BuildOamBuffer();
    // OpponentHandleIntroTrainerBallThrow / PlayerHandleIntroTrainerBallThrow: Task_HidePartyStatusSummary
    const leaving = summary ? exitSummary(machine, summary) : null;
    const slideIn = (entry: (typeof battlers)[number]) => {
      entry.state = "sliding";
      if (!entry.box) return;
      // SwitchIn_ShowHealthbox: StartHealthboxSlideIn + SetHealthboxSpriteVisible. A barra (data[5]) já faz parte
      // da imagem da healthbox, então a chamada ao callback dela vai para um sprite inerte.
      const bar = entry.box.data[5];
      entry.box.data[5] = INERT_SPRITE;
      G.gSprites[INERT_SPRITE].callback = S.SpriteCallbackDummy;
      S.StartHealthboxSlideIn(entry.battler);
      // SpriteCB_WildMonShowHealthbox: a cor volta junto com a healthbox
      if (step.healthboxOnly) S.BeginNormalPaletteFade(WILD_INTRO_PALETTES, 0, 10, 0, WILD_INTRO_FADE);
      entry.box.data[5] = bar;
      entry.box.invisible = 0;
    };
    return (n) => {
      let busy = false;
      for (const trainer of trainers) {
        if (n >= trainer.duration) {
          // SpriteCB_FreePlayerSpriteLoadMonSprite / SpriteCB_FreeOpponentSprite
          trainer.sprite.invisible = 1;
          continue;
        }
        busy = true;
        let elapsed = n;
        let index = 0;
        while (index < trainer.anim.length - 1 && elapsed >= trainer.anim[index]![1]) elapsed -= trainer.anim[index++]![1];
        trainer.sprite.oam.$rgba = trainer.frames[trainer.anim[index]![0]] ?? trainer.frames[0]!;
        trainer.sprite.x2 = linearOffset(trainer.from, trainer.to, trainer.duration, n) + (trainer.shift[index] ?? 0);
      }
      for (const entry of battlers) {
        if (entry.state === "waiting") {
          busy = true;
          if (n < (entry.battler === BATTLER_ID.player2 ? partnerSendAt : sendAt)) continue;
          if (step.healthboxOnly) {
            S.TryShinyAnimation(entry.battler, entry.mon);
            // SpriteCB_WildMonShowHealthbox: a healthbox entra e, no Emerald, com a cor de volta vem a animação
            slideIn(entry);
            if (animates) entry.sprite.callback = S.SpriteCB_WildMonAnimate;
            continue;
          }
          R.gActiveBattler = entry.battler;
          S.DoPokeballSendOutAnimation(0, entry.battler & 1 ? POKEBALL_OPPONENT_SENDOUT : POKEBALL_PLAYER_SENDOUT);
          entry.state = "ball";
        } else if (entry.state === "ball") {
          busy = true;
          // SwitchIn_TryShinyAnim: com a bola aberta, as estrelinhas do shiny (TryShinyAnimation)
          if (!entry.slot.ballAnimActive) {
            if (!entry.slot.triedShinyMonAnim) S.TryShinyAnimation(entry.battler, entry.mon);
            // a healthbox entra logo (Intro_TryShinyAnimShowHealthbox, com as duas bolas já abertas); só na troca do
            // oponente ela espera as estrelinhas e, no Emerald, o Pokémon parar (SwitchIn_ShowHealthbox)
            if (entry.battler & 1 && !step.trainer) entry.state = "shiny";
            else if (battlers.every((other) => !other.slot.ballAnimActive)) slideIn(entry);
          }
        } else if (entry.state === "shiny") {
          busy = true;
          // SwitchIn_ShowHealthbox espera finishedShinyMonAnim
          if (entry.slot.finishedShinyMonAnim && entered(entry)) {
            if (animates) S.StartSpriteAnim(entry.sprite, 0);
            slideIn(entry);
          }
        } else if (entry.state === "sliding") {
          // SwitchIn_WaitAndEnd: espera a healthbox parar
          if ((!entry.box || entry.box.callback === S.SpriteCallbackDummy) && entered(entry)) entry.state = "done";
          else busy = true;
        }
      }
      if (leaving?.()) busy = true;
      return busy;
    };
  })(machine));
}

async function expAnimation(step: ExpAnimationInput, options: RenderAnimationOptions): Promise<RunResult> {
  const mon = step.scene.player;
  const exp = mon?.exp;
  const size = exp ? exp.nextLevel - exp.levelStart : 0;
  const values = mon && exp && size > 0 ? expBarFrames(size, step.from - exp.levelStart, step.to - exp.levelStart) : [];
  const images = new Map<number, RgbaImage>();
  if (mon && exp) {
    const ctx = await createRenderContext(options.assets ?? (await loadDefaultBattleAssets()), step.scene.versionGroup);
    for (const value of new Set(values)) images.set(value, await healthboxImage(ctx, step.scene, "player", { ...mon, exp: { ...exp, current: exp.levelStart + value } } as SceneMon));
  }
  return playScripted(step.scene, options, (machine) => {
    const boxId = machine.R.gHealthboxSpriteIds[0];
    const box = boxId < 64 ? machine.G.gSprites[boxId] : null;
    return (n) => {
      const value = values[n];
      if (value === undefined) return false;
      const image = images.get(value);
      if (box && image) box.oam.$rgba = image;
      return true;
    };
  });
}

/** RGB(20, 27, 31) de AnimTask_FlashHealthboxOnLevelUp */
const LEVEL_UP_FLASH = [20, 27, 31] as const;

/**
 * Special_LevelUp: AnimTask_FlashHealthboxOnLevelUp mistura a cor 6 da paleta da healthbox com RGB(20, 27, 31)
 * (BlendPalette), subindo 2/16 por quadro até 16 e voltando a 0.
 */
async function levelUpAnimation(step: LevelUpAnimationInput, options: RenderAnimationOptions): Promise<RunResult> {
  const ctx = await createRenderContext(options.assets ?? (await loadDefaultBattleAssets()), step.scene.versionGroup);
  const color = ctx.set.palettes.healthbox[6];
  const coefficients = [2, 4, 6, 8, 10, 12, 14, 16, 14, 12, 10, 8, 6, 4, 2, 0];
  const battler = BATTLER_ID[step.side];
  return playScripted(step.scene, options, (machine) => {
    const boxId = machine.R.gHealthboxSpriteIds[battler];
    const box = boxId < 64 ? machine.G.gSprites[boxId] : null;
    const original = box?.oam.$rgba as RgbaImage | undefined;
    if (!box || !original || !color) return () => false;
    const blended = coefficients.map((coefficient) => {
      if (!coefficient) return original;
      const to = color.map((c, i) => {
        const from = c >> 3;
        const value = from + (((LEVEL_UP_FLASH[i]! - from) * coefficient) >> 4);
        return (value << 3) | (value >> 2);
      });
      const data = Uint8Array.from(original.data);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] && data[i] === color[0] && data[i + 1] === color[1] && data[i + 2] === color[2]) {
          data[i] = to[0]!;
          data[i + 1] = to[1]!;
          data[i + 2] = to[2]!;
        }
      }
      return { ...original, data };
    });
    return (n) => {
      const image = blended[n];
      if (!image) return false;
      box.oam.$rgba = image;
      return true;
    };
  });
}

export interface RenderedSequence {
  gif: Buffer;
  frames: number;
  gameFrames: number;
  /** Motivo do fallback de cada passo animado (null = script rodou). */
  fallbacks: (string | null)[];
}

/**
 * Vários passos num GIF só (um turno inteiro: golpes, atributos, status), na ordem dada. loop = 1 toca uma vez e
 * para no último quadro; 0 repete para sempre.
 */
export async function renderAnimationSequence(steps: SequenceStep[], options: RenderAnimationOptions & { loop?: number } = {}): Promise<RenderedSequence> {
  const scale = Math.max(1, Math.floor(options.scale ?? 3));
  const { body, frames, gameFrames, fallbacks } = await renderSequenceBody(steps, options);
  return { gif: gifContainer([body], scale, options.loop ?? 0), frames, gameFrames, fallbacks };
}

/**
 * Os quadros dos passos já codificados como blocos de GIF, sem cabeçalho: cada passo de um turno pode rodar numa
 * thread e os pedaços se juntam depois com gifContainer.
 */
export async function renderSequenceBody(steps: SequenceStep[], options: RenderAnimationOptions = {}): Promise<{ body: Buffer; frames: number; gameFrames: number; fallbacks: (string | null)[] }> {
  const frames: RgbaImage[] = [];
  const durations: number[] = [];
  const fallbacks: (string | null)[] = [];
  let gameFrames = 0;
  for (const step of steps) {
    if (step.kind === "still") {
      const image = isDouble(step.scene) ? await composeDoubleBattleScene(step.scene, options) : await composeBattleScene(step.scene, options);
      frames.push(image);
      durations.push(Math.max(1, step.frames));
      gameFrames += Math.max(1, step.frames);
      continue;
    }
    if (step.kind === "evolution") {
      const result = await evolutionAnimation(step, options);
      frames.push(...result.frames);
      durations.push(...result.durations);
      gameFrames += result.gameFrames;
      continue;
    }
    if (step.kind === "hp" || step.kind === "faint" || step.kind === "send-out" || step.kind === "exp" || step.kind === "level-up" || step.kind === "intro-slide" || step.kind === "party-summary") {
      const result =
        step.kind === "party-summary"
          ? await partySummaryAnimation(step, options)
          : step.kind === "intro-slide"
          ? await introSlideAnimation(step, options)
          : step.kind === "hp"
          ? await hpAnimation(step, options)
          : step.kind === "faint"
            ? await faintAnimation(step, options)
            : step.kind === "send-out"
              ? await sendOutAnimation(step, options)
              : step.kind === "exp"
                ? await expAnimation(step, options)
                : await levelUpAnimation(step, options);
      frames.push(...result.frames);
      durations.push(...result.durations);
      gameFrames += result.gameFrames;
      continue;
    }
    const launch = step.kind === "move" ? await moveLauncher(step) : generalLauncher(step);
    const target = step.kind === "move" ? step.target : (step.target ?? step.attacker);
    const { result, fallback } = await play(step.scene, step.versionGroup, options, target, launch);
    frames.push(...result.frames);
    durations.push(...result.durations);
    gameFrames += result.gameFrames;
    fallbacks.push(fallback);
  }
  if (!frames.length) throw new Error("Sequência de animação vazia");
  const body = encodeGifFrames(frames, durations, Math.max(1, Math.floor(options.scale ?? 3)));
  return { body, frames: frames.length, gameFrames, fallbacks };
}

/** Nomes disponíveis em renderGeneralAnimation (labels do decomp sem prefixo). */
export async function listGeneralAnimations(versionGroup: BattleRenderVersionGroup): Promise<{ general: string[]; special: string[]; status: string[] }> {
  const { data } = await loadBattleAnimPacks(versionGroup);
  const strip = (names: string[] | undefined) => (names ?? []).map((n) => n.replace(/^(General|Special|Status)_/, ""));
  return { general: strip(data.tableNames.gBattleAnims_General), special: strip(data.tableNames.gBattleAnims_Special), status: strip(data.tableNames.gBattleAnims_StatusConditions) };
}
