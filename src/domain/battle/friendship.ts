import type { PokemonInstance } from "../pokemon/types.js";
import { holdEffectOf, type BattleDataSource } from "./data.js";

export const MAX_FRIENDSHIP = 255;

export type FriendshipEvent = "grow-level" | "battle-item" | "faint-small" | "faint-large" | "massage";

const EVENT_MODIFIERS: Record<FriendshipEvent, readonly [number, number, number]> = {
  "grow-level": [5, 3, 2],
  "battle-item": [1, 1, 0],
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

export function applyFriendshipChange(data: BattleDataSource, instance: PokemonInstance, change: number): number {
  let mod = change;
  if (mod > 0 && holdEffectOf(data, instance.heldItem).effect === "FRIENDSHIP_UP") mod = Math.trunc((150 * mod) / 100);
  let friendship = instance.friendship + mod;
  if (mod > 0 && instance.ball === "luxury-ball") friendship++;
  instance.friendship = Math.min(Math.max(friendship, 0), MAX_FRIENDSHIP);
  return instance.friendship;
}

export function adjustFriendship(data: BattleDataSource, instance: PokemonInstance, event: FriendshipEvent): number {
  return applyFriendshipChange(data, instance, EVENT_MODIFIERS[event][friendshipTier(instance.friendship)]);
}
