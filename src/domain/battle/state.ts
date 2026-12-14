import type { PokemonInstance } from "../pokemon/types.js";
import type { BattleEnvironment, BattleOutcome, BattleStat, BattlerId, BattleView, Side } from "./types.js";
import type { SpriteVersionGroup } from "../games.js";
import type { PokemonType } from "../types.js";
import type { TransformState } from "./battlemon.js";
import type { MultiTurnField, MultiTurnVolatile } from "./effects/multiturn-state.js";

export const BATTLE_STATS: readonly BattleStat[] = ["attack", "defense", "speed", "spAttack", "spDefense", "accuracy", "evasion"];
export const MIN_STAT_STAGE = -6;
export const MAX_STAT_STAGE = 6;

export type Weather = NonNullable<BattleView["weather"]>;

export interface WrapState {
  turns: number;
  move: string;
  by: BattlerId;
}

export interface VolatileState {
  stages: Record<BattleStat, number>;
  confusion: number;
  flinched: boolean;
  focusEnergy: boolean;
  seededBy: BattlerId | null;
  wrap: WrapState | null;
  protected: boolean;
  endured: boolean;
  protectUses: number;
  lastMove: string | null;
  toxicCounter: number;
  firstTurn: number;
  truant: boolean;
  minimized: boolean;
  defenseCurl: boolean;
  cursed: boolean;
  trappedBy: BattlerId | null;
  transform: TransformState | null;
  mimicked: Record<number, { move: string; pp: number }>;
  types: [PokemonType, PokemonType] | null;
  ability: string | null;
  substituteHp: number;
  physicalDmg: number;
  physicalBy: BattlerId | null;
  specialDmg: number;
  specialBy: BattlerId | null;
  bounceMove: boolean;
  stealMove: boolean;
  lastPrintedMove: string | null;
  lastLandedMove: string | null;
  lastHitByType: PokemonType | null;
  lastTakenMove: string | null;
  mudSport: boolean;
  waterSport: boolean;
  formOverride: string | null;
  flashFire: boolean;
  choicedMove: string | null;
  infatuatedWith: BattlerId | null;
  multiturn?: MultiTurnVolatile;
  /** gProtectStructs.helpingHand: o golpe deste turno causa 1,5x. */
  helpingHand?: boolean;
  /** gBattleStruct->moveTarget: último alvo escolhido (golpes travados continuam nele). */
  moveTarget?: BattlerId | null;
}

export interface SideConditions {
  reflect: number;
  lightScreen: number;
  mist: number;
  safeguard: number;
  spikes?: number;
  /** gSideTimers.followmeTimer/followmeTarget: quem atrai os golpes neste turno. */
  followMe?: BattlerId | null;
}

export interface WeatherState {
  kind: Weather;
  turns: number;
  permanent: boolean;
}

export type Awaiting = BattleView["awaiting"];

export interface PendingMoveLearn {
  partyIndex: number;
  move: string;
}

/** Ação escolhida por um batalhador. "run" é fuga na selvagem e desistência entre treinadores. */
export type QueuedAction =
  | { side: BattlerId; kind: "move"; slot: number | null; move: string; target?: BattlerId | null; skipped?: boolean }
  | { side: BattlerId; kind: "switch"; partyIndex: number; skipped?: boolean }
  | { side: BattlerId; kind: "item"; item: string; partyIndex: number | null; moveIndex: number | null; skipped?: boolean }
  | { side: BattlerId; kind: "run"; skipped?: boolean };

export interface TurnProgress {
  actions: QueuedAction[];
  next: number;
  priorities: Partial<Record<BattlerId, number>>;
  phase: "actions" | "end-turn" | "cleanup";
  /** Quem ocupava cada posição no início do turno ("treinador:índice"); substitutos não agem no turno. */
  occupants?: Partial<Record<BattlerId, string>>;
}

/** Estado comum a qualquer batalha: o que o BattleCore e os efeitos usam. */
export interface FieldState {
  version: 1;
  rng: number;
  randomTurnNumber: number;
  turn: number;
  started: boolean;
  progress: TurnProgress | null;
  versionGroup: SpriteVersionGroup;
  environment: BattleEnvironment;
  /** Só as posições da batalha existem (na simples, "player" e "foe"). */
  volatile: Record<BattlerId, VolatileState>;
  sides: Record<Side, SideConditions>;
  weather: WeatherState | null;
  usedHeldItems: Partial<Record<BattlerId, string | null>>;
  /** gWishFutureKnock.knockedOffMons: chaves de equipe (knockKey) por lado. */
  knockedOff: Record<Side, number[]>;
  /** Baton Pass pendente; sem battler = "player" (selvagem). */
  batonPass: { foeTrappedBy: BattlerId | null; battler?: BattlerId } | null;
  multiturn?: MultiTurnField;
}

/** Batalha selvagem 1x1 (formato salvo no banco, versão 1). */
export interface BattleState extends FieldState {
  kind?: undefined;
  expGiven: boolean;
  playerOtId: number | null;
  wildAlreadyCaught: boolean;
  party: PokemonInstance[];
  active: number;
  wild: PokemonInstance;
  bag: Record<string, number>;
  consumed: Record<string, number>;
  sleepTurns: { party: number[]; foe: number };
  participants: number[];
  runTries: number;
  awaiting: Awaiting;
  pendingMoves: PendingMoveLearn[];
  outcome: BattleOutcome | null;
  paydayMoney?: number;
  moneyMultiplier?: number;
}

/** "double": um treinador por lado com 2 Pokémon em campo; "multi": dois treinadores por lado, um Pokémon cada. */
export type BattleFormat = "double" | "multi";

export interface TrainerSlotState {
  id: string;
  name: string;
  side: Side;
  party: PokemonInstance[];
  sleepTurns: number[];
  bag: Record<string, number>;
  consumed: Record<string, number>;
}

/** Quem ocupa uma posição: índice do treinador em trainers e da equipe dele. */
export interface PositionState {
  trainer: number;
  partyIndex: number;
}

export interface TrainerBattleRules {
  /** Link battles não permitem itens da mochila: só com a regra ligada. */
  bagItems: boolean;
}

export type TrainerBattleOutcome =
  | { type: "won"; winner: Side; reason: "knockout" | "forfeit"; forfeitedBy?: string[] }
  | { type: "draw"; reason: "knockout" | "forfeit"; forfeitedBy?: string[] };

/** Batalha entre treinadores (dupla ou multi). */
export interface TrainerBattleState extends FieldState {
  kind: "trainer";
  format: BattleFormat;
  rules: TrainerBattleRules;
  trainers: TrainerSlotState[];
  /** Dono fixo (índice em trainers) de cada posição. */
  owners: Record<BattlerId, number>;
  /** Pokémon em cada posição; null = posição vazia (gAbsentBattlerFlags). */
  positions: Record<BattlerId, PositionState | null>;
  /** Ações já escolhidas neste turno. */
  choices: Partial<Record<BattlerId, QueuedAction>>;
  /** Posições que precisam mandar um Pokémon (desmaio ou Baton Pass), em ordem de índice. */
  switchRequests: BattlerId[];
  /** Substituições já escolhidas. */
  switchChoices: Partial<Record<BattlerId, number>>;
  awaiting: "action" | "switch" | "finished";
  outcome: TrainerBattleOutcome | null;
}

export type AnyBattleState = BattleState | TrainerBattleState;

export function isTrainerState(state: AnyBattleState): state is TrainerBattleState {
  return state.kind === "trainer";
}

export function isWildState(state: AnyBattleState): state is BattleState {
  return state.kind !== "trainer";
}

export function freshVolatile(): VolatileState {
  return {
    stages: { attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0, accuracy: 0, evasion: 0 },
    confusion: 0,
    flinched: false,
    focusEnergy: false,
    seededBy: null,
    wrap: null,
    protected: false,
    endured: false,
    protectUses: 0,
    lastMove: null,
    toxicCounter: 0,
    firstTurn: 2,
    truant: false,
    minimized: false,
    defenseCurl: false,
    cursed: false,
    trappedBy: null,
    transform: null,
    mimicked: {},
    types: null,
    ability: null,
    substituteHp: 0,
    physicalDmg: 0,
    physicalBy: null,
    specialDmg: 0,
    specialBy: null,
    bounceMove: false,
    stealMove: false,
    lastPrintedMove: null,
    lastLandedMove: null,
    lastHitByType: null,
    lastTakenMove: null,
    mudSport: false,
    waterSport: false,
    formOverride: null,
    flashFire: false,
    choicedMove: null,
    infatuatedWith: null,
  };
}

export function freshSide(): SideConditions {
  return { reflect: 0, lightScreen: 0, mist: 0, safeguard: 0 };
}

export const BATTLER_IDS: readonly BattlerId[] = ["player", "foe", "player2", "foe2"];

export function sideOf(battler: BattlerId): Side {
  return battler === "player" || battler === "player2" ? "player" : "foe";
}

/** BATTLE_OPPOSITE: a posição em frente (mesmo flanco, outro lado). */
export function opposite(battler: Side): Side;
export function opposite(battler: BattlerId): BattlerId;
export function opposite(battler: BattlerId): BattlerId {
  switch (battler) {
    case "player":
      return "foe";
    case "foe":
      return "player";
    case "player2":
      return "foe2";
    case "foe2":
      return "player2";
  }
}

/** BATTLE_PARTNER: a outra posição do mesmo lado. */
export function partnerOf(battler: BattlerId): BattlerId {
  switch (battler) {
    case "player":
      return "player2";
    case "player2":
      return "player";
    case "foe":
      return "foe2";
    case "foe2":
      return "foe";
  }
}

export function otherSide(side: Side): Side {
  return side === "player" ? "foe" : "player";
}

/** Batalhadores presentes em ordem de índice (0..3); posições vazias ficam de fora. */
export function battlersOf(state: AnyBattleState): BattlerId[] {
  if (!isTrainerState(state)) return ["player", "foe"];
  return BATTLER_IDS.filter((battler) => state.positions[battler] !== null);
}
