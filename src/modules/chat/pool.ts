import { editionWorlds } from "../campaign/edition.js";
import type { RegionId } from "../../domain/games.js";
import type { SpeciesData } from "../../domain/gamedata.js";
import { wildPool, type WildEntry } from "./rules.js";

const pools = new WeakMap<object, Map<RegionId, WildEntry[]>>();

/**
 * Os selvagens que o chat sorteia: os de todas as versões da região juntos, para ninguém ficar sem o que falta na sua.
 * O Pokémon da semana sai do de Kanto, no bot e no site.
 */
export function regionWildPool(data: { species(name: string): SpeciesData | undefined }, region: RegionId = "kanto"): WildEntry[] {
  let known = pools.get(data);
  if (!known) pools.set(data, (known = new Map()));
  let pool = known.get(region);
  if (!pool) known.set(region, (pool = wildPool(editionWorlds(region).flatMap((world) => Object.values(world.maps)), (constant) => data.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"))?.dex)));
  return pool;
}
