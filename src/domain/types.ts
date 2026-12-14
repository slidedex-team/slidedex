export const POKEMON_TYPES = [
  "normal",
  "fighting",
  "flying",
  "poison",
  "ground",
  "rock",
  "bug",
  "ghost",
  "steel",
  "mystery",
  "fire",
  "water",
  "grass",
  "electric",
  "psychic",
  "ice",
  "dragon",
  "dark",
] as const;

export type PokemonType = (typeof POKEMON_TYPES)[number];

const PHYSICAL_TYPES = new Set<PokemonType>(["normal", "fighting", "flying", "poison", "ground", "rock", "bug", "ghost", "steel"]);

export type MoveCategory = "physical" | "special" | "status";

export function gen3MoveCategory(type: PokemonType, power: number): MoveCategory {
  if (power === 0) return "status";
  return PHYSICAL_TYPES.has(type) ? "physical" : "special";
}

export interface TypeMatchup {
  attacker: PokemonType;
  defender: PokemonType;
  multiplier: 0 | 0.5 | 2;
  ignoredByForesight: boolean;
}

export function typeEffectiveness(chart: readonly TypeMatchup[], attacker: PokemonType, defenders: readonly PokemonType[]): number {
  let multiplier = 1;
  for (const entry of chart) {
    if (entry.attacker === attacker && defenders.includes(entry.defender)) multiplier *= entry.multiplier;
  }
  return multiplier;
}
