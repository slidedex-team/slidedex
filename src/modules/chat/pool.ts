import type { SpeciesData } from "../../domain/gamedata.js";
import { editionWorlds } from "../campaign/edition.js";
import { isPostGame } from "../region/postGame.js";
import { wildPool, type WildEntry } from "./rules.js";

/** Só entra quem já aparece até este nível: a missão da semana não pode pedir um lugar do fim da história. */
const WEEKLY_MAX_LEVEL = 20;

const pools = new WeakMap<object, WildEntry[]>();

/**
 * De onde sai o Pokémon da semana, no bot e no site: os que vivem no mato e nas cavernas de Kanto antes da Liga, no
 * FireRed e no LeafGreen, para todo mundo ter como achar.
 */
export function weeklyPool(data: { species(name: string): SpeciesData | undefined }): WildEntry[] {
  let pool = pools.get(data);
  if (!pool) {
    const dexOf = (constant: string) => data.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"))?.dex;
    const [first = [], ...others] = editionWorlds("kanto").map((world) =>
      wildPool(
        Object.entries(world.maps).flatMap(([map, { encounters }]) => (encounters?.land && !isPostGame(map, "kanto") ? [{ encounters: { land: encounters.land } }] : [])),
        dexOf,
      ),
    );
    pool = first.flatMap((entry) => {
      const same = others.map((list) => list.find((other) => other.dex === entry.dex));
      return entry.min <= WEEKLY_MAX_LEVEL && same.every((other) => other !== undefined) ? [{ ...entry, weight: Math.min(entry.weight, ...same.map((other) => other.weight)) }] : [];
    });
    pools.set(data, pool);
  }
  return pool;
}
