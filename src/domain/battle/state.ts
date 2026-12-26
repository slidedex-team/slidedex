import type { PokemonInstance } from "../pokemon/types.js";
import type { BattleEnvironment, BattleOutcome, BattleStat, BattlerId, BattleView, FieldWeather, Ghost, Pokeblock, Side } from "./types.js";
import type { SpriteVersionGroup } from "../games.js";
import type { StatBlock } from "../stats.js";
import type { PokemonType } from "../types.js";
import type { TransformState } from "./battlemon.js";
import type { MultiTurnField, MultiTurnVolatile } from "./effects/multiturn-state.js";
import type { AiDialect } from "./ai/constants.js";
import type { HoldEffect } from "./data.js";
import type { RaidState } from "./raid.js";
import type { BattleResults } from "./results.js";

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
  /** gLastHitBy: quem acertou este batalhador por último (MOVEEND_UPDATE_LAST_MOVES); null = 0xFF. */
  lastHitBy?: BattlerId | null;
  /** gLastResultingMoves: o golpe que de fato rodou (o chamado por Sleep Talk/Metronome); null = MOVE_NONE/UNAVAILABLE. */
  lastResultingMove?: string | null;
  /** gBattleStruct->lastTakenMoveFrom[este][atacante]: o último golpe de Mirror Move recebido de cada batalhador. */
  lastTakenMoveFrom?: Partial<Record<BattlerId, string>>;
  /** Contagem de sono que ficou na equipe: Snore e Sleep Talk só descontam a de campo (AtkCanceller_UnableToUseMove, effect 0). */
  partySleepTurns?: number;
  /** Atributos de gBattleMons que não acompanharam a equipe (Cmd_getexp, battle_script_commands.c:3317-3346); valem até sair de campo. */
  heldStats?: Partial<Omit<StatBlock, "hp">>;
}

/** O que gBattleMons ainda guarda de quem desmaiou e deixou a posição vazia: GetWhoStrikesFirst continua comparando com ele. */
export interface AbsentBattler {
  speed: number;
  moves: string[];
  /** Cmd_getexp (battle_script_commands.c:3374) apaga a habilidade e o item de quem desmaiou; null = apagados. */
  kept: { ability: string; hold: HoldEffect } | null;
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
  | { side: BattlerId; kind: "move"; slot: number | null; move: string; target?: BattlerId | null; /** palaceUnableToUseMove: no Battle Palace, o Pokémon não consegue usar o golpe. */ unable?: { key: string; params: Record<string, string | number> }; skipped?: boolean }
  | { side: BattlerId; kind: "switch"; partyIndex: number; skipped?: boolean }
  | { side: BattlerId; kind: "item"; item: string; partyIndex: number | null; moveIndex: number | null; skipped?: boolean }
  | { side: BattlerId; kind: "run"; skipped?: boolean };

export interface TurnProgress {
  actions: QueuedAction[];
  next: number;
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
  /** O save é de Ruby ou Sapphire: o Pickup usa a tabela deles. */
  rubySapphire?: true;
  environment: BattleEnvironment;
  /** GetCurrentRegionMapSectionId: onde a batalha acontece (o metLocation igual soma +1 nos ganhos de amizade). */
  location?: string;
  /** O clima do mapa, até o começo do primeiro turno (TryDoEventsBeforeFirstTurn). */
  fieldWeather?: FieldWeather;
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
  /** gBattleStruct->chosenMovePositions: a última posição de golpe escolhida; Struggle e golpe travado não mudam. */
  chosenSlots?: Partial<Record<BattlerId, number>>;
  /** gBattleResults do Emerald (results.ts). */
  results?: BattleResults;
  /** Na dupla, quem desmaiou por último em cada posição (só conta com ela vazia). */
  absent?: Partial<Record<BattlerId, AbsentBattler>>;
}

/** Batalha selvagem 1x1 (formato salvo no banco, versão 1). */
export function isFirstBattle(state: AnyBattleState): boolean {
  return !isTrainerState(state) && state.firstBattle === true;
}

export interface SafariState {
  balls: number;
  catchFactor: number;
  escapeFactor: number;
  rock: number;
  bait: number;
  /** Safari do Emerald: safariGoNearCounter */
  goNear?: number;
  /** Safari do Emerald: safariPkblThrowCounter */
  pokeblockThrows?: number;
  /** Safari do Emerald: os Pokéblocks do estojo do jogador */
  pokeblocks?: Pokeblock[];
}

export interface BattleState extends FieldState {
  kind?: undefined;
  expGiven: boolean;
  playerOtId: number | null;
  /** EXP em Dobro (evento do SlideDex): toda EXP da batalha vale isto vezes (ausente = 1). */
  expBonus?: number;
  /** insígnias do jogador (obediência dos Pokémon de outro treinador); ausente = não checa */
  playerBadges?: boolean[];
  wildAlreadyCaught: boolean;
  /** BATTLE_TYPE_GHOST (e GHOST_UNVEILED com a Silph Scope) */
  ghost?: Ghost;
  /** IsPlayerPartyAndPokemonStorageFull no começo da batalha: a bola é recusada (BattleUseFunc_PokeBallEtc, BattleScript_PrintFullBox) */
  boxFull?: true;
  /** BATTLE_TYPE_SAFARI: gNumSafariBalls e os contadores do gBattleStruct (safariCatchFactor, safariEscapeFactor, pedra e isca) */
  safari?: SafariState;
  /** BATTLE_TYPE_ROAMER: o cão lendário (AI_SCRIPT_ROAMING) tenta fugir todo turno. */
  roamer?: true;
  /** VARIOUS_SET_TELEPORT_OUTCOME (Emerald): quem acabou a batalha com Teleport, Roar ou Whirlwind (B_OUTCOME_PLAYER_TELEPORTED ou B_OUTCOME_MON_TELEPORTED). */
  teleportedBy?: Side;
  /** BATTLE_TYPE_FIRST_BATTLE: o Zigzagoon que corre atrás do Prof. Birch. Sem acerto crítico, sem fuga e com a AI_FirstBattle. */
  firstBattle?: true;
  /** BATTLE_HISTORY->abilities[0] na batalha do cão lendário: a habilidade do jogador que a IA conhece (o Emerald a esquece quando o jogador troca). */
  aiAbility?: string;
  /** BATTLE_TYPE_PIKE e BATTLE_TYPE_PYRAMID: o selvagem do Battle Frontier, que não dá EXP. */
  frontier?: FrontierFacility;
  pyramid?: PyramidRules;
  /** Aparição do servidor (SlideDex): o id; o HP e o status com que ele sai da batalha voltam para ela. */
  sighting?: string;
  /** Raid do servidor (SlideDex): o chefe tem várias barras de HP, divididas com as batalhas dos outros, e não pode ser capturado. */
  raid?: RaidState;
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

/**
 * "double": um treinador por lado com 2 Pokémon em campo; "multi": dois treinadores por lado, um Pokémon cada;
 * "single": 1x1 (só contra treinador NPC).
 */
export type BattleFormat = "double" | "multi" | "single";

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
  awaiting: TrainerAwaiting;
  outcome: TrainerBattleOutcome | null;
  /** Só na batalha contra treinador NPC (sem isso é link battle). */
  npc?: NpcState;
}

/** "shift" e "move-learn" só acontecem contra NPC. */
export type TrainerAwaiting = "action" | "switch" | "shift" | "move-learn" | "finished";

/** BATTLE_HISTORY (gBattleResources->battleHistory) da IA. */
export interface AiHistory {
  /** usedMoves como 32 u16: Emerald usa [batalhador * 8 + i] (i < 4); FRLG usa [(batalhador >> 1) * 8 + i] (i < 8). */
  usedMoves: number[];
  /** abilities[]: Emerald por batalhador; FRLG só o índice 0 (lado do jogador). */
  abilities: number[];
  /** itemEffects[] (HOLD_EFFECT_*), com a mesma divisão de abilities. */
  itemEffects: number[];
  /** trainerItems[] (nomes); usado vira null (ITEM_NONE). */
  trainerItems: (string | null)[];
  itemsNo: number;
}

export interface NpcBattleResult {
  /** B_OUTCOME_WON; B_OUTCOME_DREW conta como derrota (BattleScript_LocalBattleLost). */
  victory: boolean;
  drew: boolean;
  /** Cmd_getmoneyreward: prêmio base x gBattleStruct->moneyMultiplier (0 na derrota). */
  prizeMoney: number;
  /** Cmd_givepaydaymoney: gPaydayMoney x moneyMultiplier (0 na derrota). */
  paydayMoney: number;
}

/** Estado exclusivo da batalha contra treinador NPC (IA da Gen 3, EXP, prêmio, pergunta de troca). */
export interface NpcState {
  /** Índices em trainers: o jogador e o NPC. */
  player: number;
  trainer: number;
  /** gTrainerBattleOpponent_B (BATTLE_TYPE_TWO_OPPONENTS, só no Emerald): dono do Pokémon da direita do oponente. */
  trainer2?: number;
  /** gPartnerTrainerId (BATTLE_TYPE_INGAME_PARTNER, só no Emerald): o Steven, dono do Pokémon da direita do jogador, controlado pela IA. */
  partner?: number;
  dialect: AiDialect;
  /** gTrainers[].aiFlags já convertido para os bits do dialeto. */
  aiFlags: number;
  history: AiHistory;
  /** gBattleStruct->monToSwitchIntoId (ausente = PARTY_SIZE = nenhum); zerado em BattleTurnPassed. */
  monToSwitchInto: Partial<Record<BattlerId, number>>;
  /**
   * gBattleStruct->AI_monToSwitchIntoId, indexado como no decomp (Emerald: batalhador; FRLG: posição >> 1).
   * Ausente = PARTY_SIZE. Só OpponentHandleChoosePokemon o zera, então sobrevive à troca voluntária.
   */
  aiMonToSwitchInto: Record<number, number>;
  /** gCurrentMove (id): o golpe da ação atual; 0 depois de HandleAction_ActionFinished e no fim do turno. */
  currentMove: number;
  /** Quem agiu por último (para HandleAction_ActionFinished limpar monToSwitchIntoId dele). */
  lastActor: BattlerId | null;
  /** gSentPokesToOpponent[flanco]: bits da equipe do jogador que enfrentaram cada flanco inimigo. */
  sentPokes: [number, number];
  /** gBattleStruct->givenExpMons: índices (partySlot) da equipe do NPC que já deram EXP. */
  expGiven: number[];
  /** HITMARKER_PLAYER_FAINTED */
  playerFainted: boolean;
  pendingMoves: PendingMoveLearn[];
  /** HandleFaintedMonActions em andamento: etapa (EXP ou substituição) e o próximo batalhador (0..3). */
  faint: { stage: "exp" | "handle"; index: number } | null;
  /** Item escolhido pela IA (gBattleStruct->AI_itemType / AI_itemFlags) até a ação rodar. */
  aiItems: Partial<Record<BattlerId, { type: string; flags: number }>>;
  /** Pedido de substituto do jogador vindo de HandleFaintedMonActions (sem isso o pedido é de Baton Pass). */
  faintSwitch: BattlerId | null;
  /** Pergunta "vai trocar de Pokémon?" (BattleScript_HandleFaintedMon, STRINGID_ENEMYABOUTTOSWITCHPKMN). */
  shift: { battler: BattlerId; partyIndex: number } | null;
  /** OPTIONS_BATTLE_STYLE_SHIFT/SET: no SET não há pergunta. */
  battleStyle: "shift" | "set";
  /** Prêmio base do treinador (sem Amulet Coin): 4 x nível do último Pokémon x (dupla ? 2 : 1) x gTrainerMoneyTable. */
  prizeMoney: number;
  /** gBattleStruct->moneyMultiplier (2 com Amulet Coin). */
  moneyMultiplier: number;
  /** gPaydayMoney */
  paydayMoney: number;
  playerOtId: number | null;
  /** EXP em Dobro (evento do SlideDex): toda EXP da batalha vale isto vezes (ausente = 1). */
  expBonus?: number;
  /** insígnias do jogador (obediência dos Pokémon de outro treinador); ausente = não checa */
  playerBadges?: boolean[];
  /** BATTLE_TYPE_TRAINER_TOWER: sem EXP, sem prêmio, ninguém rouba nem troca itens (Thief, Covet, Trick). */
  trainerTower?: boolean;
  /** BATTLE_TYPE_EREADER_TRAINER: as insígnias não aumentam o dano. */
  eReader?: boolean;
  /** BATTLE_TYPE_SECRET_BASE (Emerald): as insígnias não aumentam o dano, e o oponente também rouba e troca itens. */
  secretBase?: boolean;
  /** BATTLE_TYPE_FRONTIER (Emerald): o prédio do Battle Frontier em que a batalha acontece. */
  frontier?: FrontierFacility;
  pyramid?: PyramidRules;
  /** palaceFlags (os 4 bits de baixo): quem já caiu para metade do HP no Battle Palace. */
  palaceLow?: BattlerId[];
  arena?: ArenaState;
  /** gBattlerPartyIndexes de quem saiu sem substituto (partyIndex de cada lado). */
  lastOut?: { player?: number; foe?: number };
  /** gBattleResults.lastUsedMovePlayer e lastUsedMoveOpponent, que o Battle Dome mostra na chave. */
  lastUsed?: { player?: string; foe?: string };
  result: NpcBattleResult | null;
}

/** O placar da Battle Arena, com o jogador no índice 0 e o oponente no 1. */
export interface ArenaState {
  /** arenaTurnCounter (-1 = 0xFF, alguém acabou de entrar). */
  turn: number;
  /** arenaMindPoints, arenaSkillPoints e arenaStartHp */
  mind: [number, number];
  skill: [number, number];
  startHp: [number, number];
  /** arenaLostPlayerMons e arenaLostOpponentMons; healthy = sem status quando perdeu. */
  lost: { side: Side; partyIndex: number; healthy: boolean }[];
  /** Os lados que perderam no julgamento deste turno. */
  judged: Side[];
}

/** VAR_FRONTIER_FACILITY: os sete prédios do Battle Frontier (as Battle Tents usam as regras do Palace, da Arena e da Factory). */
export type FrontierFacility = "tower" | "dome" | "palace" | "arena" | "factory" | "pike" | "pyramid";

/** O que a batalha lê do andar da Battle Pyramid em que acontece. */
export interface PyramidRules {
  /** GetPyramidRunMultiplier */
  run: number;
  /** GetBattlePyramidPickupItemId: os dez itens da rodada e até quanto, em 100, vai cada um. */
  pickup: { items: string[]; chances: number[] };
  /** Nível Livre: a Battle Bag tem outra cor. */
  open: boolean;
}

/** BATTLE_TYPE_FRONTIER na batalha atual, com o prédio. */
export function frontierOf(state: AnyBattleState): FrontierFacility | undefined {
  return isTrainerState(state) ? state.npc?.frontier : state.frontier;
}

/** MULTI_PARTY_SIZE: quantos Pokémon cada treinador leva quando dois dividem um lado. */
export const MULTI_PARTY_SIZE = 3;

/** Dois treinadores no lado do batalhador (BATTLE_TYPE_MULTI, TWO_OPPONENTS ou INGAME_PARTNER). */
export function sharesSide(state: TrainerBattleState, battler: BattlerId): boolean {
  return sideOf(battler) === "player" ? state.owners.player !== state.owners.player2 : state.owners.foe !== state.owners.foe2;
}

/** Índice em gPlayerParty/gEnemyParty: o segundo treinador de um lado ocupa a metade de trás. */
export function partySlot(state: TrainerBattleState, battler: BattlerId, partyIndex: number): number {
  return state.owners[battler] === state.owners[sideOf(battler)] ? partyIndex : partyIndex + MULTI_PARTY_SIZE;
}

/** BATTLE_TYPE_TRAINER_TOWER na batalha atual. */
export function isTrainerTowerBattle(state: AnyBattleState): boolean {
  return isTrainerState(state) && Boolean(state.npc?.trainerTower);
}

/** BATTLE_TYPE_SECRET_BASE na batalha atual. */
export function isSecretBaseBattle(state: AnyBattleState): boolean {
  return isTrainerState(state) && Boolean(state.npc?.secretBase);
}

export type AnyBattleState = BattleState | TrainerBattleState;

export function isTrainerState(state: AnyBattleState): state is TrainerBattleState {
  return state.kind === "trainer";
}

/** Raid do servidor na batalha atual (só na selvagem). */
export function raidOf(state: AnyBattleState): RaidState | undefined {
  return isTrainerState(state) ? undefined : state.raid;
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

/** Quem desmaiou numa posição que continua vazia. */
export function absentBattler(state: AnyBattleState, battler: BattlerId): AbsentBattler | undefined {
  return isTrainerState(state) && state.positions[battler] === null ? state.absent?.[battler] : undefined;
}

/** Contagem de sono do começo da batalha: a da equipe, ou sorteada para quem dormiu antes de ela ser guardada. */
export function openingSleepTurns(instance: PokemonInstance, random: () => number): number {
  if (instance.status !== "sleep") return 0;
  instance.sleepTurns ||= (random() & 3) + 2;
  return instance.sleepTurns;
}
