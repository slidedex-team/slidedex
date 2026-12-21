import path from "node:path";
import { SPRITE_VERSION_GROUPS, type SpriteVersionGroup } from "../../../src/domain/games.js";
import type {
  AbilityData,
  EvolutionData,
  GameDataMeta,
  GrowthRate,
  ItemData,
  Learnsets,
  LevelUpMove,
  MachineData,
  MoveData,
  SpeciesData,
  SpeciesForm,
  VersionLearnset,
} from "../../../src/domain/gamedata.js";
import { STAT_KEYS, type StatBlock, type StatKey } from "../../../src/domain/stats.js";
import { gen3MoveCategory, type PokemonType } from "../../../src/domain/types.js";
import { paths } from "../../../src/shared/paths.js";
import { parseGen3Decomp, toKebab, type DecompGen3, type DecompItem, type DecompSpecies } from "../decomp/gen3.js";
import { DecompSource } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";
import { createProgress } from "../lib/progress.js";
import type { PokeApiClient } from "../pokeapi/client.js";
import {
  cleanText,
  english,
  idFromUrl,
  type Ability,
  type FlavorTextEntry,
  type GrowthRate as ApiGrowthRate,
  type Item,
  type Machine,
  type Move,
  type Pokemon,
  type PokemonForm,
  type PokemonSpecies,
  type VersionGroup,
} from "../pokeapi/types.js";
import { gen3Abilities, gen3MoveValues, gen3Stats, gen3Types } from "./gen3Corrections.js";

const NATIONAL_DEX_MAX = 386;
const MOVE_MAX = 354;
const SPECIES_VERSIONS = ["firered", "leafgreen", "ruby", "sapphire", "emerald"];
const GROWTH_RATES: Record<GrowthRate, string> = {
  "medium-fast": "medium",
  erratic: "slow-then-very-fast",
  fluctuating: "fast-then-very-slow",
  "medium-slow": "medium-slow",
  fast: "fast",
  slow: "slow",
};
const API_STAT_KEYS: Record<StatKey, string> = {
  hp: "hp",
  attack: "attack",
  defense: "defense",
  speed: "speed",
  spAttack: "special-attack",
  spDefense: "special-defense",
};
const ITEM_SLUG_ALIASES: Record<string, string> = {
  ITEM_PARALYZE_HEAL: "paralyze-heal",
  ITEM_PARLYZ_HEAL: "paralyze-heal",
  ITEM_ENERGYPOWDER: "energy-powder",
  ITEM_BRIGHTPOWDER: "bright-powder",
  ITEM_TWISTEDSPOON: "twisted-spoon",
  ITEM_DEEPSEATOOTH: "deep-sea-tooth",
  ITEM_DEEPSEASCALE: "deep-sea-scale",
  ITEM_SILPHSCOPE: "silph-scope",
  ITEM_SS_TICKET: "ss-ticket",
  ITEM_THUNDERSTONE: "thunder-stone",
  ITEM_X_DEFEND: "x-defense",
  ITEM_X_SPECIAL: "x-sp-atk",
  ITEM_NEVER_MELT_ICE: "never-melt-ice",
  ITEM_NEVERMELTICE: "never-melt-ice",
  ITEM_BLACKGLASSES: "black-glasses",
  ITEM_BLACK_GLASSES: "black-glasses",
  ITEM_KINGS_ROCK: "kings-rock",
  ITEM_UP_GRADE: "up-grade",
  ITEM_DEVON_SCOPE: "devon-scope",
  ITEM_POKEBLOCK_CASE: "pokeblock-case",
  ITEM_TM_CASE: "tm-case",
  ITEM_BERRY_POUCH: "berry-pouch",
  ITEM_ITEMFINDER: "dowsing-machine",
  ITEM_ROOM_1_KEY: "rm-1-key",
  ITEM_ROOM_2_KEY: "rm-2-key",
  ITEM_ROOM_4_KEY: "rm-4-key",
  ITEM_ROOM_6_KEY: "rm-6-key",
  ITEM_MYSTIC_TICKET: "mysticticket",
  ITEM_AURORA_TICKET: "auroraticket",
};

const EGG_GROUP_ALIASES: Record<string, string> = { undiscovered: "no-eggs-discovered" };
const eggGroupName = (constant: string) => {
  const name = toKebab(constant, "EGG_GROUP_");
  return EGG_GROUP_ALIASES[name] ?? name;
};

export interface Discrepancy {
  kind: string;
  subject: string;
  field: string;
  pokeapi?: unknown;
  decomp?: unknown;
  note?: string;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function flavorByVersion(entries: FlavorTextEntry[], versions: readonly string[], key: "version" | "version_group") {
  const text: Record<string, string> = {};
  for (const entry of entries) {
    const name = entry[key]?.name;
    const body = entry.flavor_text ?? entry.text;
    if (entry.language.name === "en" && name && body && versions.includes(name) && !text[name]) text[name] = cleanText(body);
  }
  return text;
}

function titleCase(value: string): string {
  return value.toLowerCase().replace(/(^|[\s-])(\w)/g, (match) => match.toUpperCase()).replace(/Pok[eé]/g, "Poké");
}

function statBlock(get: (key: StatKey) => number): StatBlock {
  return Object.fromEntries(STAT_KEYS.map((key) => [key, get(key)])) as StatBlock;
}

function evolutionMethod(method: string): string {
  return method.toLowerCase().replace(/_/g, "-");
}

async function mapConcurrent<T, R>(items: T[], label: string, fn: (item: T) => Promise<R>): Promise<R[]> {
  const progress = createProgress(label, items.length);
  return Promise.all(
    items.map(async (item) => {
      const result = await fn(item);
      progress.tick();
      return result;
    }),
  );
}

export async function scrapeGameData(api: PokeApiClient, options: { decompRef?: string } = {}) {
  const decompCache = path.join(paths.cache, "decomp");
  const [emerald, firered] = await Promise.all([
    DecompSource.open("pokeemerald", decompCache, options.decompRef).then(parseGen3Decomp),
    DecompSource.open("pokefirered", decompCache, options.decompRef).then(parseGen3Decomp),
  ]);
  console.log(`Decomps: pokeemerald@${emerald.commit.slice(0, 10)}, pokefirered@${firered.commit.slice(0, 10)}`);
  const report: Discrepancy[] = [];

  const dexNumbers = Array.from({ length: NATIONAL_DEX_MAX }, (_, i) => i + 1);
  const moveIds = Array.from({ length: MOVE_MAX }, (_, i) => i + 1);

  const speciesApi = await mapConcurrent(dexNumbers, "Espécies (PokéAPI)", async (dex) => {
    const species = await api.get<PokemonSpecies>(`pokemon-species/${dex}`);
    const varieties = await Promise.all(
      species.varieties.map(async (variety) => {
        const pokemon = await api.get<Pokemon>(`pokemon/${idFromUrl(variety.pokemon.url)}`);
        const form = await api.get<PokemonForm>(`pokemon-form/${idFromUrl(pokemon.forms[0]!.url)}`);
        const group = await api.get<VersionGroup>(`version-group/${form.version_group.name}`);
        return { isDefault: variety.is_default, pokemon, form, generation: idFromUrl(group.generation.url) };
      }),
    );
    return { species, varieties: varieties.filter((variety) => variety.generation <= 3) };
  });

  const movesApi = await mapConcurrent(moveIds, "Moves (PokéAPI)", (id) => api.get<Move>(`move/${id}`));
  const versionGroupNames = new Set(movesApi.flatMap((move) => move.past_values.map((value) => value.version_group.name)));
  const versionGroups = new Map(
    await Promise.all(
      [...versionGroupNames].map(async (name) => {
        const group = await api.get<VersionGroup>(`version-group/${name}`);
        return [name, { generation: idFromUrl(group.generation.url), order: group.order }] as const;
      }),
    ),
  );
  const versionGroupInfo = (name: string) => versionGroups.get(name) ?? { generation: 99, order: 999 };

  const abilityEntries = [...emerald.abilities.values()];
  const abilitiesApi = await mapConcurrent(abilityEntries, "Habilidades (PokéAPI)", (ability) =>
    api.tryGet<Ability>(`ability/${toKebab(ability.constant, "ABILITY_")}`),
  );

  const decompItems = new Map<number, DecompItem>(firered.items);
  for (const [id, item] of emerald.items) decompItems.set(id, item);
  const itemEntries = [...decompItems.values()].sort((a, b) => a.id - b.id);
  const itemsApi = await mapConcurrent(itemEntries, "Itens (PokéAPI)", async (item) => {
    const slug = ITEM_SLUG_ALIASES[item.constant] ?? toKebab(item.constant, "ITEM_");
    const found = await api.tryGet<Item>(`item/${slug}`);
    const gen3Index = found?.game_indices.find((index) => index.generation.name === "generation-iii")?.game_index;
    if (found && gen3Index !== undefined && gen3Index !== item.id) {
      report.push({ kind: "item-match", subject: item.constant, field: "gen3-index", pokeapi: gen3Index, decomp: item.id });
    }
    return found;
  });

  const machineRefs = movesApi.flatMap((move) =>
    move.machines.filter((machine) => (SPRITE_VERSION_GROUPS as readonly string[]).includes(machine.version_group.name)),
  );
  const machinesApi = await mapConcurrent(machineRefs, "TMs/HMs (PokéAPI)", (ref) =>
    api.get<Machine>(`machine/${idFromUrl(ref.machine.url)}`),
  );

  const growthApi = await Promise.all(
    Object.entries(GROWTH_RATES).map(async ([key, slug]) => [key, await api.get<ApiGrowthRate>(`growth-rate/${slug}`)] as const),
  );

  // ---- mapeamentos -------------------------------------------------------
  const speciesConstantToDex = new Map<string, number>();
  for (const { species } of speciesApi) {
    const constant = `SPECIES_${species.name.toUpperCase().replace(/-/g, "_")}`;
    if (!emerald.species.has(constant)) throw new Error(`Espécie ${species.name} sem correspondente no decomp (${constant})`);
    speciesConstantToDex.set(constant, species.id);
  }
  const moveNameById = new Map(movesApi.map((move) => [move.id, move.name]));
  const moveNameByConstant = (constant: string) => {
    const id = emerald.defines.get(constant);
    const name = id === undefined ? undefined : moveNameById.get(id);
    if (!name) throw new Error(`Move desconhecido: ${constant}`);
    return name;
  };
  const abilityNameByConstant = new Map(
    abilityEntries.map((ability, i) => [ability.constant, abilitiesApi[i]?.name ?? toKebab(ability.constant, "ABILITY_")]),
  );
  const itemNameByConstant = new Map(
    itemEntries.map((item, i) => [item.constant, itemsApi[i]?.name ?? toKebab(item.constant, "ITEM_")]),
  );
  const itemName = (constant: string | null) => (constant ? (itemNameByConstant.get(constant) ?? toKebab(constant, "ITEM_")) : null);

  // ---- abilities --------------------------------------------------------
  const abilities: AbilityData[] = abilityEntries.map((ability, i) => {
    const fromApi = abilitiesApi[i];
    if (!fromApi) report.push({ kind: "ability-match", subject: ability.constant, field: "pokeapi", note: "sem correspondente na PokéAPI" });
    return {
      id: ability.id,
      name: abilityNameByConstant.get(ability.constant)!,
      displayName: (fromApi && english(fromApi.names)?.name) ?? titleCase(ability.name),
      description: ability.description,
      shortEffect: (fromApi && english(fromApi.effect_entries)?.short_effect) ?? "",
    };
  });

  // ---- moves ------------------------------------------------------------
  const moves: MoveData[] = movesApi.map((move) => {
    const emeraldMove = emerald.moves.get(move.id)!;
    const frlg = firered.moves.get(move.id);
    // o jogo do bot é o FireRed: quando os dois decomps divergem (Kinesis, Nature Power, Snatch), vale o pokefirered
    const decomp = frlg ?? emeraldMove;
    const apiValues = gen3MoveValues(move, versionGroupInfo);
    const compare = (field: string, apiValue: unknown, decompValue: unknown) => {
      if (!same(apiValue, decompValue)) report.push({ kind: "move", subject: move.name, field, pokeapi: apiValue, decomp: decompValue });
    };
    compare("power", apiValues.power, decomp.power <= 1 && apiValues.power === 0 ? 0 : decomp.power);
    compare("accuracy", apiValues.accuracy, decomp.accuracy);
    compare("pp", apiValues.pp, decomp.pp);
    compare("priority", move.priority, decomp.priority);
    compare("type", apiValues.type, decomp.type === "mystery" ? "unknown" : decomp.type);
    compare("effectChance", apiValues.effectChance, decomp.effectChance);
    if (frlg && !same({ ...frlg }, { ...emeraldMove })) {
      report.push({ kind: "decomp-frlg-vs-emerald", subject: move.name, field: "move", note: JSON.stringify({ frlg, emerald: emeraldMove }) });
    }
    const effect = english(move.effect_entries);
    return {
      id: move.id,
      name: move.name,
      displayName: english(move.names)?.name ?? titleCase(move.name),
      type: decomp.type,
      category: gen3MoveCategory(decomp.type, decomp.power),
      power: decomp.power,
      accuracy: decomp.accuracy,
      pp: decomp.pp,
      priority: decomp.priority,
      effect: decomp.effect,
      effectChance: decomp.effectChance,
      target: decomp.target,
      flags: decomp.flags,
      shortEffect: cleanText(effect?.short_effect ?? "").replace(/\$effect_chance/g, String(decomp.effectChance)),
      flavorText: flavorByVersion(move.flavor_text_entries, SPRITE_VERSION_GROUPS, "version_group"),
      contestType: move.contest_type?.name ?? null,
    };
  });

  // ---- items ------------------------------------------------------------
  const items: ItemData[] = itemEntries.map((item, i) => {
    const fromApi = itemsApi[i];
    if (!fromApi) report.push({ kind: "item-match", subject: item.constant, field: "pokeapi", note: "sem correspondente na PokéAPI" });
    // preço e texto da mochila do FireRed (items.json do pokefirered): a PokéAPI põe o texto do Emerald nos TMs/HMs de FRLG
    const frlg = firered.items.get(item.id);
    if (frlg && frlg.price !== item.price) {
      report.push({ kind: "decomp-frlg-vs-emerald", subject: item.constant, field: "price", note: JSON.stringify({ frlg: frlg.price, emerald: item.price }) });
    }
    const flavorText = fromApi ? flavorByVersion(fromApi.flavor_text_entries, SPRITE_VERSION_GROUPS, "version_group") : {};
    if (frlg?.description) {
      if (flavorText["firered-leafgreen"] !== frlg.description) {
        report.push({ kind: "item", subject: item.constant, field: "flavor-firered-leafgreen", pokeapi: flavorText["firered-leafgreen"] ?? null, decomp: frlg.description });
      }
      flavorText["firered-leafgreen"] = frlg.description;
    } else if (!frlg) delete flavorText["firered-leafgreen"];
    return {
      id: item.id,
      constant: item.constant,
      name: itemName(item.constant)!,
      displayName: (fromApi && english(fromApi.names)?.name) ?? titleCase(item.name),
      price: frlg?.price ?? item.price,
      pocket: item.pocket.toLowerCase().replace(/_/g, "-"),
      holdEffect: item.holdEffect,
      holdEffectParam: item.holdEffectParam,
      battleUsage: item.battleUsage,
      category: fromApi?.category.name ?? null,
      shortEffect: cleanText((fromApi && english(fromApi.effect_entries)?.short_effect) ?? ""),
      flavorText,
      pokeApiId: fromApi?.id ?? null,
    };
  });

  // ---- species ----------------------------------------------------------
  const compareSpecies = (name: string, field: string, apiValue: unknown, decompValue: unknown) => {
    if (!same(apiValue, decompValue)) report.push({ kind: "species", subject: name, field, pokeapi: apiValue, decomp: decompValue });
  };
  const decompSpeciesFor = (name: string): DecompSpecies => emerald.species.get(`SPECIES_${name.toUpperCase().replace(/-/g, "_")}`)!;

  const species: SpeciesData[] = speciesApi.map(({ species: apiSpecies, varieties }) => {
    const decomp = decompSpeciesFor(apiSpecies.name);
    const frlg = firered.species.get(decomp.constant);
    const perGame = new Set<keyof DecompSpecies>(["itemCommon", "itemRare", "safariFleeRate"]);
    if (frlg) {
      for (const key of Object.keys(decomp) as (keyof DecompSpecies)[]) {
        const normalize = (value: unknown) => (key === "eggGroups" ? (value as string[]).map(eggGroupName) : value);
        if (!perGame.has(key) && !same(normalize(frlg[key]), normalize(decomp[key]))) {
          report.push({ kind: "decomp-frlg-vs-emerald", subject: apiSpecies.name, field: key, note: JSON.stringify({ frlg: frlg[key], emerald: decomp[key] }) });
        }
      }
    }
    const main = varieties.find((variety) => variety.isDefault)!.pokemon;
    const apiStats = gen3Stats(main);
    compareSpecies(apiSpecies.name, "types", gen3Types(main), decomp.types);
    compareSpecies(apiSpecies.name, "baseStats", statBlock((k) => apiStats.get(API_STAT_KEYS[k])?.base_stat ?? -1), decomp.baseStats);
    compareSpecies(apiSpecies.name, "evYield", statBlock((k) => apiStats.get(API_STAT_KEYS[k])?.effort ?? -1), decomp.evYield);
    compareSpecies(apiSpecies.name, "abilities", gen3Abilities(main), decomp.abilities.map((a) => abilityNameByConstant.get(a)));
    compareSpecies(apiSpecies.name, "catchRate", apiSpecies.capture_rate, decomp.catchRate);
    compareSpecies(apiSpecies.name, "eggCycles", apiSpecies.hatch_counter, decomp.eggCycles);
    compareSpecies(apiSpecies.name, "baseFriendship", apiSpecies.base_happiness, decomp.friendship);
    compareSpecies(apiSpecies.name, "growthRate", apiSpecies.growth_rate.name, GROWTH_RATES[toKebab(decomp.growthRate, "GROWTH_") as GrowthRate]);
    compareSpecies(apiSpecies.name, "expYield", main.base_experience, decomp.expYield);

    const forms: SpeciesForm[] = varieties
      .filter((variety) => !variety.isDefault)
      .map(({ pokemon, form }) => {
        const stats = gen3Stats(pokemon);
        return {
          key: form.form_name || pokemon.name,
          name: pokemon.name,
          pokemonId: pokemon.id,
          types: gen3Types(pokemon) as PokemonType[],
          baseStats: statBlock((k) => stats.get(API_STAT_KEYS[k])?.base_stat ?? 0),
          abilities: gen3Abilities(pokemon),
          introducedIn: form.version_group.name,
        };
      });

    const dexNumber = (pokedex: string) => apiSpecies.pokedex_numbers.find((entry) => entry.pokedex.name === pokedex)?.entry_number ?? null;
    return {
      dex: apiSpecies.id,
      gen3Index: decomp.index,
      name: apiSpecies.name,
      displayName: english(apiSpecies.names)?.name ?? titleCase(apiSpecies.name),
      genus: english(apiSpecies.genera)?.genus ?? "",
      types: decomp.types,
      baseStats: decomp.baseStats,
      evYield: decomp.evYield,
      abilities: decomp.abilities.map((ability) => abilityNameByConstant.get(ability)!),
      catchRate: decomp.catchRate,
      expYield: decomp.expYield,
      genderRate: apiSpecies.gender_rate,
      genderThreshold: decomp.genderThreshold,
      eggCycles: decomp.eggCycles,
      baseFriendship: decomp.friendship,
      growthRate: toKebab(decomp.growthRate, "GROWTH_") as GrowthRate,
      eggGroups: decomp.eggGroups.map(eggGroupName),
      heldItems: {
        "firered-leafgreen": { common: itemName(frlg?.itemCommon ?? null), rare: itemName(frlg?.itemRare ?? null) },
        emerald: { common: itemName(decomp.itemCommon), rare: itemName(decomp.itemRare) },
      },
      safariFleeRate: { "firered-leafgreen": frlg?.safariFleeRate ?? 0, emerald: decomp.safariFleeRate },
      color: toKebab(decomp.bodyColor, "BODY_COLOR_"),
      heightDm: main.height,
      weightHg: main.weight,
      legendary: apiSpecies.is_legendary,
      mythical: apiSpecies.is_mythical,
      evolvesFrom: apiSpecies.evolves_from_species ? idFromUrl(apiSpecies.evolves_from_species.url) : null,
      pokedex: { national: apiSpecies.id, kanto: dexNumber("kanto"), hoenn: dexNumber("hoenn") },
      flavorText: flavorByVersion(apiSpecies.flavor_text_entries, SPECIES_VERSIONS, "version"),
      forms,
    };
  });

  // ---- learnsets --------------------------------------------------------
  const learnsets: Learnsets = {};
  const levelUpFromDecomp = (decomp: DecompGen3, constant: string): LevelUpMove[] =>
    (decomp.levelUp.get(constant) ?? []).map(({ level, move }) => ({ level, move: moveNameByConstant(move) }));

  for (const { species: apiSpecies, varieties } of speciesApi) {
    const main = varieties.find((variety) => variety.isDefault)!.pokemon;
    const constant = decompSpeciesFor(apiSpecies.name).constant;
    const perVersion: Partial<Record<SpriteVersionGroup, VersionLearnset>> = {};
    for (const versionGroup of SPRITE_VERSION_GROUPS) {
      const set: VersionLearnset = { levelUp: [], machine: [], egg: [], tutor: [] };
      for (const entry of main.moves) {
        for (const detail of entry.version_group_details) {
          if (detail.version_group.name !== versionGroup) continue;
          const method = detail.move_learn_method.name;
          if (method === "level-up") set.levelUp.push({ level: detail.level_learned_at, move: entry.move.name });
          else if (method === "machine" || method === "egg" || method === "tutor") {
            if (!set[method].includes(entry.move.name)) set[method].push(entry.move.name);
          }
        }
      }
      set.levelUp.sort((a, b) => a.level - b.level);
      const decomp = versionGroup === "emerald" ? emerald : versionGroup === "firered-leafgreen" ? firered : null;
      if (decomp) {
        const canonical = levelUpFromDecomp(decomp, constant);
        const key = (moves: LevelUpMove[]) => moves.map((m) => `${m.level}:${m.move}`).sort();
        if (!same(key(set.levelUp), key(canonical))) {
          report.push({ kind: "learnset", subject: apiSpecies.name, field: `${versionGroup}.levelUp`, pokeapi: key(set.levelUp), decomp: key(canonical) });
        }
        set.levelUp = canonical;
        // TMs/HMs e tutores do FireRed vêm do decomp (a PokéAPI não traz os do Deoxys em FRLG)
        for (const method of ["machine", "tutor"] as const) {
          const table = method === "machine" ? decomp.machines : decomp.tutors;
          if (!table) continue;
          const fromDecomp = (table.get(constant) ?? []).map(moveNameByConstant);
          if (!same([...set[method]].sort(), [...fromDecomp].sort())) {
            report.push({ kind: "learnset", subject: apiSpecies.name, field: `${versionGroup}.${method}`, pokeapi: [...set[method]].sort(), decomp: [...fromDecomp].sort() });
          }
          set[method] = fromDecomp;
        }
      }
      for (const list of [set.machine, set.egg, set.tutor]) list.sort();
      if (set.levelUp.length || set.machine.length || set.egg.length || set.tutor.length) perVersion[versionGroup] = set;
    }
    learnsets[apiSpecies.name] = perVersion;
  }

  // ---- machines, evolutions, growth, type chart -------------------------
  const machines: Partial<Record<SpriteVersionGroup, MachineData[]>> = {};
  for (const machine of machinesApi) {
    const versionGroup = machine.version_group.name as SpriteVersionGroup;
    (machines[versionGroup] ??= []).push({ item: machine.item.name, move: machine.move.name });
  }
  const machineOrder = (item: string) => (item.startsWith("hm") ? 100 : 0) + Number(item.slice(2));
  for (const list of Object.values(machines)) list.sort((a, b) => machineOrder(a.item) - machineOrder(b.item));

  const evolutions: EvolutionData[] = emerald.evolutions.flatMap((evolution) => {
    const from = speciesConstantToDex.get(evolution.from);
    const to = speciesConstantToDex.get(evolution.to);
    if (!from || !to) return [];
    const usesItem = evolution.param.startsWith("ITEM_");
    const param = usesItem ? (emerald.defines.get(evolution.param) ?? 0) : Number(evolution.param);
    return [
      {
        from,
        to,
        method: evolutionMethod(evolution.method),
        level: evolution.method.startsWith("LEVEL") ? param : null,
        item: usesItem ? itemName(evolution.param) : null,
        param,
      },
    ];
  });

  const growthRates = Object.fromEntries(
    // gExperienceTables (experience_tables.h): o nível 1 vale 1 em todas as curvas (a PokéAPI dá 0)
    growthApi.map(([key, rate]) => [key, [...rate.levels].sort((a, b) => a.level - b.level).map((level) => (level.level === 1 ? 1 : level.experience))]),
  ) as Record<GrowthRate, number[]>;

  const meta: GameDataMeta = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sources: {
      pokeapi: "https://pokeapi.co/api/v2",
      pokeemerald: `https://github.com/pret/pokeemerald/tree/${emerald.commit}`,
      pokefirered: `https://github.com/pret/pokefirered/tree/${firered.commit}`,
    },
    counts: {
      species: species.length,
      forms: species.reduce((sum, s) => sum + s.forms.length, 0),
      moves: moves.length,
      abilities: abilities.length,
      items: items.length,
      evolutions: evolutions.length,
      machines: Object.values(machines).reduce((sum, list) => sum + list.length, 0),
      typeMatchups: emerald.typeChart.length,
    },
  };

  const outDir = path.join(paths.generatedData, "gen3");
  const files: Record<string, unknown> = {
    "meta.json": meta,
    "species.json": species,
    "moves.json": moves,
    "abilities.json": abilities,
    "items.json": items,
    "evolutions.json": evolutions,
    "learnsets.json": learnsets,
    "machines.json": machines,
    "type-chart.json": emerald.typeChart,
    "growth-rates.json": growthRates,
    "validation-report.json": report,
  };
  for (const [file, data] of Object.entries(files)) {
    await writeFileAtomic(path.join(outDir, file), `${JSON.stringify(data, null, 2)}\n`);
  }

  const summary = new Map<string, number>();
  for (const entry of report) summary.set(`${entry.kind}.${entry.field}`, (summary.get(`${entry.kind}.${entry.field}`) ?? 0) + 1);
  console.log(`Dados da Gen 3 em ${path.relative(paths.root, outDir)}: ${JSON.stringify(meta.counts)}`);
  console.log("Divergências PokéAPI x decomp (o decomp vence):");
  for (const [key, count] of [...summary].sort()) console.log(`  ${key}: ${count}`);
  return { meta, report };
}
