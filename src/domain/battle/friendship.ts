import type { PokemonInstance } from "../pokemon/types.js";
import { holdEffectOf, type BattleDataSource } from "./data.js";

export const MAX_FRIENDSHIP = 255;

export type FriendshipEvent = "grow-level" | "battle-item" | "league-battle" | "learn-tmhm" | "walking" | "faint-small" | "faint-large" | "massage";

/** sFriendshipEventDeltas (pokemon.c:1618); as vitaminas vêm dos bytes do item (UPDATE_FRIENDSHIP_FROM_ITEM). */
const EVENT_MODIFIERS: Record<FriendshipEvent, readonly [number, number, number]> = {
  "grow-level": [5, 3, 2],
  "battle-item": [1, 1, 0],
  // FRIENDSHIP_EVENT_LEAGUE_BATTLE: começar a batalha contra Líder, Elite Four ou Campeão (battle_main.c:713)
  "league-battle": [3, 2, 1],
  // FRIENDSHIP_EVENT_LEARN_TMHM: aprender o golpe de uma TM ou HM (party_menu.c:4287, 4306 e 4811)
  "learn-tmhm": [1, 1, 0],
  // FRIENDSHIP_EVENT_WALKING: a cada 128 passos, com 50% de chance (UpdateHappinessStepCounter)
  walking: [1, 1, 1],
  "faint-small": [-1, -1, -1],
  "faint-large": [-5, -5, -10],
  // FRIENDSHIP_EVENT_MASSAGE: a massagem da Daisy (DaisyMassageServices)
  massage: [3, 3, 3],
};

export function friendshipTier(friendship: number): 0 | 1 | 2 {
  if (friendship > 199) return 2;
  if (friendship > 99) return 1;
  return 0;
}

/**
 * AdjustFriendship (pokemon.c:5489-5503): Soothe Bell dá 50% a mais no ganho; ganho positivo soma +1 com Luxury Ball e +1
 * quando o lugar atual (GetCurrentRegionMapSectionId) é onde o Pokémon foi encontrado.
 */
export function applyFriendshipChange(data: BattleDataSource, instance: PokemonInstance, change: number, location?: string): number {
  let mod = change;
  if (mod > 0 && holdEffectOf(data, instance.heldItem).effect === "FRIENDSHIP_UP") mod = Math.trunc((150 * mod) / 100);
  let friendship = instance.friendship + mod;
  if (mod > 0) {
    if (instance.ball === "luxury-ball") friendship++;
    if (location !== undefined && instance.metLocation === location) friendship++;
  }
  instance.friendship = Math.min(Math.max(friendship, 0), MAX_FRIENDSHIP);
  return instance.friendship;
}

export function adjustFriendship(data: BattleDataSource, instance: PokemonInstance, event: FriendshipEvent, location?: string): number {
  if (instance.isEgg) return instance.friendship;
  return applyFriendshipChange(data, instance, EVENT_MODIFIERS[event][friendshipTier(instance.friendship)], location);
}

/** FRIENDSHIP_EVENT_LEAGUE_BATTLE só vale contra TRAINER_CLASS_LEADER, ELITE_FOUR e CHAMPION (pokemon.c:5478-5486). */
export function isLeagueTrainerClass(trainerClass: string): boolean {
  return trainerClass === "TRAINER_CLASS_LEADER" || trainerClass === "TRAINER_CLASS_ELITE_FOUR" || trainerClass === "TRAINER_CLASS_CHAMPION";
}
