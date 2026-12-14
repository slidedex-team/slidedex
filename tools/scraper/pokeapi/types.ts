export interface NamedResource {
  name: string;
  url: string;
}

export interface LocalizedName {
  name: string;
  language: NamedResource;
}

export interface FlavorTextEntry {
  flavor_text?: string;
  text?: string;
  language: NamedResource;
  version?: NamedResource;
  version_group?: NamedResource;
}

export interface EffectEntry {
  effect: string;
  short_effect: string;
  language: NamedResource;
}

export interface PokemonSpecies {
  id: number;
  name: string;
  gender_rate: number;
  capture_rate: number;
  base_happiness: number | null;
  hatch_counter: number | null;
  has_gender_differences: boolean;
  is_legendary: boolean;
  is_mythical: boolean;
  growth_rate: NamedResource;
  egg_groups: NamedResource[];
  color: NamedResource;
  evolves_from_species: NamedResource | null;
  generation: NamedResource;
  names: LocalizedName[];
  genera: { genus: string; language: NamedResource }[];
  pokedex_numbers: { entry_number: number; pokedex: NamedResource }[];
  flavor_text_entries: FlavorTextEntry[];
  varieties: { is_default: boolean; pokemon: NamedResource }[];
}

export interface PokemonStat {
  base_stat: number;
  effort: number;
  stat: NamedResource;
}

export interface PokemonAbilitySlot {
  is_hidden: boolean;
  slot: number;
  ability: NamedResource | null;
}

export interface PokemonTypeSlot {
  slot: number;
  type: NamedResource;
}

export interface PokemonMove {
  move: NamedResource;
  version_group_details: {
    level_learned_at: number;
    move_learn_method: NamedResource;
    version_group: NamedResource;
  }[];
}

export interface Pokemon {
  id: number;
  name: string;
  is_default: boolean;
  height: number;
  weight: number;
  base_experience: number | null;
  species: NamedResource;
  forms: NamedResource[];
  types: PokemonTypeSlot[];
  stats: PokemonStat[];
  abilities: PokemonAbilitySlot[];
  moves: PokemonMove[];
  past_types: { generation: NamedResource; types: PokemonTypeSlot[] }[];
  past_stats?: { generation: NamedResource; stats: PokemonStat[] }[];
  past_abilities: { generation: NamedResource; abilities: PokemonAbilitySlot[] }[];
}

export interface MovePastValues {
  accuracy: number | null;
  power: number | null;
  pp: number | null;
  effect_chance: number | null;
  type: NamedResource | null;
  version_group: NamedResource;
}

export interface Move {
  id: number;
  name: string;
  accuracy: number | null;
  power: number | null;
  pp: number | null;
  priority: number;
  effect_chance: number | null;
  type: NamedResource;
  damage_class: NamedResource;
  contest_type: NamedResource | null;
  names: LocalizedName[];
  effect_entries: EffectEntry[];
  flavor_text_entries: FlavorTextEntry[];
  past_values: MovePastValues[];
  machines: { machine: { url: string }; version_group: NamedResource }[];
}

export interface Ability {
  id: number;
  name: string;
  generation: NamedResource;
  names: LocalizedName[];
  effect_entries: EffectEntry[];
  flavor_text_entries: FlavorTextEntry[];
}

export interface Item {
  id: number;
  name: string;
  cost: number;
  category: NamedResource;
  names: LocalizedName[];
  effect_entries: EffectEntry[];
  flavor_text_entries: FlavorTextEntry[];
  game_indices: { game_index: number; generation: NamedResource }[];
}

export interface Machine {
  id: number;
  item: NamedResource;
  move: NamedResource;
  version_group: NamedResource;
}

export interface GrowthRate {
  id: number;
  name: string;
  levels: { level: number; experience: number }[];
}

export interface PokemonForm {
  id: number;
  name: string;
  form_name: string;
  is_default: boolean;
  is_battle_only: boolean;
  pokemon: NamedResource;
  version_group: NamedResource;
}

export interface VersionGroup {
  id: number;
  name: string;
  order: number;
  generation: NamedResource;
}

export function english<T extends { language: NamedResource }>(entries: T[]): T | undefined {
  return entries.find((entry) => entry.language.name === "en");
}

export function cleanText(text: string): string {
  return text.replace(/[\f\n\r\u00ad]+/g, " ").replace(/\s+/g, " ").trim();
}

export function idFromUrl(url: string): number {
  const match = /\/(\d+)\/?$/.exec(url);
  if (!match) throw new Error(`URL sem id: ${url}`);
  return Number(match[1]);
}
