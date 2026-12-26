import { movePp } from "../pokemon/create.js";
import { levelUpOf } from "../pokemon/deoxys.js";
import { MAX_MON_MOVES, type MoveSlot, type PokemonDataSource, type PokemonInstance } from "../pokemon/types.js";
import { requireSpecies } from "./stats.js";
import { HM_MOVES } from "./types.js";

export interface MoveLearning {
  pokemon: PokemonInstance;
  /** Golpes aprendidos em vaga livre (ou por substituição, em `decidePendingMove`), na ordem. */
  learned: string[];
  /**
   * Fila de golpes que esperam o jogador escolher um golpe para esquecer. O primeiro é o da vez;
   * os seguintes são reavaliados depois de cada decisão (podem virar "já conhece").
   */
  pending: string[];
}

export type MoveDecision =
  | (MoveLearning & { ok: true; forgotten: string | null })
  | { ok: false; reason: "invalid-slot" | "hm-move" | "nothing-pending" };

/** Golpes do learnset de nível da espécie/versão do Pokémon exatamente naquele nível, na ordem do jogo. */
export function levelUpMovesAt(data: Pick<PokemonDataSource, "species" | "learnset">, pokemon: PokemonInstance, level: number): string[] {
  const species = requireSpecies(data, pokemon.species);
  const levelUp = levelUpOf(data, species, pokemon.versionGroup, pokemon.form);
  return levelUp.filter((entry) => entry.level === level).map((entry) => entry.move);
}

/** Golpes dos níveis `fromLevel + 1` até `pokemon.level`, nível a nível (como a batalha pergunta). */
export function levelUpMovesSince(data: Pick<PokemonDataSource, "species" | "learnset">, pokemon: PokemonInstance, fromLevel: number): string[] {
  const moves: string[] = [];
  for (let level = fromLevel + 1; level <= pokemon.level; level++) moves.push(...levelUpMovesAt(data, pokemon, level));
  return moves;
}

/**
 * MonTryLearningNewMove + GiveMoveToMon: cada golpe entra na primeira vaga livre com o PP base; se o
 * Pokémon já conhece, é pulado (MON_ALREADY_KNOWS_MOVE); com 4 golpes (MON_HAS_MAX_MOVES) o processo
 * para e o restante vira pendência.
 */
export function learnMoves(data: Pick<PokemonDataSource, "move">, pokemon: PokemonInstance, moves: readonly string[]): MoveLearning {
  let slots = pokemon.moves;
  const learned: string[] = [];
  for (const [index, move] of moves.entries()) {
    if (slots.some((slot) => slot.move === move)) continue;
    if (slots.length >= MAX_MON_MOVES) {
      return { pokemon: { ...pokemon, moves: slots }, learned, pending: moves.slice(index) };
    }
    slots = [...slots, { move, pp: movePp(data, move), ppUps: 0 }];
    learned.push(move);
  }
  return { pokemon: { ...pokemon, moves: slots }, learned, pending: [] };
}

export function isHmMove(move: string): boolean {
  return (HM_MOVES as readonly string[]).includes(move);
}

/**
 * Resolve o primeiro golpe pendente. `forgetSlot` é o índice do golpe a esquecer, ou `null` para não
 * aprender. Golpes de HM não podem ser esquecidos (IsHMMove2 em evolution_scene.c/party_menu.c).
 * O golpe novo entra com PP base e sem PP Ups (RemoveMonPPBonus + SetMonMoveSlot). Depois disso o resto
 * da fila é processado de novo.
 */
export function decidePendingMove(
  data: Pick<PokemonDataSource, "move">,
  pokemon: PokemonInstance,
  pending: readonly string[],
  forgetSlot: number | null,
): MoveDecision {
  const [move, ...rest] = pending;
  if (move === undefined) return { ok: false, reason: "nothing-pending" };
  if (forgetSlot === null) return { ok: true, forgotten: null, ...learnMoves(data, pokemon, rest) };

  const forgotten = pokemon.moves[forgetSlot];
  if (!Number.isInteger(forgetSlot) || !forgotten) return { ok: false, reason: "invalid-slot" };
  if (isHmMove(forgotten.move)) return { ok: false, reason: "hm-move" };

  const moves: MoveSlot[] = pokemon.moves.map((slot, index) => (index === forgetSlot ? { move, pp: movePp(data, move), ppUps: 0 } : slot));
  const next = learnMoves(data, { ...pokemon, moves }, rest);
  return { ok: true, forgotten: forgotten.move, ...next, learned: [move, ...next.learned] };
}
