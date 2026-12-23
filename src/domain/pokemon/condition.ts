import { pokeblockGain } from "../battle/engine.js";
import { flavorRelation } from "../battle/held-items.js";
import type { Pokeblock } from "../battle/types.js";
import type { PokemonInstance } from "./types.js";

/** As condições de concurso (MON_DATA_COOL a MON_DATA_TOUGH), na ordem das categorias de CONTEST_CATEGORY_*. */
export const CONDITIONS = ["cool", "beauty", "cute", "smart", "tough"] as const;
export type Condition = (typeof CONDITIONS)[number];

/** As cinco condições e o brilho (MON_DATA_SHEEN), de 0 a 255. */
export type PokemonCondition = Record<Condition | "sheen", number>;

export const MAX_CONDITION = 255;
export const MAX_SHEEN = 255;

export const NO_CONDITION: Readonly<PokemonCondition> = { cool: 0, beauty: 0, cute: 0, smart: 0, tough: 0, sheen: 0 };

export const conditionOf = (mon: Pick<PokemonInstance, "condition">): PokemonCondition => ({ ...NO_CONDITION, ...mon.condition });

/** sConditionToFlavor */
const FLAVOR_OF = { cool: "spicy", beauty: "dry", cute: "sweet", smart: "bitter", tough: "sour" } as const;

/**
 * AddPokeblockToConditions (use_pokeblock.c): cada sabor sobe a condição dele. Se a natureza gosta do Pokéblock, o sabor
 * preferido rende 10% a mais; se não gosta, o detestado rende 10% a menos (arredondando). Com o SHEEN cheio nada muda.
 */
export function feedPokeblock(mon: Pick<PokemonInstance, "condition" | "nature">, pokeblock: Pokeblock): PokemonCondition {
  const before = conditionOf(mon);
  if (before.sheen >= MAX_SHEEN) return before;
  const direction = Math.sign(pokeblockGain(mon.nature, pokeblock));
  const after = { ...before };
  for (const condition of CONDITIONS) {
    const amount = pokeblock[FLAVOR_OF[condition]];
    const liked = direction !== 0 && flavorRelation(mon.nature, FLAVOR_OF[condition]) === direction;
    const boost = Math.trunc(amount / 10) + (amount % 10 >= 5 ? 1 : 0);
    after[condition] = Math.max(0, Math.min(MAX_CONDITION, before[condition] + amount + (liked ? boost * direction : 0)));
  }
  after.sheen = Math.min(MAX_SHEEN, before.sheen + pokeblock.feel);
  return after;
}
