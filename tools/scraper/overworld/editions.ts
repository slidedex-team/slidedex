import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { DecompSource, type SourceRepo } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";
import { campaignMaps, FIELD_SCRIPT_ROOTS, type OverworldEncounters, type OverworldManifest } from "./scrapeOverworld.js";
import { compileCampaignScripts, type ScriptCommand } from "./scripts.js";
import { readFile } from "node:fs/promises";

/**
 * O que muda no mundo de uma versão para a outra (data/generated/editions.json): o jogo de cada região já está gravado na
 * versão de base (FireRed e Emerald), e aqui fica só a diferença. world.ts monta o mundo da versão por cima do de base.
 */
interface EditionDiff {
  /** as tabelas de encontro dos mapas em que elas mudam (null: sem Pokémon selvagem nessa versão) */
  encounters: Record<string, OverworldEncounters | null>;
  /** os scripts que mudam (os prêmios do Game Corner, por exemplo) */
  scripts: Record<string, ScriptCommand[]>;
}

type RawBlock = { encounter_rate: number; mons: { min_level: number; max_level: number; species: string }[] };
type RawEncounter = { map: string; base_label: string; land_mons?: RawBlock; water_mons?: RawBlock; fishing_mons?: RawBlock; rock_smash_mons?: RawBlock };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function encountersOf(source: DecompSource<SourceRepo>, suffix: string): Promise<Record<string, OverworldEncounters>> {
  const raw = JSON.parse(await source.read("src/data/wild_encounters.json")) as { wild_encounter_groups: { label: string; encounters: RawEncounter[] }[] };
  const group = raw.wild_encounter_groups.find((entry) => entry.label === "gWildMonHeaders")!;
  const pick = (block: RawBlock) => ({ rate: block.encounter_rate, mons: block.mons.map((mon) => ({ min: mon.min_level, max: mon.max_level, species: mon.species })) });
  const maps: Record<string, OverworldEncounters> = {};
  for (const entry of group.encounters) {
    if (!entry.base_label.endsWith(suffix) || maps[entry.map]) continue;
    maps[entry.map] = {
      ...(entry.land_mons ? { land: pick(entry.land_mons) } : {}),
      ...(entry.water_mons ? { water: pick(entry.water_mons) } : {}),
      ...(entry.fishing_mons ? { fishing: pick(entry.fishing_mons) } : {}),
      ...(entry.rock_smash_mons ? { rockSmash: pick(entry.rock_smash_mons) } : {}),
    };
  }
  return maps;
}

const manifestOf = async (folder: string) => JSON.parse(await readFile(path.join(folder, "overworld.json"), "utf8")) as OverworldManifest;

/** own: as tabelas da versão de base na mesma fonte, para não gravar um mapa que as duas versões têm igual. */
function diffOf(base: OverworldManifest, theirs: Record<string, OverworldEncounters>, rename = (map: string) => map, own: Record<string, OverworldEncounters> = {}): EditionDiff["encounters"] {
  const diff: EditionDiff["encounters"] = {};
  const unknown: string[] = [];
  for (const [raw, tables] of Object.entries(theirs)) {
    const map = rename(raw);
    if (own[raw] && same(own[raw], tables)) continue;
    if (!base.maps[map]) unknown.push(raw);
    else if (!same(base.maps[map]!.encounters ?? null, tables)) diff[map] = tables;
  }
  if (unknown.length) console.log("  sem par no jogo de base: " + unknown.join(", "));
  return diff;
}

/** Os mapas que o Emerald renomeou: o mesmo lugar, com o nome de Ruby e Sapphire. */
export const RUBY_NAMES: Record<string, string> = {
  MAP_UNDERWATER1: "MAP_UNDERWATER_ROUTE124",
  MAP_UNDERWATER2: "MAP_UNDERWATER_ROUTE126",
  // o Emerald abriu duas áreas novas a leste e ficou com os nomes delas
  MAP_SAFARI_ZONE_NORTHEAST: "MAP_SAFARI_ZONE_NORTH",
  MAP_SAFARI_ZONE_SOUTHEAST: "MAP_SAFARI_ZONE_SOUTH",
};

export async function scrapeEditions(): Promise<void> {
  const cache = path.join(paths.cache, "decomp");
  const kanto = await manifestOf(paths.generatedData);
  const hoenn = await manifestOf(path.join(paths.generatedData, "hoenn"));
  const firered = await DecompSource.open("pokefirered", cache);
  const roots = new Set<string>(FIELD_SCRIPT_ROOTS);
  for (const map of Object.values(kanto.maps)) {
    roots.add(map.name + "_MapScripts");
    for (const entry of [...map.objects, ...map.bgs, ...map.coords]) if (entry.script && entry.script !== "0x0") roots.add(entry.script);
  }
  const names = await campaignMaps(firered);
  const [red, green] = [await compileCampaignScripts(firered, names, [...roots]), await compileCampaignScripts(firered, names, [...roots], undefined, new Set(["LEAFGREEN"]))];
  const scripts = Object.fromEntries(Object.entries(green.scripts).filter(([label, commands]) => !same(commands, red.scripts[label])));
  const ruby = await DecompSource.open("pokeruby", cache);
  const place = (map: string) => RUBY_NAMES[map] ?? map;
  const editions: Record<string, EditionDiff> = {
    leafgreen: { encounters: diffOf(kanto, await encountersOf(firered, "_LeafGreen"), undefined, await encountersOf(firered, "_FireRed")), scripts },
    ruby: { encounters: diffOf(hoenn, await encountersOf(ruby, "_Ruby"), place), scripts: {} },
    sapphire: { encounters: diffOf(hoenn, await encountersOf(ruby, "_Sapphire"), place), scripts: {} },
  };
  await writeFileAtomic(path.join(paths.generatedData, "editions.json"), JSON.stringify(editions));
  for (const [name, diff] of Object.entries(editions)) console.log(name + ": " + Object.keys(diff.encounters).length + " mapas com outros selvagens, " + Object.keys(diff.scripts).length + " scripts");
}
