import { readFileSync } from "node:fs";
import path from "node:path";
import { baseEdition, editionsOf, type EditionId, type RegionId } from "../../domain/games.js";
import { paths } from "../../shared/paths.js";
import { loadWorld, type World, type WorldMap } from "./world.js";

/** O que muda no mundo de uma versão (data/generated/editions.json, de tools/scraper/overworld/editions.ts). */
interface EditionDiff {
  encounters: Record<string, WorldMap["encounters"]>;
  scripts: World["scripts"]["scripts"];
}

let diffs: Partial<Record<EditionId, EditionDiff>> | undefined;
export const editionDiff = (edition: EditionId): EditionDiff | undefined =>
  (diffs ??= JSON.parse(readFileSync(path.join(paths.generatedData, "editions.json"), "utf8")) as Partial<Record<EditionId, EditionDiff>>)[edition];

const built = new WeakMap<World, Map<EditionId, World>>();

/**
 * O mundo na versão do save: os mesmos mapas e scripts do jogo de base, com os Pokémon selvagens e os scripts que mudam
 * trocados. O mundo de base nunca é mexido, e o de cada versão é montado uma vez.
 */
export function withEdition(world: World, edition: EditionId): World {
  if (edition === baseEdition(world.region)) return world;
  let versions = built.get(world);
  if (!versions) built.set(world, (versions = new Map()));
  let own = versions.get(edition);
  if (!own) {
    const diff = editionDiff(edition);
    const maps = { ...world.maps };
    for (const [id, encounters] of Object.entries(diff?.encounters ?? {})) if (maps[id]) maps[id] = { ...maps[id]!, encounters };
    own = { ...world, edition, maps, scripts: { ...world.scripts, scripts: { ...world.scripts.scripts, ...diff?.scripts } } };
    versions.set(edition, own);
  }
  return own;
}

/** O mundo da região em cada versão, para o que é de todos (os selvagens do chat, por exemplo) não deixar nenhuma de fora. */
export const editionWorlds = (region: RegionId): World[] => editionsOf(region).map((edition) => withEdition(loadWorld(region), edition));
