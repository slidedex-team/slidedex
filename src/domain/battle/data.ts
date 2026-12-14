import type { ItemData, MoveData } from "../gamedata.js";
import type { PokemonDataSource } from "../pokemon/types.js";
import type { TypeMatchup } from "../types.js";

export interface BattleDataSource extends PokemonDataSource {
  move(name: string): MoveData | undefined;
  item(name: string): ItemData | undefined;
  readonly typeChart: readonly TypeMatchup[];
}

export interface HoldEffect {
  effect: string | null;
  param: number;
}

export const NO_HOLD_EFFECT: HoldEffect = { effect: null, param: 0 };

export function holdEffectOf(data: BattleDataSource, item: string | null): HoldEffect {
  if (!item) return NO_HOLD_EFFECT;
  const entry = data.item(item);
  if (!entry || !entry.holdEffect) return { effect: null, param: entry?.holdEffectParam ?? 0 };
  return { effect: entry.holdEffect, param: entry.holdEffectParam };
}

export function requireMove(data: BattleDataSource, name: string): MoveData {
  const move = data.move(name);
  if (!move) throw new Error(`Golpe "${name}" não existe nos dados da Gen 3.`);
  return move;
}

export const STRUGGLE = "struggle";

export const SPECIES = {
  pikachu: 25,
  farfetchd: 83,
  cubone: 104,
  marowak: 105,
  chansey: 113,
  ditto: 132,
  clamperl: 366,
  latias: 380,
  latios: 381,
} as const;
