import type { SpriteVersionGroup } from "../games.js";
import type { StatBlock } from "../stats.js";
import type { PokemonDataSource, PokemonInstance } from "./types.js";

/**
 * O Deoxys muda de forma com o cartucho em que está: Attack no FireRed, Defense no LeafGreen (o #if de sDeoxysBaseStats e
 * de sDeoxysLevelUpLearnset, no pokefirered). A forma guardada no Pokémon diz em qual dos dois ele está.
 */
export const DEOXYS_FIRERED_BASE_STATS: StatBlock = { hp: 50, attack: 180, defense: 20, speed: 150, spAttack: 180, spDefense: 20 };
export const DEOXYS_LEAFGREEN_BASE_STATS: StatBlock = { hp: 50, attack: 70, defense: 160, speed: 90, spAttack: 70, spDefense: 160 };

const LEAFGREEN_LEVEL_UP: { level: number; move: string }[] = [
  [1, "leer"], [1, "wrap"], [5, "night-shade"], [10, "teleport"], [15, "knock-off"], [20, "spikes"], [25, "psychic"],
  [30, "snatch"], [35, "iron-defense"], [35, "amnesia"], [40, "recover"], [45, "psycho-boost"], [50, "counter"], [50, "mirror-coat"],
].map(([level, move]) => ({ level: level as number, move: move as string }));

/** Os golpes por nível da espécie no jogo do Pokémon (o do Deoxys do LeafGreen sai da forma Defense). */
export function levelUpOf(data: Pick<PokemonDataSource, "learnset">, species: { name: string }, versionGroup: SpriteVersionGroup, form?: PokemonInstance["form"]): readonly { level: number; move: string }[] {
  if (species.name === "deoxys" && form === "defense" && versionGroup === "firered-leafgreen") return LEAFGREEN_LEVEL_UP;
  return data.learnset(species.name, versionGroup)?.levelUp ?? [];
}
