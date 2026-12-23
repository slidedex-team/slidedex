import { evolutionTarget, evolvePokemon } from "../evolution/evolution.js";
import type { EvolutionDataSource } from "../evolution/types.js";
import type { PokemonInstance } from "../pokemon/types.js";

/** TradeMons (trade_scene.c): quem chega numa troca começa com 70 de amizade. */
export const TRADE_FRIENDSHIP = 70;
/** CableClub_EventScript_CheckPartyTradeRequirements: só troca quem tem pelo menos dois Pokémon na equipe. */
export const MIN_PARTY_TO_TRADE = 2;

/** KANTO_SPECIES_END: sem a National Dex só os 151 de Kanto passam pela troca. */
const KANTO_SPECIES_END = 151;

export type TradeCheck = "ok" | "party-too-small" | "not-in-party" | "last-healthy" | "cant-trade" | "egg-cant-trade";

/** Quem tem a National Dex de cada lado (undefined = tem). */
export interface TradeDex {
  nationalDex?: boolean;
  partnerNationalDex?: boolean;
  /** As espécies da Pokédex da região de cada um (undefined = os 151 de Kanto). */
  inDex?: (species: number) => boolean;
  partnerInDex?: (species: number) => boolean;
}

const inKanto = (species: number): boolean => species <= KANTO_SPECIES_END;

/**
 * CanTradeSelectedMon (trade.c): o Pokémon tem que estar na equipe; sem a National Dex não sai Ovo nem Pokémon de fora
 * de Kanto (o FireRed testa o Ovo no lugar errado, então o Ovo cai no mesmo "não pode ser trocado"); se o outro lado
 * não tem a National Dex, ele não recebe Ovo nem Pokémon de fora de Kanto; e não pode ser o último que aguenta batalhar (um Ovo não
 * conta: isLiveMon, trade.c:2660).
 */
export function canOffer(party: { id: number; data: PokemonInstance }[], id: number, dex: TradeDex = {}): TradeCheck {
  if (party.length < MIN_PARTY_TO_TRADE) return "party-too-small";
  const offered = party.find((member) => member.id === id);
  if (!offered) return "not-in-party";
  const outside = (inDex = inKanto) => offered.data.isEgg || !inDex(offered.data.species);
  if (dex.nationalDex === false && outside(dex.inDex)) return "cant-trade";
  if (dex.partnerNationalDex === false && offered.data.isEgg) return "egg-cant-trade";
  if (dex.partnerNationalDex === false && outside(dex.partnerInDex)) return "cant-trade";
  return party.some((member) => member.id !== id && !member.data.isEgg && (member.data.hp ?? 1) > 0) ? "ok" : "last-healthy";
}

export interface ReceivedMon {
  pokemon: PokemonInstance;
  /** Espécie de antes, se evoluiu ao chegar. */
  evolvedFrom?: number;
  learnedMoves: string[];
  /** Golpes da evolução que não couberam (o Pokémon já sabe quatro). */
  pendingMoves: string[];
  /** Sem a National Dex a evolução começa e para sozinha (Task_TradeEvolutionScene, evolution_scene.c:1099): "……?". */
  evolutionStopped?: boolean;
}

/**
 * O que acontece com quem chega: amizade 70 e a evolução por troca (EVO_MODE_TRADE, com ou sem item). Sem a National Dex
 * de quem recebe, a evolução para fora de Kanto (Steelix, Scizor, Kingdra…) é cancelada e o item fica.
 */
export function receiveTraded(data: EvolutionDataSource, pokemon: PokemonInstance, nationalDex = true): ReceivedMon {
  // um ovo chega igual: a amizade dele são os ciclos para chocar
  if (pokemon.isEgg) return { pokemon, learnedMoves: [], pendingMoves: [] };
  const arrived: PokemonInstance = { ...pokemon, friendship: TRADE_FRIENDSHIP };
  const check = evolutionTarget(data, arrived, { kind: "trade", nationalDex });
  if (!check.evolves) return { pokemon: arrived, learnedMoves: [], pendingMoves: [], ...(check.reason === "national-dex-required" ? { evolutionStopped: true } : {}) };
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
