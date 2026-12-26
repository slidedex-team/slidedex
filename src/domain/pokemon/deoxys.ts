import type { StatBlock } from "../stats.js";
import type { PokemonDataSource, PokemonInstance } from "./types.js";

/**
 * O Deoxys muda de forma com o cartucho em que está: Attack no FireRed, Defense no LeafGreen (o #if de sDeoxysBaseStats e
 * de sDeoxysLevelUpLearnset, no pokefirered), Speed no Emerald e Normal em Ruby e Sapphire. O leafGreen e o hoennForm do
 * Pokémon dizem em qual ele está; sem os dois, é o FireRed.
 */
export const DEOXYS_FIRERED_BASE_STATS: StatBlock = { hp: 50, attack: 180, defense: 20, speed: 150, spAttack: 180, spDefense: 20 };
export const DEOXYS_LEAFGREEN_BASE_STATS: StatBlock = { hp: 50, attack: 70, defense: 160, speed: 90, spAttack: 70, spDefense: 160 };
export const DEOXYS_EMERALD_BASE_STATS: StatBlock = { hp: 50, attack: 95, defense: 90, speed: 180, spAttack: 95, spDefense: 90 };

type LevelUp = { level: number; move: string }[];
const levelUp = (moves: [level: number, move: string][]): LevelUp => moves.map(([level, move]) => ({ level, move }));

const LEAFGREEN_LEVEL_UP = levelUp([
  [1, "leer"], [1, "wrap"], [5, "night-shade"], [10, "teleport"], [15, "knock-off"], [20, "spikes"], [25, "psychic"],
  [30, "snatch"], [35, "iron-defense"], [35, "amnesia"], [40, "recover"], [45, "psycho-boost"], [50, "counter"], [50, "mirror-coat"],
]);
const HOENN_LEVEL_UP: Record<"speed" | "normal", LevelUp> = {
  speed: levelUp([
    [1, "leer"], [1, "wrap"], [5, "night-shade"], [10, "double-team"], [15, "knock-off"], [20, "pursuit"], [25, "psychic"],
    [30, "swift"], [35, "agility"], [40, "recover"], [45, "psycho-boost"], [50, "extreme-speed"],
  ]),
  normal: levelUp([
    [1, "leer"], [1, "wrap"], [5, "night-shade"], [10, "teleport"], [15, "knock-off"], [20, "pursuit"], [25, "psychic"],
    [30, "snatch"], [35, "cosmic-power"], [40, "recover"], [45, "psycho-boost"], [50, "hyper-beam"],
  ]),
};

/** Os golpes por nível da espécie no jogo do Pokémon (os do Deoxys são os da forma em que ele está). */
export function levelUpOf(data: Pick<PokemonDataSource, "learnset">, species: { name: string }, mon: Pick<PokemonInstance, "versionGroup" | "leafGreen" | "hoennForm">): readonly { level: number; move: string }[] {
  if (species.name === "deoxys" && mon.leafGreen) return LEAFGREEN_LEVEL_UP;
  if (species.name === "deoxys" && mon.hoennForm) return HOENN_LEVEL_UP[mon.hoennForm];
  return data.learnset(species.name, mon.versionGroup)?.levelUp ?? [];
}
