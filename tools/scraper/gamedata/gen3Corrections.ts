import { idFromUrl, type MovePastValues, type Move, type Pokemon, type PokemonStat } from "../pokeapi/types.js";

export const TARGET_GENERATION = 3;

const generationOf = (resource: { url: string }) => idFromUrl(resource.url);

function earliestFrom<T extends { generation: { url: string } }>(entries: T[] | undefined): T[] {
  return (entries ?? [])
    .filter((entry) => generationOf(entry.generation) >= TARGET_GENERATION)
    .sort((a, b) => generationOf(a.generation) - generationOf(b.generation));
}

export function gen3Types(pokemon: Pokemon): string[] {
  const past = earliestFrom(pokemon.past_types)[0];
  const slots = past ? past.types : pokemon.types;
  return [...slots].sort((a, b) => a.slot - b.slot).map((slot) => slot.type.name);
}

export function gen3Stats(pokemon: Pokemon): Map<string, PokemonStat> {
  const stats = new Map(pokemon.stats.map((stat) => [stat.stat.name, stat]));
  const past = earliestFrom(pokemon.past_stats);
  for (const name of stats.keys()) {
    const override = past.flatMap((entry) => entry.stats).find((stat) => stat.stat.name === name);
    if (override) stats.set(name, override);
  }
  return stats;
}

export function gen3Abilities(pokemon: Pokemon): string[] {
  const slots = new Map<number, string | null>();
  for (const slot of pokemon.abilities) if (!slot.is_hidden) slots.set(slot.slot, slot.ability?.name ?? null);
  const past = earliestFrom(pokemon.past_abilities);
  for (const slotNumber of [1, 2]) {
    const override = past.flatMap((entry) => entry.abilities).find((slot) => slot.slot === slotNumber && !slot.is_hidden);
    if (override) slots.set(slotNumber, override.ability?.name ?? null);
  }
  return [...slots.entries()]
    .filter(([slot, name]) => slot <= 2 && name)
    .sort(([a], [b]) => a - b)
    .map(([, name]) => name!);
}

export interface Gen3MoveValues {
  power: number;
  accuracy: number;
  pp: number;
  effectChance: number;
  type: string;
}

export function gen3MoveValues(move: Move, versionGroupInfo: (name: string) => { generation: number; order: number }): Gen3MoveValues {
  const later = move.past_values
    .map((entry) => ({ entry, info: versionGroupInfo(entry.version_group.name) }))
    .filter(({ info }) => info.generation > TARGET_GENERATION)
    .sort((a, b) => a.info.order - b.info.order)
    .map(({ entry }) => entry);
  const pick = <K extends keyof MovePastValues>(field: K): MovePastValues[K] | undefined =>
    later.find((entry) => entry[field] !== null)?.[field];
  return {
    power: pick("power") ?? move.power ?? 0,
    accuracy: pick("accuracy") ?? move.accuracy ?? 0,
    pp: pick("pp") ?? move.pp ?? 0,
    effectChance: pick("effect_chance") ?? move.effect_chance ?? 0,
    type: (pick("type") ?? move.type)!.name,
  };
}
