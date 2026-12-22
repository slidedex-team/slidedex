import type { SpeciesData, SpeciesForm } from "../gamedata.js";
import { calcStat, STAT_KEYS, type StatBlock } from "../stats.js";
import { SPECIES_DEOXYS, SPECIES_SHEDINJA, type PokemonInstance } from "./types.js";

/** sDeoxysBaseStats do FireRed (pokemon.c:1642): a forma Attack, que o GetDeoxysStat usa fora de link battle. */
export const DEOXYS_FIRERED_BASE_STATS: StatBlock = { hp: 50, attack: 180, defense: 20, speed: 150, spAttack: 180, spDefense: 20 };

/**
 * Os atributos base que o jogo usa: o Deoxys tem a forma Attack do FireRed em qualquer forma guardada (GetMonData de
 * MON_DATA_ATK a MON_DATA_SPDEF chama o GetDeoxysStat, pokemon.c:2921-2941 e 6157); na link battle o GetDeoxysStat
 * devolve 0 e valem os atributos guardados, os da forma Normal (gSpeciesInfo). O HP sempre sai do gSpeciesInfo.
 */
export function baseStatsOf(species: SpeciesData, form?: string, options: { link?: boolean } = {}): StatBlock {
  if (species.dex === SPECIES_DEOXYS) return options.link ? species.baseStats : { ...DEOXYS_FIRERED_BASE_STATS, hp: species.baseStats.hp };
  return (form === undefined ? undefined : speciesForm(species, form)?.baseStats) ?? species.baseStats;
}

export function speciesForm(species: SpeciesData, form: string): SpeciesForm | undefined {
  return species.forms.find((entry) => entry.key === form);
}

/**
 * Os atributos guardados pelo último CalculateMonStats (pokemon.c:2102): os EVs ganhos depois dele ainda não contam. O
 * GetDeoxysStat (pokemon.c:6157) refaz os do Deoxys na leitura, já com os EVs de agora; só o PS dele é o guardado.
 */
export function pokemonStats(instance: PokemonInstance, species: SpeciesData, options: { link?: boolean } = {}): StatBlock {
  assertSpecies(instance, species);
  const base = baseStatsOf(species, instance.form, options);
  const shedinja = species.dex === SPECIES_SHEDINJA;
  const saved = instance.statEvs ?? instance.evs;
  const live = species.dex === SPECIES_DEOXYS && !options.link ? instance.evs : saved;
  const stats = {} as StatBlock;
  for (const stat of STAT_KEYS) {
    stats[stat] = calcStat(stat, base[stat], instance.ivs[stat], (stat === "hp" ? saved : live)[stat], instance.level, instance.nature, { shedinja });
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
