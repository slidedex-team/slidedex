import type { TrainerBattleView } from "../../domain/battle/trainer.js";
import type { BattlerId, BattleView, BattlerViewOf, Side } from "../../domain/battle/types.js";
import type { SpriteVersionGroup } from "../../domain/games.js";
import type { GrowthRate } from "../../domain/gamedata.js";
import type { PokemonType } from "../../domain/types.js";
import type { BattleRenderVersionGroup } from "./assets.js";
import type { DoubleBattleScene, DoublePartyStatus, DoubleScenePosition } from "./double.js";
import { renderBattleScene, type BattleScene, type RenderBattleOptions, type SceneMon, type SceneMove, type ScenePartyStatus, type SceneTextbox } from "./scene.js";
import type { SceneTrainer } from "./trainer.js";

// O que o adaptador precisa do GameData (nomes/tipos de golpes e curva de experiência).
export interface BattleViewData {
  move(query: string): { displayName: string; type: PokemonType } | undefined;
  species(query: number): { growthRate: GrowthRate } | undefined;
  experienceForLevel(growthRate: GrowthRate, level: number): number;
}

export interface BattleViewSceneOptions {
  versionGroup: SpriteVersionGroup;
  environment?: string;
  data: BattleViewData;
  textbox?: SceneTextbox | { mode: "moves"; cursor?: number };
  foeCaught?: boolean;
  wild?: boolean;
  playerTrainer?: string | null;
  foeTrainer?: SceneTrainer | null;
  partyStatus?: ScenePartyStatus | null;
  ball?: BattleScene["ball"];
  gameCase?: boolean;
}

// Ruby/Sapphire usa a mesma interface de batalha do Emerald.
export function battleRenderVersionGroup(versionGroup: SpriteVersionGroup): BattleRenderVersionGroup {
  return versionGroup === "firered-leafgreen" ? "firered-leafgreen" : "emerald";
}

function sceneMon(battler: BattlerViewOf<string>): SceneMon {
  return {
    species: battler.species,
    form: battler.form,
    name: battler.name,
    level: battler.level,
    gender: battler.gender,
    shiny: battler.shiny,
    ...(battler.personality !== undefined ? { personality: battler.personality } : {}),
    ...(battler.nature ? { nature: battler.nature } : {}),
    hp: battler.hp,
    maxHp: battler.maxHp,
    status: battler.status,
    ...(battler.ball ? { ball: battler.ball } : {}),
    partyIndex: battler.partyIndex,
    ...(battler.substitute ? { substitute: true } : {}),
    ...(battler.ghost === "hidden" ? { ghost: true } : {}),
  };
}

function sceneMoves(data: Pick<BattleViewData, "move">, battler: BattlerViewOf<string>): SceneMove[] {
  return battler.moves.map((slot) => {
    const move = data.move(slot.move);
    return { name: move?.displayName ?? slot.move, type: move?.type ?? "normal", pp: slot.pp, maxPp: slot.maxPp };
  });
}

export function battleSceneFromView(view: BattleView, options: BattleViewSceneOptions): BattleScene {
  const { data } = options;
  const player = view.player;
  const growth = data.species(player.species)?.growthRate;
  const exp = growth
    ? { current: player.experience, levelStart: data.experienceForLevel(growth, player.level), nextLevel: data.experienceForLevel(growth, Math.min(100, player.level + 1)) }
    : undefined;
  let textbox: SceneTextbox | undefined;
  if (options.textbox?.mode === "moves" && !("moves" in options.textbox)) {
    textbox = {
      mode: "moves",
      cursor: options.textbox.cursor,
      moves: sceneMoves(data, player),
    };
  } else {
    textbox = options.textbox as SceneTextbox | undefined;
  }
  // Safari Zone: nenhum Pokémon do jogador em campo, só o treinador de costas
  const safari = Boolean(view.safari);
  return {
    versionGroup: battleRenderVersionGroup(options.versionGroup),
    environment: options.environment,
    player: safari ? null : { ...sceneMon(player), exp },
    foe: sceneMon(view.foe),
    wild: options.wild ?? true,
    foeCaught: options.foeCaught,
    playerTrainer: options.playerTrainer ?? (safari ? (options.versionGroup === "firered-leafgreen" ? "red" : "brendan") : undefined),
    ...(safari ? { healthboxes: { player: false } } : {}),
    ...(options.foeTrainer !== undefined && { foeTrainer: options.foeTrainer }),
    ...(options.partyStatus !== undefined && { partyStatus: options.partyStatus }),
    ball: options.ball,
    textbox,
    gameCase: options.gameCase,
  };
}

export function renderBattleView(view: BattleView, options: BattleViewSceneOptions & RenderBattleOptions): Promise<Buffer> {
  return renderBattleScene(battleSceneFromView(view, options), options);
}

export interface DoubleViewSceneOptions {
  versionGroup: SpriteVersionGroup;
  environment?: string;
  data: Pick<BattleViewData, "move">;
  /** Lado de quem vê: "foe" desenha do ponto de vista do outro time (os Pokémon dele de costas, embaixo). */
  perspectiveSide?: Side;
  /** Posição do motor que está escolhendo (só vale se for do lado de quem vê). */
  active?: BattlerId | null;
  /** "moves" com position monta o menu com os golpes dessa posição (e a torna a ativa se active não vier). */
  textbox?: SceneTextbox | { mode: "moves"; position: BattlerId; cursor?: number };
  playerTrainer?: string | null;
  foeTrainers?: SceneTrainer[] | null;
  partyStatus?: DoublePartyStatus | null;
  gameCase?: boolean;
}

// Posição do motor -> posição na tela. Do ponto de vista do lado "foe", o foe (B_POSITION_OPPONENT_LEFT) vira o
// player (B_POSITION_PLAYER_LEFT) e assim por diante: a esquerda de cada treinador continua a esquerda dele.
const SWAPPED: Record<BattlerId, DoubleScenePosition> = { player: "foe", foe: "player", player2: "foe2", foe2: "player2" };

export function doubleScenePosition(battler: BattlerId, perspectiveSide: Side = "player"): DoubleScenePosition {
  return perspectiveSide === "player" ? battler : SWAPPED[battler];
}

/** Batalha simples entre treinadores (Colosseum): o lado de quem vê embaixo, de costas, e o outro de frente. */
export function singleSceneFromTrainerView(view: TrainerBattleView, options: DoubleViewSceneOptions): BattleScene {
  const perspective = options.perspectiveSide ?? "player";
  const own: BattlerId = perspective === "player" ? "player" : "foe";
  const other: BattlerId = perspective === "player" ? "foe" : "player";
  const mine = view.positions[own];
  const theirs = view.positions[other];
  let textbox: SceneTextbox | undefined;
  if (options.textbox?.mode === "moves" && "position" in options.textbox) {
    const battler = view.positions[options.textbox.position];
    textbox = { mode: "moves", cursor: options.textbox.cursor, moves: battler ? sceneMoves(options.data, battler) : [] };
  } else {
    textbox = options.textbox as SceneTextbox | undefined;
  }
  return {
    versionGroup: battleRenderVersionGroup(options.versionGroup),
    environment: options.environment,
    player: mine ? sceneMon(mine) : null,
    foe: theirs ? sceneMon(theirs) : null,
    wild: false,
    textbox,
    gameCase: options.gameCase,
  };
}

export function doubleSceneFromTrainerView(view: TrainerBattleView, options: DoubleViewSceneOptions): DoubleBattleScene {
  const perspective = options.perspectiveSide ?? "player";
  const mons: DoubleBattleScene["mons"] = {};
  for (const [battler, position] of Object.entries(view.positions) as [BattlerId, TrainerBattleView["positions"][BattlerId]][]) {
    mons[doubleScenePosition(battler, perspective)] = position ? sceneMon(position) : null;
  }
  let textbox: SceneTextbox | undefined;
  let activeBattler = options.active;
  if (options.textbox?.mode === "moves" && "position" in options.textbox) {
    const battler = view.positions[options.textbox.position];
    textbox = { mode: "moves", cursor: options.textbox.cursor, moves: battler ? sceneMoves(options.data, battler) : [] };
    activeBattler ??= options.textbox.position;
  } else {
    textbox = options.textbox as SceneTextbox | undefined;
  }
  const activePosition = activeBattler ? doubleScenePosition(activeBattler, perspective) : null;
  return {
    versionGroup: battleRenderVersionGroup(options.versionGroup),
    environment: options.environment,
    mons,
    active: activePosition === "player" || activePosition === "player2" ? activePosition : null,
    ...(options.playerTrainer !== undefined && { playerTrainer: options.playerTrainer }),
    ...(options.foeTrainers !== undefined && { foeTrainers: options.foeTrainers }),
    ...(options.partyStatus !== undefined && { partyStatus: options.partyStatus }),
    textbox,
    gameCase: options.gameCase,
  };
}
