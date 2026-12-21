import type { SpriteVersionGroup } from "../games.js";
import type { MajorStatus, PokemonInstance } from "../pokemon/types.js";
import type { StatBlock } from "../stats.js";
import type { PokemonType } from "../types.js";

/** Lado da batalha (B_SIDE_PLAYER / B_SIDE_OPPONENT). */
export type Side = "player" | "foe";

/**
 * Posição de um batalhador (gBattlerPositions): "player"/"foe" são as posições da esquerda
 * (B_POSITION_PLAYER_LEFT / B_POSITION_OPPONENT_LEFT) e "player2"/"foe2" as da direita.
 * Em batalhas simples só existem "player" e "foe".
 */
export type BattlerId = Side | "player2" | "foe2";

export type BattleStat = "attack" | "defense" | "speed" | "spAttack" | "spDefense" | "accuracy" | "evasion";

export type BattleEnvironment = "grass" | "long-grass" | "sand" | "underwater" | "water" | "pond" | "mountain" | "cave" | "building" | "plain";

export type BattleAction =
  | { type: "move"; moveIndex: number }
  | { type: "switch"; partyIndex: number }
  | { type: "item"; item: string; partyIndex?: number; moveIndex?: number }
  | { type: "run" }
  /** Safari Zone: jogar Safari Ball, isca ou pedra (B_ACTION_SAFARI_*) */
  | { type: "safari"; action: SafariAction };

export type SafariAction = "ball" | "bait" | "rock";

export interface WildBattleInput {
  party: PokemonInstance[];
  activeIndex?: number;
  wild: PokemonInstance;
  bag: Record<string, number>;
  versionGroup: SpriteVersionGroup;
  environment: BattleEnvironment;
  alreadyCaught: (species: number) => boolean;
  seed?: number;
  playerOtId?: number;
  /** EXP em Dobro (evento do SlideDex): toda EXP da batalha vale isto vezes (ausente = 1). */
  expBonus?: number;
  /** GetCurrentRegionMapSectionId: o lugar da batalha (metLocation igual soma +1 nos ganhos de amizade). */
  location?: string;
  /** insígnias do jogador: Pokémon de outro treinador acima do nível permitido podem desobedecer */
  playerBadges?: boolean[];
  /** BATTLE_TYPE_GHOST da Pokémon Tower: "hidden" sem a Silph Scope (não dá para identificar), "unveiled" com ela (o Marowak) */
  ghost?: Ghost;
  /** BATTLE_TYPE_SAFARI: sem Pokémon em campo, só Safari Balls (gNumSafariBalls), isca, pedra e fugir */
  safari?: { balls: number };
  /** BATTLE_TYPE_ROAMER: Raikou, Entei ou Suicune, que foge sempre que pode */
  roamer?: boolean;
  /** Aparição do servidor (SlideDex): o id; o HP e o status com que ele sai da batalha voltam para ela. */
  sighting?: string;
}

export type Ghost = "hidden" | "unveiled";

export interface BattlerViewOf<B extends string> {
  side: B;
  partyIndex: number;
  species: number;
  form: string;
  name: string;
  level: number;
  gender: PokemonInstance["gender"];
  shiny: boolean;
  /** Só do Spinda (o pic de frente tem as manchas dela, DrawSpindaSpots) e do Unown (a Pokédex guarda a do primeiro visto); depois do Transform, a do alvo (gTransformedPersonalities). */
  personality?: number;
  /** bola em que foi capturado (a saída da bola usa os gráficos dela) */
  ball?: string;
  types: PokemonType[];
  hp: number;
  maxHp: number;
  status: MajorStatus | null;
  statStages: Record<BattleStat, number>;
  confused: boolean;
  /** atrás de um Substitute (substituteHp > 0) */
  substitute?: boolean;
  experience: number;
  moves: { move: string; pp: number; maxPp: number; disabled: boolean }[];
  /** o selvagem é um Fantasma da Pokémon Tower (hidden: aparece como Fantasma) */
  ghost?: Ghost;
}

export type BattlerView = BattlerViewOf<Side>;

export interface BattleView {
  turn: number;
  player: BattlerView;
  foe: BattlerView;
  party: { partyIndex: number; species: number; name: string; level: number; hp: number; maxHp: number; status: MajorStatus | null; active: boolean; fainted: boolean }[];
  weather: "rain" | "sun" | "sandstorm" | "hail" | null;
  bag: Record<string, number>;
  awaiting: "action" | "switch" | "move-learn" | "finished";
  /** awaiting "move-learn": o golpe novo e os quatro que o Pokémon da equipe sabe (a tela de resumo do jogo mostra esses). */
  pendingMoveLearn?: { partyIndex: number; move: string; known: string[] };
  /** Safari Zone: Safari Balls que sobraram */
  safari?: { balls: number };
}

export type BattleEventOf<B extends string> =
  | { type: "battle-start"; foe: BattlerViewOf<B> }
  | { type: "send-out"; side: B; partyIndex: number; name: string }
  /** `announced`: a frase da volta já saiu antes do Pursuit (mensagem "return-mon"); aqui só a animação de recolher. */
  | { type: "withdraw"; side: B; partyIndex: number; name: string; announced?: true }
  | { type: "move-used"; side: B; move: string }
  /** `target`: quem a frase da falha nomeia, quando não é quem usou o golpe; `ability`: a habilidade citada nela. */
  | { type: "move-failed"; side: B; move: string; reason: string; target?: B; ability?: string }
  | { type: "move-missed"; side: B; move: string }
  | { type: "no-pp"; side: B; move: string }
  | { type: "damage"; side: B; amount: number; hp: number; maxHp: number; effectiveness: number; critical: boolean; cause: "move" | "recoil" | "status" | "weather" | "confusion" | "disobedient" | "leech-seed" | "item" | "other" }
  | { type: "heal"; side: B; amount: number; hp: number; maxHp: number; cause: string }
  | { type: "multi-hit"; side: B; hits: number }
  | { type: "effectiveness"; side: B; effectiveness: number }
  | { type: "status"; side: B; status: MajorStatus; cause?: string }
  | { type: "status-cured"; side: B; status: MajorStatus; /** a mensagem é de outro evento (a Poké Flute) */ quiet?: boolean }
  | { type: "status-blocked"; side: B; status: MajorStatus; reason: string }
  | { type: "status-tick"; side: B; status: MajorStatus | "confusion" }
  | { type: "confused"; side: B }
  | { type: "confusion-ended"; side: B }
  | { type: "flinch"; side: B }
  | { type: "stat-change"; side: B; stat: BattleStat; stages: number; capped: boolean }
  | { type: "weather"; weather: BattleView["weather"]; state: "start" | "continue" | "end" }
  | { type: "ability"; side: B; ability: string; message?: string }
  | { type: "held-item"; side: B; item: string; message?: string }
  | { type: "faint"; side: B; partyIndex: number }
  | { type: "item-used"; item: string; partyIndex: number | null; side?: B }
  | { type: "ball-thrown"; ball: string; shakes: 0 | 1 | 2 | 3; caught: boolean }
  | { type: "run"; success: boolean }
  | { type: "exp-gained"; partyIndex: number; amount: number }
  | { type: "evs-gained"; partyIndex: number; evs: Partial<StatBlock> }
  | { type: "level-up"; partyIndex: number; level: number; stats: StatBlock }
  | { type: "move-learned"; partyIndex: number; move: string; replaced?: string }
  | { type: "move-learn-pending"; partyIndex: number; move: string }
  | { type: "message"; key: string; params?: Record<string, string | number> };

/** Eventos de uma batalha simples (selvagem): só "player" e "foe". */
export type BattleEvent = BattleEventOf<Side>;
/** Eventos com a posição do batalhador (batalhas duplas), mais os exclusivos de batalha entre treinadores. */
export type FieldEvent = BattleEventOf<BattlerId> | { type: "forfeit"; side: Side; trainer: string };

export type BattleOutcome =
  | { type: "caught"; pokemon: PokemonInstance; ball: string }
  | { type: "fled" }
  | { type: "foe-fainted"; money?: number }
  | { type: "foe-fled" }
  | { type: "blackout" }
  /** B_OUTCOME_NO_SAFARI_BALLS: a última Safari Ball errou */
  | { type: "no-safari-balls" };

export interface TurnResult {
  events: BattleEvent[];
  view: BattleView;
  outcome?: BattleOutcome;
  consumedItems: Record<string, number>;
  party: PokemonInstance[];
}
