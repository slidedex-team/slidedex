import type { SpeciesData, SpeciesForm } from "../gamedata.js";
import { calcStat, STAT_KEYS, type StatBlock } from "../stats.js";
import { SPECIES_SHEDINJA, type PokemonInstance } from "./types.js";

export function speciesForm(species: SpeciesData, form: string): SpeciesForm | undefined {
  return species.forms.find((entry) => entry.key === form);
}

export function pokemonStats(instance: PokemonInstance, species: SpeciesData): StatBlock {
  assertSpecies(instance, species);
  const base = speciesForm(species, instance.form)?.baseStats ?? species.baseStats;
  const shedinja = species.dex === SPECIES_SHEDINJA;
  const stats = {} as StatBlock;
  for (const stat of STAT_KEYS) {
    stats[stat] = calcStat(stat, base[stat], instance.ivs[stat], instance.evs[stat], instance.level, instance.nature, { shedinja });
  }
  return stats;
}

export function abilityOf(instance: PokemonInstance, species: SpeciesData): string {
  assertSpecies(instance, species);
  const abilities = speciesForm(species, instance.form)?.abilities ?? species.abilities;
  const ability = abilities[instance.abilitySlot] ?? abilities[0];
  if (!ability) throw new Error(`${species.displayName} não tem habilidade nos dados.`);
  return ability;
}

function assertSpecies(instance: PokemonInstance, species: SpeciesData): void {
  if (instance.species !== species.dex) {
    throw new Error(`Instância é da espécie #${instance.species}, mas recebeu dados de #${species.dex}.`);
  }
}
