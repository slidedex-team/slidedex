import type { SpeciesData } from "../gamedata.js";
import { levelForExperience } from "../pokemon/experience.js";
import { pokemonStats } from "../pokemon/stats.js";
import { SPECIES_SHEDINJA, type PokemonDataSource, type PokemonInstance } from "../pokemon/types.js";

export function requireSpecies(data: Pick<PokemonDataSource, "species">, dex: number): SpeciesData {
  const species = data.species(dex);
  if (!species) throw new Error(`Espécie #${dex} não existe nos dados da Gen 3.`);
  return species;
}

export function maxHpOf(data: Pick<PokemonDataSource, "species">, pokemon: PokemonInstance): number {
  return pokemonStats(pokemon, requireSpecies(data, pokemon.species)).hp;
}

export function currentHpOf(data: Pick<PokemonDataSource, "species">, pokemon: PokemonInstance): number {
  return pokemon.hp ?? maxHpOf(data, pokemon);
}

export interface Recalculated {
  pokemon: PokemonInstance;
  /** gBattleScripting.levelUpHP: novo PS máx. menos o antigo, no mínimo 1 (usado pelo Rare Candy). */
  levelUpHp: number;
}

/**
 * CalculateMonStats (pokeemerald/pokefirered src/pokemon.c). `pokemon` já traz a mudança (espécie, EXP
 * ou EVs) e `oldMaxHp` é o PS máx. antes dela. O nível sai da EXP, o PS máx. é recalculado e o dano
 * sofrido se mantém: PS atual += novo máx. - velho máx. Pokémon desmaiado continua com 0. Shedinja fica
 * com 1. Quando a conta daria PS <= 0 (glitch do Pomeg), aplicamos o BUGFIX do pret e deixamos 1.
 * O resultado volta com `hp: null` quando o PS fica cheio.
 */
export function calculateMonStats(data: Pick<PokemonDataSource, "species" | "experienceForLevel">, pokemon: PokemonInstance, oldMaxHp: number): Recalculated {
  const species = requireSpecies(data, pokemon.species);
  const currentHp = pokemon.hp ?? oldMaxHp;
  const level = levelForExperience(data, species.growthRate, pokemon.experience);
  const leveled = { ...pokemon, level };
  delete leveled.statEvs;
  const newMaxHp = pokemonStats(leveled, species).hp;
  const levelUpHp = newMaxHp - oldMaxHp || 1;

  let hp: number;
  if (species.dex === SPECIES_SHEDINJA) {
    hp = currentHp !== 0 || oldMaxHp === 0 ? 1 : 0;
  } else if (currentHp === 0 && oldMaxHp === 0) {
    hp = newMaxHp;
  } else if (currentHp !== 0) {
    hp = Math.max(1, currentHp + newMaxHp - oldMaxHp);
  } else {
    hp = 0;
  }
  return { pokemon: { ...leveled, hp: hp >= newMaxHp ? null : hp }, levelUpHp };
}

/** Atalho para `calculateMonStats` quando se tem a instância de antes da mudança. */
export function recalculateStats(
  data: Pick<PokemonDataSource, "species" | "experienceForLevel">,
  before: PokemonInstance,
  after: PokemonInstance,
): PokemonInstance {
  return calculateMonStats(data, after, maxHpOf(data, before)).pokemon;
}
