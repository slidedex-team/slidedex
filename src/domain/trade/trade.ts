import { evolutionTarget, evolvePokemon } from "../evolution/evolution.js";
import type { EvolutionDataSource } from "../evolution/types.js";
import type { PokemonInstance } from "../pokemon/types.js";

/** TradeMons (trade_scene.c): quem chega numa troca começa com 70 de amizade. */
export const TRADE_FRIENDSHIP = 70;
/** CableClub_EventScript_CheckPartyTradeRequirements: só troca quem tem pelo menos dois Pokémon na equipe. */
export const MIN_PARTY_TO_TRADE = 2;

export type TradeCheck = "ok" | "party-too-small" | "not-in-party" | "last-healthy";

/**
 * CheckValidityOfTradeMons (trade.c): o Pokémon tem que estar na equipe e não pode ser o último
 * que ainda aguenta batalhar.
 */
export function canOffer(party: { id: number; data: PokemonInstance }[], id: number): TradeCheck {
  if (party.length < MIN_PARTY_TO_TRADE) return "party-too-small";
  if (!party.some((member) => member.id === id)) return "not-in-party";
  return party.some((member) => member.id !== id && (member.data.hp ?? 1) > 0) ? "ok" : "last-healthy";
}

export interface ReceivedMon {
  pokemon: PokemonInstance;
  /** Espécie de antes, se evoluiu ao chegar. */
  evolvedFrom?: number;
  learnedMoves: string[];
  /** Golpes da evolução que não couberam (o Pokémon já sabe quatro). */
  pendingMoves: string[];
}

/** O que acontece com quem chega: amizade 70 e a evolução por troca (EVO_MODE_TRADE, com ou sem item). */
export function receiveTraded(data: EvolutionDataSource, pokemon: PokemonInstance): ReceivedMon {
  // um ovo chega igual: a amizade dele são os ciclos para chocar
  if (pokemon.isEgg) return { pokemon, learnedMoves: [], pendingMoves: [] };
  const arrived: PokemonInstance = { ...pokemon, friendship: TRADE_FRIENDSHIP };
  const check = evolutionTarget(data, arrived, { kind: "trade" });
  if (!check.evolves) return { pokemon: arrived, learnedMoves: [], pendingMoves: [] };
  const result = evolvePokemon(data, arrived, { species: check.species, consumesHeldItem: check.consumesHeldItem });
  return { pokemon: result.pokemon, evolvedFrom: result.from, learnedMoves: result.learnedMoves, pendingMoves: result.pendingMoves };
}

/** IsMonDisobedient (battle_util.c): até que nível um Pokémon de outro treinador obedece; null = obedece sempre. */
export function obedienceLevel(badges: boolean[]): number | null {
  if (badges[7]) return null;
  if (badges[5]) return 70;
  if (badges[3]) return 50;
  if (badges[1]) return 30;
  return 10;
}
