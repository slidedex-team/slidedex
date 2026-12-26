import type { Container } from "../../core/container.js";
import { inRegion } from "../../db/saves.js";
import type { RegionId } from "../../domain/games.js";
import { loadWorld, mapLabel } from "../campaign/world.js";
import { sightingMapAllowed } from "../sighting/rules.js";

/** Um lugar do jogo: o mapa e o nome. */
export interface Spot {
  map: string;
  place: string;
}

/**
 * O que acontece no servidor (aparição, raid e Surto) vale nas duas regiões: map e place são o lugar em Kanto, e, com
 * Hoenn liberada, hoenn é onde quem joga lá encontra o mesmo Pokémon. O HP é um só.
 */
export interface TwinSpot extends Spot {
  hoenn?: Spot;
}

/** O lugar para quem joga na região (nenhum em Hoenn, se só vale em Kanto). */
export const spotFor = (where: TwinSpot, region: RegionId = "kanto"): Spot | undefined => (region === "hoenn" ? where.hoenn : where);

/** "**Route 1**", ou os dois lugares, para o que todo mundo lê. Com a região, só o dela. */
export function spotText(where: TwinSpot, region?: RegionId): string {
  const own = region && spotFor(where, region);
  if (own) return "**" + own.place + "**";
  return where.hoenn ? "**" + where.place + "** (Kanto) e **" + where.hoenn.place + "** (Hoenn)" : "**" + where.place + "**";
}

/** Onde pode aparecer alguma coisa: um lugar com mato, menos os de Hoenn que nem sempre dá para visitar (a maré da Shoal Cave, a Mirage Tower e a Mirage Island). */
export function wildSpot(map: string, region: RegionId = "kanto"): boolean {
  return Boolean(loadWorld(region).maps[map]?.encounters?.land) && sightingMapAllowed(map) && !/^MAP_MIRAGE_TOWER|^MAP_SHOAL_CAVE|^MAP_ROUTE130$/.test(map);
}

/** Os lugares da região por onde os treinadores passaram, com quem passou em cada um, seja qual for o save que cada um usa agora. */
export async function visitorsOf(container: Container, region: RegionId, members: { has(userId: string): boolean }): Promise<Map<string, string[]>> {
  const visitors = new Map<string, string[]>();
  for (const row of await inRegion(region, () => container.campaigns.places())) {
    if (!members.has(row.userId)) continue;
    for (const map of new Set([...row.visited, row.map])) if (wildSpot(map, region)) visitors.set(map, [...(visitors.get(map) ?? []), row.userId]);
  }
  return visitors;
}

/** O Pokémon mais forte da equipe de cada um, no save da região. */
export async function bestLevels(container: Container, region: RegionId, userIds: readonly string[]): Promise<number[]> {
  const levels: number[] = [];
  for (const userId of userIds) {
    const party = await inRegion(region, () => container.pokemon.party(userId));
    const best = Math.max(0, ...party.filter((owned) => !owned.data.isEgg).map((owned) => owned.data.level));
    if (best) levels.push(best);
  }
  return levels;
}

/** O lugar de Hoenn, sorteado entre os que alguém do servidor conhece. Com ela trancada, nenhum. */
export async function hoennSpot(container: Container, members: { has(userId: string): boolean }, pick: (visits: Map<string, number>) => string | undefined): Promise<{ spot: Spot; visitors: string[] } | undefined> {
  if (!(await container.access?.hoennOpen?.().catch(() => false))) return undefined;
  const visitors = await visitorsOf(container, "hoenn", members);
  const map = pick(new Map([...visitors].map(([id, list]) => [id, list.length])));
  return map ? { spot: { map, place: mapLabel(map) }, visitors: visitors.get(map)! } : undefined;
}
