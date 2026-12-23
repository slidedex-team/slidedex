import { MAROGHOST_DEX, belialData } from "../../domain/belial.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { SpriteVersionGroup } from "../../domain/games.js";
import type {
  AbilityData,
  EvolutionData,
  GameDataBundle,
  GameDataMeta,
  GrowthRate,
  ItemData,
  Learnsets,
  MachineData,
  MoveData,
  SpeciesData,
  VersionLearnset,
} from "../../domain/gamedata.js";
import { typeEffectiveness, type PokemonType, type TypeMatchup } from "../../domain/types.js";
import { paths } from "../../shared/paths.js";
import { normalizeName } from "../../shared/text.js";

const FILES = {
  meta: "meta.json",
  species: "species.json",
  moves: "moves.json",
  abilities: "abilities.json",
  items: "items.json",
  evolutions: "evolutions.json",
  learnsets: "learnsets.json",
  machines: "machines.json",
  typeChart: "type-chart.json",
  growthRates: "growth-rates.json",
} as const satisfies Record<keyof GameDataBundle, string>;

function indexBy<T>(entries: T[], keys: (entry: T) => (string | number)[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const entry of entries) for (const key of keys(entry)) map.set(String(key), entry);
  return map;
}

function lookup<T>(map: Map<string, T>, query: string | number): T | undefined {
  if (typeof query === "number") return map.get(String(query));
  const trimmed = query.trim().replace(/^#/, "");
  return /^\d+$/.test(trimmed) ? map.get(String(Number(trimmed))) : map.get(normalizeName(trimmed));
}

function fuzzy<T extends { name: string; displayName: string }>(entries: T[], query: string, limit: number): T[] {
  const needle = normalizeName(query);
  if (!needle) return [];
  return entries
    .map((entry) => {
      const name = entry.name;
      const score = name.startsWith(needle) ? 0 : name.includes(needle) ? 1 : needle.includes(name) ? 2 : 3;
      return { entry, score };
    })
    .filter(({ score }) => score < 3)
    .sort((a, b) => a.score - b.score || a.entry.name.localeCompare(b.entry.name))
    .slice(0, limit)
    .map(({ entry }) => entry);
}

export class GameData {
  private readonly speciesIndex: Map<string, SpeciesData>;
  private readonly moveIndex: Map<string, MoveData>;
  private readonly itemIndex: Map<string, ItemData>;
  private readonly abilityIndex: Map<string, AbilityData>;

  constructor(private readonly bundle: GameDataBundle) {
    this.speciesIndex = indexBy(bundle.species, (s) => [s.dex, s.name, normalizeName(s.displayName)]);
    this.moveIndex = indexBy(bundle.moves, (m) => [m.name, normalizeName(m.displayName)]);
    this.itemIndex = indexBy(bundle.items, (i) => [i.name, normalizeName(i.displayName), i.name.replace(/-/g, "")]);
    // o nome da constante do jogo (ITEM_ITEMFINDER, ITEM_X_DEFEND), que os scripts usam, onde o nome do PokéAPI é outro
    for (const item of bundle.items) {
      const key = normalizeName(item.constant.replace(/^ITEM_/, "").replace(/_/g, "-"));
      if (!this.itemIndex.has(key)) this.itemIndex.set(key, item);
    }
    this.abilityIndex = indexBy(bundle.abilities, (a) => [a.name, normalizeName(a.displayName)]);
  }

  static async load(directory = paths.gen3Data): Promise<GameData> {
    const entries = await Promise.all(
      Object.entries(FILES).map(async ([key, file]) => {
        try {
          return [key, JSON.parse(await readFile(path.join(directory, file), "utf8"))] as const;
        } catch {
          throw new Error(`Dados da Gen 3 ausentes (${file}). Rode "npm run scrape:data".`);
        }
      }),
    );
    return new GameData(Object.fromEntries(entries) as GameDataBundle);
  }

  get meta(): GameDataMeta {
    return this.bundle.meta;
  }

  get allSpecies(): readonly SpeciesData[] {
    return this.bundle.species;
  }

  get allMoves(): readonly MoveData[] {
    return this.bundle.moves;
  }

  get allItems(): readonly ItemData[] {
    return this.bundle.items;
  }

  get allAbilities(): readonly AbilityData[] {
    return this.bundle.abilities;
  }

  get typeChart(): readonly TypeMatchup[] {
    return this.bundle.typeChart;
  }

  species(query: string | number): SpeciesData | undefined {
    // o Maroghost do Belial só existe pelo número, para a batalha: nenhuma busca nem lista mostra ele
    if (query === MAROGHOST_DEX) return belialData().species;
    return lookup(this.speciesIndex, query);
  }

  move(query: string | number): MoveData | undefined {
    if (typeof query === "number" || /^\d+$/.test(query.trim())) return this.bundle.moves[Number(query) - 1];
    return lookup(this.moveIndex, query);
  }

  item(query: string): ItemData | undefined {
    return lookup(this.itemIndex, query);
  }

  ability(query: string): AbilityData | undefined {
    return lookup(this.abilityIndex, query);
  }

  suggestSpecies(query: string, limit = 5): SpeciesData[] {
    return fuzzy(this.bundle.species, query, limit);
  }

  suggestMoves(query: string, limit = 5): MoveData[] {
    return fuzzy(this.bundle.moves, query, limit);
  }

  suggestItems(query: string, limit = 5): ItemData[] {
    return fuzzy(this.bundle.items, query, limit);
  }

  learnset(species: string, versionGroup: SpriteVersionGroup): VersionLearnset | undefined {
    // o Maroghost é um Marowak (os golpes dele vêm todos da equipe do Belial)
    return (this.bundle.learnsets as Learnsets)[species === "maroghost" ? "marowak" : species]?.[versionGroup];
  }

  machines(versionGroup: SpriteVersionGroup): readonly MachineData[] {
    return this.bundle.machines[versionGroup] ?? [];
  }

  evolutionsFrom(dex: number): EvolutionData[] {
    return this.bundle.evolutions.filter((evolution) => evolution.from === dex);
  }

  evolutionsTo(dex: number): EvolutionData[] {
    return this.bundle.evolutions.filter((evolution) => evolution.to === dex);
  }

  effectiveness(attacker: PokemonType, defenders: readonly PokemonType[]): number {
    return typeEffectiveness(this.bundle.typeChart, attacker, defenders);
  }

  experienceForLevel(growthRate: GrowthRate, level: number): number {
    const table = this.bundle.growthRates[growthRate];
    return table[Math.min(Math.max(level, 1), 100) - 1] ?? 0;
  }
}
