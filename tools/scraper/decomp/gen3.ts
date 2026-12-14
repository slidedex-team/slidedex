import { POKEMON_TYPES, type PokemonType, type TypeMatchup } from "../../../src/domain/types.js";
import type { StatBlock } from "../../../src/domain/stats.js";
import {
  arrayBody,
  evaluate,
  parseCString,
  parseDefines,
  parseDesignatedArray,
  parseList,
  parseStaticStrings,
  parseStruct,
  splitTopLevel,
  stripComments,
  type Defines,
} from "./cparse.js";
import type { DecompSource } from "./source.js";

export interface DecompSpecies {
  constant: string;
  index: number;
  types: PokemonType[];
  baseStats: StatBlock;
  evYield: StatBlock;
  catchRate: number;
  expYield: number;
  itemCommon: string | null;
  itemRare: string | null;
  genderThreshold: number;
  eggCycles: number;
  friendship: number;
  growthRate: string;
  eggGroups: string[];
  abilities: string[];
  safariFleeRate: number;
  bodyColor: string;
}

export interface DecompMove {
  id: number;
  constant: string;
  effect: string;
  power: number;
  type: PokemonType;
  accuracy: number;
  pp: number;
  effectChance: number;
  target: string;
  priority: number;
  flags: string[];
}

export interface DecompItem {
  id: number;
  constant: string;
  name: string;
  price: number;
  holdEffect: string | null;
  holdEffectParam: number;
  pocket: string;
  battleUsage: string | null;
}

export interface DecompAbility {
  id: number;
  constant: string;
  name: string;
  description: string;
}

export interface DecompEvolution {
  from: string;
  method: string;
  param: string;
  to: string;
}

export interface DecompGen3 {
  repo: string;
  commit: string;
  defines: Defines;
  species: Map<string, DecompSpecies>;
  moves: Map<number, DecompMove>;
  items: Map<number, DecompItem>;
  abilities: Map<number, DecompAbility>;
  evolutions: DecompEvolution[];
  levelUp: Map<string, { level: number; move: string }[]>;
  typeChart: TypeMatchup[];
}

const TYPE_MULTIPLIERS: Record<string, 0 | 0.5 | 2> = {
  TYPE_MUL_NO_EFFECT: 0,
  TYPE_MUL_NOT_EFFECTIVE: 0.5,
  TYPE_MUL_SUPER_EFFECTIVE: 2,
};

export function stripPrefix(constant: string, prefix: string): string {
  return constant.startsWith(prefix) ? constant.slice(prefix.length) : constant;
}

export function toKebab(constant: string, prefix: string): string {
  return stripPrefix(constant, prefix).toLowerCase().replace(/_/g, "-");
}

function toType(constant: string): PokemonType {
  const name = toKebab(constant.trim(), "TYPE_") as PokemonType;
  if (!POKEMON_TYPES.includes(name)) throw new Error(`Tipo desconhecido: ${constant}`);
  return name;
}

function numberOf(value: string | undefined, defines: Defines, field: string): number {
  if (value === undefined) return 0;
  const percent = /PERCENT_FEMALE\(\s*([\d.]+)\s*\)/.exec(value);
  if (percent) return Math.min(254, Math.trunc((Number(percent[1]) * 255) / 100));
  const result = evaluate(value.replace(/\bTRUE\b/g, "1").replace(/\bFALSE\b/g, "0"), defines);
  if (result === undefined) throw new Error(`Não consegui avaliar ${field} = ${value}`);
  return result;
}

function optionalConstant(value: string | undefined, none: string): string | null {
  return !value || value.trim() === none ? null : value.trim();
}

function uniqueTypes(value: string): PokemonType[] {
  return [...new Set(parseList(value).map(toType))];
}

function parseSpecies(source: string, defines: Defines): Map<string, DecompSpecies> {
  const species = new Map<string, DecompSpecies>();
  for (const [constant, raw] of parseDesignatedArray(source, "gSpeciesInfo")) {
    if (constant === "SPECIES_NONE") continue;
    const f = parseStruct(raw);
    const n = (field: string) => numberOf(f[field], defines, `${constant}.${field}`);
    species.set(constant, {
      constant,
      index: numberOf(constant, defines, constant),
      types: uniqueTypes(f.types ?? ""),
      baseStats: {
        hp: n("baseHP"),
        attack: n("baseAttack"),
        defense: n("baseDefense"),
        speed: n("baseSpeed"),
        spAttack: n("baseSpAttack"),
        spDefense: n("baseSpDefense"),
      },
      evYield: {
        hp: n("evYield_HP"),
        attack: n("evYield_Attack"),
        defense: n("evYield_Defense"),
        speed: n("evYield_Speed"),
        spAttack: n("evYield_SpAttack"),
        spDefense: n("evYield_SpDefense"),
      },
      catchRate: n("catchRate"),
      expYield: n("expYield"),
      itemCommon: optionalConstant(f.itemCommon ?? f.item1, "ITEM_NONE"),
      itemRare: optionalConstant(f.itemRare ?? f.item2, "ITEM_NONE"),
      genderThreshold: n("genderRatio"),
      eggCycles: n("eggCycles"),
      friendship: n("friendship"),
      growthRate: f.growthRate ?? "",
      eggGroups: [...new Set(parseList(f.eggGroups ?? [f.eggGroup1, f.eggGroup2].filter(Boolean).join(",")))],
      abilities: [...new Set(parseList(f.abilities ?? "").filter((ability) => ability !== "ABILITY_NONE"))],
      safariFleeRate: n("safariZoneFleeRate"),
      bodyColor: f.bodyColor ?? "",
    });
  }
  return species;
}

function parseMoves(source: string, defines: Defines): Map<number, DecompMove> {
  const moves = new Map<number, DecompMove>();
  for (const [constant, raw] of parseDesignatedArray(source, "gBattleMoves")) {
    if (constant === "MOVE_NONE") continue;
    const f = parseStruct(raw);
    const n = (field: string) => numberOf(f[field], defines, `${constant}.${field}`);
    const id = numberOf(constant, defines, constant);
    moves.set(id, {
      id,
      constant,
      effect: stripPrefix(f.effect ?? "EFFECT_HIT", "EFFECT_"),
      power: n("power"),
      type: toType(f.type ?? "TYPE_NORMAL"),
      accuracy: n("accuracy"),
      pp: n("pp"),
      effectChance: n("secondaryEffectChance"),
      target: stripPrefix(f.target ?? "MOVE_TARGET_SELECTED", "MOVE_TARGET_"),
      priority: n("priority"),
      flags:
        !f.flags || f.flags === "0"
          ? []
          : splitTopLevel(f.flags, "|").map((flag) => stripPrefix(flag.trim(), "FLAG_")),
    });
  }
  return moves;
}

function parseItems(source: string, defines: Defines): Map<number, DecompItem> {
  const items = new Map<number, DecompItem>();
  for (const [key, raw] of parseDesignatedArray(source, "gItems")) {
    const f = parseStruct(raw);
    const constant = f.itemId?.trim() ?? key;
    if (constant === "ITEM_NONE") continue;
    const id = numberOf(constant, defines, constant);
    items.set(id, {
      id,
      constant,
      name: f.name ? parseCString(f.name) : constant,
      price: numberOf(f.price, defines, `${constant}.price`),
      holdEffect: f.holdEffect ? stripPrefix(f.holdEffect, "HOLD_EFFECT_") : null,
      holdEffectParam: numberOf(f.holdEffectParam, defines, `${constant}.holdEffectParam`),
      pocket: stripPrefix(f.pocket ?? "POCKET_NONE", "POCKET_"),
      battleUsage: f.battleUsage && f.battleUsage !== "0" ? stripPrefix(f.battleUsage, "ITEM_B_USE_") : null,
    });
  }
  return items;
}

interface FireRedItemJson {
  items: {
    english: string;
    itemId: string;
    price: number;
    holdEffect: string;
    holdEffectParam: number;
    pocket: string;
    battleUsage: number | string;
  }[];
}

function parseItemsJson(source: string, defines: Defines): Map<number, DecompItem> {
  const items = new Map<number, DecompItem>();
  for (const item of (JSON.parse(source) as FireRedItemJson).items) {
    if (item.itemId === "ITEM_NONE") continue;
    const id = numberOf(item.itemId, defines, item.itemId);
    items.set(id, {
      id,
      constant: item.itemId,
      name: item.english,
      price: item.price,
      holdEffect: item.holdEffect && item.holdEffect !== "HOLD_EFFECT_NONE" ? stripPrefix(item.holdEffect, "HOLD_EFFECT_") : null,
      holdEffectParam: item.holdEffectParam,
      pocket: stripPrefix(item.pocket, "POCKET_"),
      battleUsage: item.battleUsage ? String(item.battleUsage) : null,
    });
  }
  return items;
}

function parseAbilities(source: string, defines: Defines): Map<number, DecompAbility> {
  const strings = parseStaticStrings(source);
  const names = parseDesignatedArray(source, "gAbilityNames");
  const descriptions = parseDesignatedArray(source, "gAbilityDescriptionPointers");
  const abilities = new Map<number, DecompAbility>();
  for (const [constant, rawName] of names) {
    if (constant === "ABILITY_NONE") continue;
    const id = numberOf(constant, defines, constant);
    abilities.set(id, {
      id,
      constant,
      name: parseCString(rawName),
      description: strings.get(descriptions.get(constant) ?? "") ?? "",
    });
  }
  return abilities;
}

function parseEvolutions(source: string): DecompEvolution[] {
  const evolutions: DecompEvolution[] = [];
  for (const [from, raw] of parseDesignatedArray(source, "gEvolutionTable")) {
    for (const entry of parseList(raw)) {
      const [method, param, to] = parseList(entry);
      if (!method || !param || !to) continue;
      evolutions.push({ from, method: stripPrefix(method, "EVO_"), param, to });
    }
  }
  return evolutions;
}

function parseLevelUp(learnsets: string, pointers: string): Map<string, { level: number; move: string }[]> {
  const tables = new Map<string, { level: number; move: string }[]>();
  for (const match of stripComments(learnsets).matchAll(/const\s+u16\s+(\w+)\[\]\s*=\s*\{([\s\S]*?)\};/g)) {
    const moves = [...match[2]!.matchAll(/LEVEL_UP_MOVE\(\s*(\d+)\s*,\s*(MOVE_\w+)\s*\)/g)].map((m) => ({
      level: Number(m[1]),
      move: m[2]!,
    }));
    tables.set(match[1]!, moves);
  }
  const bySpecies = new Map<string, { level: number; move: string }[]>();
  for (const [species, table] of parseDesignatedArray(pointers, "gLevelUpLearnsets")) {
    const moves = tables.get(table.trim());
    if (moves && species !== "SPECIES_NONE") bySpecies.set(species, moves);
  }
  return bySpecies;
}

function parseTypeChart(source: string): TypeMatchup[] {
  const tokens = splitTopLevel(arrayBody(source, "gTypeEffectiveness"));
  const chart: TypeMatchup[] = [];
  let afterForesight = false;
  for (let i = 0; i + 2 < tokens.length; i += 3) {
    const [attacker, defender, multiplier] = [tokens[i]!, tokens[i + 1]!, tokens[i + 2]!];
    if (attacker === "TYPE_ENDTABLE") break;
    if (attacker === "TYPE_FORESIGHT") {
      afterForesight = true;
      continue;
    }
    const value = TYPE_MULTIPLIERS[multiplier];
    if (value === undefined) throw new Error(`Multiplicador desconhecido: ${multiplier}`);
    chart.push({ attacker: toType(attacker), defender: toType(defender), multiplier: value, ignoredByForesight: afterForesight });
  }
  return chart;
}

const CONSTANT_FILES = [
  "include/constants/species.h",
  "include/constants/moves.h",
  "include/constants/abilities.h",
  "include/constants/items.h",
  "include/constants/pokemon.h",
];

export async function parseGen3Decomp(source: DecompSource): Promise<DecompGen3> {
  const defines: Defines = new Map();
  for (const file of CONSTANT_FILES) parseDefines(await source.read(file), defines);
  defines.set("STANDARD_FRIENDSHIP", defines.get("STANDARD_FRIENDSHIP") ?? 70);

  const [speciesInfo, battleMoves, items, abilities, evolutions, levelUp, levelUpPointers, battleMain] = await Promise.all([
    source.read("src/data/pokemon/species_info.h"),
    source.read("src/data/battle_moves.h"),
    source.read(source.repo === "pokeemerald" ? "src/data/items.h" : "src/data/items.json"),
    source.read("src/data/text/abilities.h"),
    source.read("src/data/pokemon/evolution.h"),
    source.read("src/data/pokemon/level_up_learnsets.h"),
    source.read("src/data/pokemon/level_up_learnset_pointers.h"),
    source.read("src/battle_main.c"),
  ]);

  return {
    repo: source.repo,
    commit: source.commit,
    defines,
    species: parseSpecies(speciesInfo, defines),
    moves: parseMoves(battleMoves, defines),
    items: source.repo === "pokeemerald" ? parseItems(items, defines) : parseItemsJson(items, defines),
    abilities: parseAbilities(abilities, defines),
    evolutions: parseEvolutions(evolutions),
    levelUp: parseLevelUp(levelUp, levelUpPointers),
    typeChart: parseTypeChart(battleMain),
  };
}
