import type { ItemData, MoveData } from "../gamedata.js";
import type { SpriteVersionGroup } from "../games.js";
import type { PokemonDataSource } from "../pokemon/types.js";
import type { TypeMatchup } from "../types.js";

export interface BattleDataSource extends PokemonDataSource {
  move(name: string): MoveData | undefined;
  item(name: string): ItemData | undefined;
  readonly typeChart: readonly TypeMatchup[];
}

/** battle_moves.h: o que o Emerald muda nos golpes (linhas 1755, 3479 e 3770). O resto da tabela é igual ao do FireRed. */
const EMERALD_MOVES: Readonly<Record<string, Partial<MoveData>>> = {
  kinesis: { flags: ["PROTECT_AFFECTED", "MIRROR_MOVE_AFFECTED"] },
  "nature-power": { accuracy: 95 },
  snatch: { flags: ["MIRROR_MOVE_AFFECTED"] },
};

/** Os dados como o jogo da batalha os tem: no Emerald, com os golpes do Emerald. */
export function battleData(data: BattleDataSource, versionGroup: SpriteVersionGroup): BattleDataSource {
  if (versionGroup !== "emerald") return data;
  const move = (name: string): MoveData | undefined => {
    const base = data.move(name);
    const change = base && EMERALD_MOVES[base.name];
    return change ? { ...base, ...change } : base;
  };
  return Object.create(data, { move: { value: move } }) as BattleDataSource;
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
