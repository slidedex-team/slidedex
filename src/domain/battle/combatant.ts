import type { SpeciesData } from "../gamedata.js";
import { abilityOf, pokemonStats, speciesForm } from "../pokemon/stats.js";
import type { PokemonInstance } from "../pokemon/types.js";
import type { StatBlock } from "../stats.js";
import { POKEMON_TYPES, type PokemonType } from "../types.js";
import { holdEffectOf, type BattleDataSource, type HoldEffect } from "./data.js";
import type { VolatileState } from "./state.js";
import type { BattlerId } from "./types.js";

export interface Combatant {
  side: BattlerId;
  instance: PokemonInstance;
  species: SpeciesData;
  stats: StatBlock;
  maxHp: number;
  hp: number;
  level: number;
  types: [PokemonType, PokemonType];
  ability: string;
  hold: HoldEffect;
  volatile: VolatileState;
}

export function speciesOf(data: BattleDataSource, instance: PokemonInstance): SpeciesData {
  const species = data.species(instance.species);
  if (!species) throw new Error(`Espécie #${instance.species} não existe nos dados da Gen 3.`);
  return species;
}

export function typesOf(species: SpeciesData, form: string): [PokemonType, PokemonType] {
  const types = speciesForm(species, form)?.types ?? species.types;
  const first = types[0] ?? "normal";
  return [first, types[1] ?? first];
}

export function maxHpOf(data: BattleDataSource, instance: PokemonInstance): number {
  return pokemonStats(instance, speciesOf(data, instance)).hp;
}

export function currentHp(data: BattleDataSource, instance: PokemonInstance): number {
  return instance.hp ?? maxHpOf(data, instance);
}

export function buildCombatant(data: BattleDataSource, side: BattlerId, instance: PokemonInstance, volatile: VolatileState, options: { link?: boolean } = {}): Combatant {
  const own = speciesOf(data, instance);
  // GetDeoxysStat: na link battle o Deoxys luta com os atributos guardados (forma Normal)
  const ownStats = pokemonStats(instance, own, options);
  const transform = volatile.transform ?? null;
  const species = transform ? (data.species(transform.species) ?? own) : own;
  const stats = { ...(transform ? { ...transform.stats, hp: ownStats.hp } : ownStats), ...volatile.heldStats };
  return {
    side,
    instance,
    species,
    stats,
    maxHp: ownStats.hp,
    hp: instance.hp ?? ownStats.hp,
    level: instance.level,
    types: volatile.types ?? typesOf(species, transform?.form ?? instance.form),
    ability: volatile.ability ?? abilityOf(instance, own),
    hold: holdEffectOf(data, instance.heldItem),
    volatile,
  };
}

export function hasType(combatant: Pick<Combatant, "types">, type: PokemonType): boolean {
  return combatant.types[0] === type || combatant.types[1] === type;
}

const MYSTERY_INDEX = POKEMON_TYPES.indexOf("mystery");

export function isPhysicalType(type: PokemonType): boolean {
  return POKEMON_TYPES.indexOf(type) < MYSTERY_INDEX;
}

export function isSpecialType(type: PokemonType): boolean {
  return POKEMON_TYPES.indexOf(type) > MYSTERY_INDEX;
}
