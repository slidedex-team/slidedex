import type { GrowthRate } from "../gamedata.js";
import { levelUpOf } from "./deoxys.js";
import { MAX_LEVEL, type PokemonDataSource, type PokemonInstance } from "./types.js";

export interface ExperienceGain {
  pokemon: PokemonInstance;
  levelsGained: number;
  newMoves: string[];
}

export function levelForExperience(data: Pick<PokemonDataSource, "experienceForLevel">, growthRate: GrowthRate, exp: number): number {
  let level = 1;
  while (level <= MAX_LEVEL && data.experienceForLevel(growthRate, level) <= exp) level++;
  // GetLevelFromMonExp daria 0 com EXP 0 (o nível 1 vale 1); Pokémon antigos do SlideDex foram criados com 0
  return Math.max(1, level - 1);
}

export function gainExperience(data: PokemonDataSource, instance: PokemonInstance, amount: number): ExperienceGain {
  if (!Number.isInteger(amount) || amount < 0) throw new RangeError(`Experiência inválida: ${amount}`);
  const species = data.species(instance.species);
  if (!species) throw new Error(`Espécie #${instance.species} não existe nos dados da Gen 3.`);
  if (instance.level >= MAX_LEVEL || instance.isEgg) return { pokemon: instance, levelsGained: 0, newMoves: [] };

  const cap = data.experienceForLevel(species.growthRate, MAX_LEVEL);
  const experience = Math.min(instance.experience + amount, cap);
  const level = Math.max(instance.level, levelForExperience(data, species.growthRate, experience));
  const levelUp = levelUpOf(data, species, instance.versionGroup, instance.form);
  const known = new Set(instance.moves.map((slot) => slot.move));
  const newMoves: string[] = [];
  for (let reached = instance.level + 1; reached <= level; reached++) {
    for (const entry of levelUp) {
      if (entry.level !== reached || known.has(entry.move)) continue;
      known.add(entry.move);
      newMoves.push(entry.move);
    }
  }

  return { pokemon: { ...instance, experience, level }, levelsGained: level - instance.level, newMoves };
}
