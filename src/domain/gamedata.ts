import type { SpriteVersionGroup } from "./games.js";
import type { MoveCategory, PokemonType, TypeMatchup } from "./types.js";
import type { StatBlock } from "./stats.js";

export type GrowthRate = "medium-fast" | "erratic" | "fluctuating" | "medium-slow" | "fast" | "slow";
export type LocalizedText = Partial<Record<string, string>>;

export interface SpeciesForm {
  key: string;
  name: string;
  pokemonId: number;
  types: PokemonType[];
  baseStats: StatBlock;
  abilities: string[];
  introducedIn: string;
}

export interface SpeciesData {
  dex: number;
  gen3Index: number;
  name: string;
  displayName: string;
  genus: string;
  types: PokemonType[];
  baseStats: StatBlock;
  evYield: StatBlock;
  abilities: string[];
  catchRate: number;
  expYield: number;
  genderRate: number;
  genderThreshold: number;
  eggCycles: number;
  baseFriendship: number;
  growthRate: GrowthRate;
  eggGroups: string[];
  heldItems: Partial<Record<SpriteVersionGroup, { common: string | null; rare: string | null }>>;
  safariFleeRate: Partial<Record<SpriteVersionGroup, number>>;
  color: string;
  heightDm: number;
  weightHg: number;
  legendary: boolean;
  mythical: boolean;
  evolvesFrom: number | null;
  pokedex: { national: number; kanto: number | null; hoenn: number | null };
  flavorText: LocalizedText;
  forms: SpeciesForm[];
}

export interface MoveData {
  id: number;
  name: string;
  displayName: string;
  type: PokemonType;
  category: MoveCategory;
  power: number;
  accuracy: number;
  pp: number;
  priority: number;
  effect: string;
  effectChance: number;
  target: string;
  flags: string[];
  shortEffect: string;
  flavorText: LocalizedText;
  contestType: string | null;
}

export interface AbilityData {
  id: number;
  name: string;
  displayName: string;
  description: string;
  shortEffect: string;
}

export interface ItemData {
  id: number;
  constant: string;
  name: string;
  displayName: string;
  price: number;
  pocket: string;
  holdEffect: string | null;
  holdEffectParam: number;
  battleUsage: string | null;
  category: string | null;
  shortEffect: string;
  flavorText: LocalizedText;
  pokeApiId: number | null;
}

export interface EvolutionData {
  from: number;
  to: number;
  method: string;
  level: number | null;
  item: string | null;
  param: number;
}

export interface LevelUpMove {
  level: number;
  move: string;
}

export interface VersionLearnset {
  levelUp: LevelUpMove[];
  machine: string[];
  egg: string[];
  tutor: string[];
}

export type Learnsets = Record<string, Partial<Record<SpriteVersionGroup, VersionLearnset>>>;

export interface MachineData {
  item: string;
  move: string;
}

export interface GameDataMeta {
  schemaVersion: 1;
  generatedAt: string;
  sources: { pokeapi: string; pokeemerald: string; pokefirered: string };
  counts: Record<string, number>;
}

export interface GameDataBundle {
  meta: GameDataMeta;
  species: SpeciesData[];
  moves: MoveData[];
  abilities: AbilityData[];
  items: ItemData[];
  evolutions: EvolutionData[];
  learnsets: Learnsets;
  machines: Partial<Record<SpriteVersionGroup, MachineData[]>>;
  typeChart: TypeMatchup[];
  growthRates: Record<GrowthRate, number[]>;
}
