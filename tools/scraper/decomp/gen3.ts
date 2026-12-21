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
  /** O texto da mochila (description_english do items.json do pokefirered); o items.h do pokeemerald não traz. */
  description?: string;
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
  /** sTMHMLearnsets e sTutorLearnsets (só pokefirered): espécie -> constantes MOVE_* que ela aprende. */
  machines?: Map<string, string[]>;
  tutors?: Map<string, string[]>;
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
    description_english: string;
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
      description: item.description_english.replace(/-\\n/g, "-").replace(/\\[nlp]/g, " ").replace(/\{POKEBLOCK\}/g, "POKéBLOCK").replace(/'/g, "’").replace(/\s+/g, " ").trim(),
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

/**
 * O pokefirered compila FireRed e LeafGreen do mesmo código: `#if defined(FIRERED)` ... `#elif defined(LEAFGREEN)` ...
 * `#endif` (o Deoxys e o Dugtrio em level_up_learnsets.h). Fica só o ramo do FireRed.
 */
export function fireRedBranch(source: string): string {
  const out: string[] = [];
  let inVersion = false;
  let keep = true;
  for (const line of source.split("\n")) {
    const [, directive, condition = ""] = /^\s*#\s*(if|elif|else|endif)\b(.*)$/.exec(line) ?? [];
    if ((directive === "if" || directive === "elif") && /\b(FIRERED|LEAFGREEN)\b/.test(condition)) {
      inVersion = true;
      keep = /\bFIRERED\b/.test(condition);
      continue;
    }
    if (inVersion && directive === "else") {
      keep = false;
      continue;
    }
    if (inVersion && directive === "endif") {
      inVersion = false;
      keep = true;
      continue;
    }
    if (keep) out.push(line);
  }
  return out.join("\n");
}

/** sTMHMLearnsets: TMHM(TM06_TOXIC) é o golpe MOVE_TOXIC (o nome do item traz o golpe). */
function parseMachines(source: string): Map<string, string[]> {
  const bySpecies = new Map<string, string[]>();
  for (const [species, value] of parseDesignatedArray(source, "sTMHMLearnsets")) {
    if (species === "SPECIES_NONE") continue;
    bySpecies.set(species, [...value.matchAll(/TMHM\(\s*[TH]M\d+_(\w+)\s*\)/g)].map((m) => "MOVE_" + m[1]!));
  }
  return bySpecies;
}

/**
 * sTutorLearnsets (os 15 tutores) e o tutor de Cape Brink, que não está na tabela: CapeBrinkGetMoveToTeachLeadPokemon
 * (field_specials.c) ensina Frenzy Plant, Blast Burn e Hydro Cannon na ordem de sCapeBrinkCompatibleSpecies.
 */
function parseTutors(source: string, fieldSpecials: string): Map<string, string[]> {
  const bySpecies = new Map<string, string[]>();
  for (const [species, value] of parseDesignatedArray(source, "sTutorLearnsets")) {
    if (species === "SPECIES_NONE") continue;
    bySpecies.set(species, [...value.matchAll(/TUTOR\(\s*(MOVE_\w+)\s*\)/g)].map((m) => m[1]!));
  }
  const ultimate = ["MOVE_FRENZY_PLANT", "MOVE_BLAST_BURN", "MOVE_HYDRO_CANNON"];
  parseList(arrayBody(fieldSpecials, "sCapeBrinkCompatibleSpecies")).forEach((species, index) => {
    bySpecies.set(species, [...(bySpecies.get(species) ?? []), ultimate[index]!]);
  });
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

  const firered = source.repo === "pokefirered";
  const [speciesInfo, battleMoves, items, abilities, evolutions, rawLevelUp, levelUpPointers, battleMain] = await Promise.all([
    source.read("src/data/pokemon/species_info.h"),
    source.read("src/data/battle_moves.h"),
    source.read(source.repo === "pokeemerald" ? "src/data/items.h" : "src/data/items.json"),
    source.read("src/data/text/abilities.h"),
    source.read("src/data/pokemon/evolution.h"),
    source.read("src/data/pokemon/level_up_learnsets.h"),
    source.read("src/data/pokemon/level_up_learnset_pointers.h"),
    source.read("src/battle_main.c"),
  ]);
  const levelUp = firered ? fireRedBranch(rawLevelUp) : rawLevelUp;
  const [machines, tutors] = firered
    ? await Promise.all([
        source.read("src/data/pokemon/tmhm_learnsets.h").then((text) => parseMachines(fireRedBranch(text))),
        Promise.all([source.read("src/data/pokemon/tutor_learnsets.h"), source.read("src/field_specials.c")]).then(([text, specials]) => parseTutors(fireRedBranch(text), specials)),
      ])
    : [undefined, undefined];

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
    ...(machines && tutors ? { machines, tutors } : {}),
    typeChart: parseTypeChart(battleMain),
  };
}
