import type { SpeciesData, SpeciesForm } from "../gamedata.js";
import { calcStat, STAT_KEYS, type StatBlock } from "../stats.js";
import { DEOXYS_EMERALD_BASE_STATS, DEOXYS_FIRERED_BASE_STATS, DEOXYS_LEAFGREEN_BASE_STATS } from "./deoxys.js";
import { SPECIES_DEOXYS, SPECIES_SHEDINJA, type PokemonInstance } from "./types.js";

export { DEOXYS_FIRERED_BASE_STATS };

/**
 * Os atributos base que o jogo usa: o Deoxys tem a forma do cartucho, Attack no FireRed, Defense no LeafGreen, Speed no Emerald e Normal em Ruby e Sapphire (GetMonData de
 * MON_DATA_ATK a MON_DATA_SPDEF chama o GetDeoxysStat, pokemon.c:2921-2941 e 6157); na link battle o GetDeoxysStat
 * devolve 0 e valem os atributos guardados, os da forma Normal (gSpeciesInfo). O HP sempre sai do gSpeciesInfo.
 */
export function baseStatsOf(species: SpeciesData, form?: string, options: { link?: boolean } & Partial<Pick<PokemonInstance, "leafGreen" | "hoennForm">> = {}): StatBlock {
  if (species.dex === SPECIES_DEOXYS) {
    if (options.link || options.hoennForm === "normal") return species.baseStats;
    const own = options.leafGreen ? DEOXYS_LEAFGREEN_BASE_STATS : options.hoennForm ? DEOXYS_EMERALD_BASE_STATS : DEOXYS_FIRERED_BASE_STATS;
    return { ...own, hp: species.baseStats.hp };
  }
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
  const base = baseStatsOf(species, instance.form, { ...options, ...(instance.leafGreen ? { leafGreen: true } : {}), ...(instance.hoennForm ? { hoennForm: instance.hoennForm } : {}) });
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
