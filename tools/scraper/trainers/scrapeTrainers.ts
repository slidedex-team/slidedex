import { readFile } from "node:fs/promises";
import path from "node:path";
import type { GameDataBundle, ItemData, MachineData, MoveData, SpeciesData } from "../../../src/domain/gamedata.js";
import type {
  GymData,
  LeagueMemberData,
  TrainerClassData,
  TrainerData,
  TrainerLocation,
  TrainerMonData,
  TrainerSet,
  TrainersFile,
  TrainerTextRefs,
  VersionTrainers,
} from "../../../src/domain/trainers/types.js";
import { paths } from "../../../src/shared/paths.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { parseList, splitTopLevel, stripComments, type Defines } from "../decomp/cparse.js";
import type { SourceRepo } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";
import { GYMS, LEAGUE } from "./league.js";
import {
  gameStringHash,
  loadDefines,
  parseFullCharmap,
  parseMoneyTable,
  parseTrainerClassNames,
  parseTrainerPicFiles,
  parseTrainers,
  tmHmAliases,
  type Charmap,
  type RawTrainer,
} from "./parseTrainers.js";
import { openDecompReader, type DecompReader } from "./reader.js";
import {
  parseRubyAiFlags,
  parseRubyClassNames,
  parseRubyMoney,
  parseRubyPicFiles,
  parseTrainerEyes,
  parseTrainerSymbols,
  POKERUBY_COMMIT,
  RUBY_FILES,
  rubyScript,
  type RubyEdition,
} from "./ruby.js";
import {
  cleanGameText,
  indexScripts,
  introBeforeBattle,
  postBattleText,
  reachableBattles,
  type ScriptIndex,
  type TrainerBattleCall,
} from "./scripts.js";

export const TRAINERS_FILE = path.join(paths.gen3Data, "trainers.json");

interface Game {
  versionGroup: TrainerSet;
  repo: SourceRepo;
  /** pokeruby: os scripts são montados de um jeito em cada versão. */
  edition?: RubyEdition;
}

const GAMES: Game[] = [
  { versionGroup: "firered-leafgreen", repo: "pokefirered" },
  { versionGroup: "emerald", repo: "pokeemerald" },
];

interface GameDataLookup {
  speciesByIndex: Map<number, SpeciesData>;
  moves: Map<number, MoveData>;
  itemsByConstant: Map<string, ItemData>;
  machines: Partial<Record<string, MachineData[]>>;
}

async function loadGameData(): Promise<GameDataLookup> {
  const load = async <T>(file: string) => JSON.parse(await readFile(path.join(paths.gen3Data, file), "utf8")) as T;
  const [species, moves, items, machines] = await Promise.all([
    load<SpeciesData[]>("species.json"),
    load<MoveData[]>("moves.json"),
    load<ItemData[]>("items.json"),
    load<GameDataBundle["machines"]>("machines.json"),
  ]);
  return {
    speciesByIndex: new Map(species.map((entry) => [entry.gen3Index, entry])),
    moves: new Map(moves.map((move) => [move.id, move])),
    itemsByConstant: new Map(items.map((item) => [item.constant, item])),
    machines,
  };
}

/** "PEWTER CITY" -> "Pewter City", "POKéMON LEAGUE" -> "Pokémon League", "MT. MOON" -> "Mt. Moon". */
export function titleCase(text: string): string {
  return text
    .replace(/POKéMON/g, "Pokémon")
    .toLowerCase()
    .replace(/(^|[\s.\-(&/])([a-zà-ÿ])/g, (_all, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/\bS\.s\./g, "S.S.")
    .replace(/'S\b/g, "'s")
    .replace(/ And /g, " and ");
}

/** "PewterCity_Gym" -> "Pewter City Gym", "MtMoon_B1F" -> "Mt. Moon B1F", "SSAnne_1F_Room2" -> "S.S. Anne 1F Room 2". */
export function humanizeMapName(mapName: string): string {
  return mapName
    .split("_")
    .map((part) => part.replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2"))
    .join(" ")
    .replace(/\bMt\b/g, "Mt.")
    .replace(/\bSS\b/g, "S.S.")
    .replace(/\bPokemon\b/g, "Pokémon")
    .replace(/\bCo\b/g, "Co.");
}

interface MapInfo {
  id: string;
  name: string;
  section: string;
  objectEvents: { script: string; trainerType: string; x: number; y: number; sight: number }[];
  coordScripts: string[];
}

interface MapJson {
  id: string;
  name: string;
  region_map_section: string;
  object_events?: { script?: string; trainer_type?: string; x: number; y: number; trainer_sight_or_berry_tree_id?: string }[];
  coord_events?: { script?: string }[];
}

const MAP_SCRIPT_FILES = /^data\/(maps|scripts|text)\/.+\.inc$/;

async function readMaps(reader: DecompReader): Promise<{ maps: MapInfo[]; sections: Map<string, string> }> {
  const groups = JSON.parse(await reader.read("data/maps/map_groups.json")) as Record<string, unknown> & { group_order: string[] };
  const names = groups.group_order.flatMap((group) => (groups[group] as string[] | undefined) ?? []);
  await reader.prefetch(names.map((name) => `data/maps/${name}/map.json`));
  const maps: MapInfo[] = [];
  for (const name of names) {
    const json = JSON.parse(await reader.read(`data/maps/${name}/map.json`)) as MapJson;
    maps.push({
      id: json.id,
      name: json.name,
      section: json.region_map_section,
      objectEvents: (json.object_events ?? [])
        .filter((event) => event.script && event.script !== "0" && event.script !== "NULL")
        .map((event) => ({
          script: event.script!,
          trainerType: event.trainer_type ?? "TRAINER_TYPE_NONE",
          x: event.x,
          y: event.y,
          sight: Number(event.trainer_sight_or_berry_tree_id ?? 0) || 0,
        })),
      coordScripts: (json.coord_events ?? []).map((event) => event.script).filter((script): script is string => !!script && script !== "0"),
    });
  }
  const sectionsJson = JSON.parse(await reader.read("src/data/region_map/region_map_sections.json")) as { map_sections: { id: string; name?: string }[] };
  const sections = new Map(sectionsJson.map_sections.filter((entry) => entry.name).map((entry) => [entry.id, titleCase(entry.name!.replaceAll("{NAME_END}", ""))]));
  return { maps, sections };
}

async function readScripts(reader: DecompReader, prepare: (source: string) => string): Promise<ScriptIndex> {
  const eventScripts = await reader.read("data/event_scripts.s");
  const includes = [...eventScripts.matchAll(/^\s*\.include\s+"([^"]+)"/gm)].map((match) => match[1]!).filter((file) => MAP_SCRIPT_FILES.test(file));
  await reader.prefetch(includes);
  const files = new Map<string, string>();
  for (const file of includes) {
    const text = await reader.tryRead(file);
    if (text === undefined) continue;
    files.set(file, prepare(text));
    // pokeruby: data/text/tv.inc traz as falas de Gabby e Ty
    for (const [, nested] of text.matchAll(/^\s*\.include\s+"([^"]+)"/gm)) if (MAP_SCRIPT_FILES.test(nested!) && !includes.includes(nested!)) includes.push(nested!);
  }
  return indexScripts(files);
}

/** Emerald gRematchTable (src/battle_setup.c) e FRLG sRematches (src/vs_seeker.c): [base, revanche1, ...] + mapa. */
function parseRematchTables(repo: SourceRepo, source: string): { trainers: (string | null)[]; map: string }[] {
  if (repo === "pokeruby") return parseTrainerEyes(source);
  const clean = stripComments(source);
  if (repo === "pokeemerald") {
    return [...clean.matchAll(/=\s*REMATCH\(([^)]*)\)/g)].map((match) => {
      const parts = parseList(match[1]!);
      return { trainers: parts.slice(0, -1), map: parts.at(-1)! };
    });
  }
  const start = clean.indexOf("sRematches[] = {");
  const body = clean.slice(start + "sRematches[] = {".length, clean.indexOf("};", start));
  return splitTopLevel(body).map((entry) => {
    const [list, map] = parseList(entry);
    return {
      trainers: parseList(list!).map((id) => (id === "SKIP" ? null : id)),
      map: /MAP\((\w+)\)/.exec(map!)?.[1] ?? map!,
    };
  });
}

/**
 * Inicial do jogador por valor de VAR_STARTER_MON. Emerald e Ruby: sStarterMon e sStarterMons (src/starter_choose.c).
 * FRLG: PalletTown_ProfessorOaksLab/scripts.inc (setvar PLAYER_STARTER_NUM, N + setvar PLAYER_STARTER_SPECIES, SPECIES_X).
 */
async function starterSpecies(reader: DecompReader, repo: SourceRepo): Promise<string[]> {
  if (repo !== "pokefirered") {
    const source = stripComments(await reader.read("src/starter_choose.c"));
    const body = /sStarterMons?\[[^\]]*\]\s*=\s*\{([^}]*)\}/.exec(source)?.[1] ?? "";
    return parseList(body);
  }
  const lab = await reader.read("data/maps/PalletTown_ProfessorOaksLab/scripts.inc");
  const starters: string[] = [];
  for (const [, num, species] of lab.matchAll(/setvar PLAYER_STARTER_NUM, (\d+)\s*\n\s*setvar PLAYER_STARTER_SPECIES, (SPECIES_\w+)/g)) {
    starters[Number(num)] = species!;
  }
  return starters;
}

/** Linhas de todos os blocos alcançáveis (goto/call, só data/maps) a partir dos labels dados. */
function reachableLines(index: ScriptIndex, labels: readonly string[], maxDepth = 3): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();
  const visit = (label: string, depth: number, from = 0) => {
    if (seen.has(label) || depth > maxDepth) return;
    seen.add(label);
    const block = index.blocks.get(label);
    if (!block || !block.file.startsWith("data/maps/")) return;
    for (const line of block.lines.slice(from)) {
      lines.push(line);
      const jump = /^(?:goto|call|goto_if_\w+|call_if_\w+)\b.*?(\w+)\s*$/.exec(line);
      if (jump) visit(jump[1]!, depth + 1);
    }
  };
  for (const label of labels) visit(label, 0);
  return lines;
}

const sortTexts = (texts: Record<string, string>) => Object.fromEntries(Object.entries(texts).sort(([a], [b]) => a.localeCompare(b)));

interface VersionResult {
  data: VersionTrainers;
  warnings: string[];
  unlocated: string[];
}

function resolveItem(constant: string, aliases: Map<string, string>, lookup: GameDataLookup): ItemData | undefined {
  // pokeruby: ITEM_TM03_WATER_PULSE
  return lookup.itemsByConstant.get(aliases.get(constant) ?? constant.replace(/^(ITEM_[TH]M\d\d)_\w+$/, "$1"));
}

async function scrapeVersion(game: Game, lookup: GameDataLookup, battleFronts: Set<string>): Promise<VersionResult> {
  const { versionGroup, repo, edition } = game;
  const commit = repo === "pokeruby" ? POKERUBY_COMMIT : DECOMP_COMMITS[repo];
  const reader = await openDecompReader(repo, commit, paths.cache);
  const warnings: string[] = [];
  const warn = (message: string) => warnings.push(`${versionGroup}: ${message}`);

  const sourceFiles = {
    opponents: "include/constants/opponents.h",
    trainerConstants: "include/constants/trainers.h",
    species: "include/constants/species.h",
    moves: "include/constants/moves.h",
    items: "include/constants/items.h",
    tmsHms: "include/constants/tms_hms.h",
    trainers: "src/data/trainers.h",
    parties: "src/data/trainer_parties.h",
    classNames: "src/data/text/trainer_class_names.h",
    speciesNames: "src/data/text/species_names.h",
    battleMain: "src/battle_main.c",
    frontPicTables: "src/data/trainer_graphics/front_pic_tables.h",
    graphics: "src/data/graphics/trainers.h",
    charmap: "charmap.txt",
    rematches: repo === "pokefirered" ? "src/vs_seeker.c" : "src/battle_setup.c",
    aiScripts: "",
    version: "",
    ...(repo === "pokeruby" ? RUBY_FILES : {}),
  };
  await reader.prefetch(Object.values(sourceFiles).filter(Boolean));
  const src = {} as Record<keyof typeof sourceFiles, string | undefined>;
  for (const [key, file] of Object.entries(sourceFiles)) if (file) src[key as keyof typeof sourceFiles] = await reader.tryRead(file);
  const need = (key: keyof typeof sourceFiles): string => {
    const text = src[key];
    if (text === undefined) throw new Error(`${repo}: ${sourceFiles[key]} não encontrado`);
    return text;
  };

  const defines: Defines = loadDefines([need("opponents"), need("trainerConstants"), need("species"), need("moves"), need("items")]);
  const aliases = tmHmAliases(src.tmsHms);
  const charmap: Charmap = parseFullCharmap(need("charmap"));
  const rawTrainers = parseTrainers(need("trainers"), need("parties"), defines);
  const ruby = edition && {
    symbols: parseTrainerSymbols(need("version")),
    aiFlags: parseRubyAiFlags(need("aiScripts")),
    classNames: parseRubyClassNames(need("classNames"), defines),
    money: parseRubyMoney(need("battleMain")),
    picFiles: parseRubyPicFiles(need("frontPicTables"), need("graphics"), defines),
  };
  const classNames = ruby?.classNames ?? parseTrainerClassNames(need("classNames"));
  const money = ruby?.money ?? parseMoneyTable(need("battleMain"));
  const picFiles = ruby?.picFiles ?? parseTrainerPicFiles(need("frontPicTables"), need("graphics"));
  const speciesNames = new Map(
    [...need("speciesNames").matchAll(/\[(SPECIES_\w+)\]\s*=\s*_\("((?:[^"\\]|\\.)*)"\)/g)].map(([, constant, name]) => [constant!, name!]),
  );
  const moneyByClass = new Map(money.entries.map((entry) => [entry.trainerClass, entry.value]));

  const classes: Record<string, TrainerClassData> = {};
  for (const [id, name] of classNames) {
    classes[id] = {
      id: defines.get(id) ?? -1,
      name: name.replaceAll("{PKMN}", "PKMN"),
      displayName: titleCase(name.replaceAll("{PKMN}", "POKéMON")),
      money: moneyByClass.get(id) ?? money.defaultMoney,
    };
  }

  const { maps, sections } = await readMaps(reader);
  const mapsByName = new Map(maps.map((map) => [map.name, map]));
  const mapsById = new Map(maps.map((map) => [map.id, map]));
  const index = await readScripts(reader, (source) => (ruby ? rubyScript(source, edition, ruby.symbols) : source));
  const battlesByLabel = new Map<string, TrainerBattleCall[]>();
  const callsByTrainer = new Map<string, TrainerBattleCall[]>();
  for (const call of index.battles) {
    battlesByLabel.set(call.label, [...(battlesByLabel.get(call.label) ?? []), call]);
    callsByTrainer.set(call.trainer, [...(callsByTrainer.get(call.trainer) ?? []), call]);
  }

  // Onde cada treinador aparece: object events / coord events do map.json -> script -> trainerbattle.
  const locations = new Map<string, TrainerLocation[]>();
  const linked = new Set<TrainerBattleCall>();
  const location = (map: MapInfo, via: TrainerLocation["via"], script: string | null, extra: Partial<TrainerLocation> = {}): TrainerLocation => ({
    map: map.id,
    mapName: map.name,
    name: humanizeMapName(map.name),
    section: map.section,
    sectionName: sections.get(map.section) ?? titleCase(map.section.replace(/^MAPSEC_/, "").replaceAll("_", " ")),
    via,
    script,
    ...extra,
  });
  const addLocation = (trainer: string, entry: TrainerLocation) => {
    const list = locations.get(trainer) ?? [];
    if (!list.some((other) => other.map === entry.map && other.via === entry.via && other.script === entry.script)) list.push(entry);
    locations.set(trainer, list);
  };
  for (const map of maps) {
    for (const event of map.objectEvents) {
      for (const { call } of reachableBattles(index, event.script, battlesByLabel)) {
        linked.add(call);
        const via = event.trainerType === "TRAINER_TYPE_NONE" ? "talk" : "sight";
        addLocation(call.trainer, location(map, via, event.script, { x: event.x, y: event.y, ...(via === "sight" ? { sight: event.sight } : {}) }));
      }
    }
    for (const script of map.coordScripts) {
      for (const { call } of reachableBattles(index, script, battlesByLabel)) {
        linked.add(call);
        addLocation(call.trainer, location(map, "script", script));
      }
    }
  }
  for (const call of index.battles) {
    if (linked.has(call)) continue;
    const map = mapsByName.get(/^data\/maps\/([^/]+)\//.exec(call.file)?.[1] ?? "");
    if (map) addLocation(call.trainer, location(map, "script", call.label));
  }

  // Variantes do rival: goto_if_eq/call_if_eq VAR_STARTER_MON, N / switch VAR_STARTER_MON + case N.
  const starters = (await starterSpecies(reader, repo)).map((constant) => lookup.speciesByIndex.get(defines.get(constant) ?? -1)?.name);
  const playerStarter = new Map<string, string>();
  for (const block of index.blocks.values()) {
    if (!block.file.startsWith("data/maps/")) continue;
    let switchOnStarter = false;
    for (const line of block.lines) {
      if (/^switch\s+VAR_STARTER_MON\b/.test(line)) switchOnStarter = true;
      else if (/^switch\b/.test(line)) switchOnStarter = false;
      const match = /^(?:goto|call)_if_eq\s+VAR_STARTER_MON\s*,\s*(\d+)\s*,\s*(\w+)/.exec(line) ?? (switchOnStarter ? /^case\s+(\d+)\s*,\s*(\w+)/.exec(line) : null);
      if (!match) continue;
      const species = starters[Number(match[1])];
      if (!species) continue;
      for (const { call } of reachableBattles(index, match[2]!, battlesByLabel, 1)) playerStarter.set(call.trainer, species);
    }
  }

  // Revanches.
  const rematchOf = new Map<string, { base: string; tier: number; map: string }>();
  for (const entry of parseRematchTables(repo, need("rematches"))) {
    const base = entry.trainers[0];
    if (!base) continue;
    entry.trainers.forEach((trainer, tier) => {
      if (tier === 0 || !trainer || trainer === base || rematchOf.has(trainer)) return;
      rematchOf.set(trainer, { base, tier, map: entry.map });
    });
    if (!locations.has(base)) {
      const map = mapsById.get(entry.map);
      if (map) addLocation(base, location(map, "rematch", null));
    }
  }
  for (const [trainer, { base, map: mapId }] of rematchOf) {
    const baseLocations = locations.get(base) ?? [];
    for (const entry of baseLocations) addLocation(trainer, { ...entry, via: "rematch" });
    const map = mapsById.get(mapId);
    if (baseLocations.length === 0 && map) addLocation(trainer, location(map, "rematch", null));
  }

  // Textos: a primeira chamada do treinador (a de revanche para as variantes de revanche).
  const leagueMaps = new Map(LEAGUE[versionGroup].flatMap((member) => [...member.trainers, ...member.rematches].map((id) => [id, member] as const)));
  const textRefs = (trainer: RawTrainer): TrainerTextRefs => {
    const rematch = rematchOf.get(trainer.id);
    const calls = callsByTrainer.get(rematch ? rematch.base : trainer.id) ?? [];
    const isRematchCall = (call: TrainerBattleCall) => call.macro.includes("rematch");
    const call = rematch ? (calls.find(isRematchCall) ?? calls[0]) : (calls.find((other) => !isRematchCall(other)) ?? calls[0]);
    const refs: TrainerTextRefs = call ? { ...call.texts } : {};
    if (call) {
      const intro = refs.intro ?? introBeforeBattle(index, call);
      if (intro) refs.intro = intro;
      const post = postBattleText(index, call);
      if (post) refs.postBattle = post;
    }
    const member = leagueMaps.get(trainer.id);
    if (member) {
      const isRematch = member.rematches.includes(trainer.id);
      const intro = `${member.mapName}_Text_${isRematch ? "RematchIntro" : "Intro"}`;
      if (!refs.intro && index.texts.has(intro)) refs.intro = intro;
      const post = `${member.mapName}_Text_PostBattle`;
      if (!refs.postBattle && index.texts.has(post)) refs.postBattle = post;
    }
    for (const key of Object.keys(refs) as (keyof TrainerTextRefs)[]) {
      if (!index.texts.has(refs[key]!)) {
        warn(`${trainer.id}: texto ${refs[key]} não encontrado`);
        delete refs[key];
      }
    }
    return refs;
  };

  const texts: Record<string, string> = {};
  const trainers: TrainerData[] = rawTrainers.map((raw) => {
    const party: TrainerMonData[] = raw.party.map((mon) => {
      const species = lookup.speciesByIndex.get(defines.get(mon.species) ?? -1);
      if (!species) throw new Error(`${raw.id}: espécie ${mon.species} sem dados`);
      const speciesName = speciesNames.get(mon.species);
      if (speciesName === undefined) throw new Error(`${raw.id}: ${mon.species} sem gSpeciesNames`);
      let heldItem: string | null = null;
      if (mon.heldItem) {
        const item = resolveItem(mon.heldItem, aliases, lookup);
        if (!item) throw new Error(`${raw.id}: item ${mon.heldItem} sem dados`);
        heldItem = item.name;
      }
      const moves = mon.moves
        ? mon.moves.flatMap((constant) => {
            const id = defines.get(constant);
            if (id === undefined) throw new Error(`${raw.id}: golpe ${constant} sem valor`);
            if (id === 0) return [];
            const move = lookup.moves.get(id);
            if (!move) throw new Error(`${raw.id}: golpe ${constant} sem dados`);
            return [move.name];
          })
        : null;
      return {
        species: species.dex,
        speciesConstant: mon.species,
        speciesName: species.name,
        speciesNameHash: gameStringHash(speciesName, charmap),
        level: mon.lvl,
        iv: mon.iv,
        heldItem,
        moves,
      };
    });
    const picFile = picFiles.get(raw.pic) ?? null;
    if (!picFile || !battleFronts.has(picFile)) warn(`${raw.id}: pic ${raw.pic} (${picFile}) fora de battle-assets.json`);
    const refs = textRefs(raw);
    for (const label of Object.values(refs)) texts[label] = cleanGameText(index.texts.get(label)!);
    const rematch = rematchOf.get(raw.id);
    const starter = playerStarter.get(raw.id);
    return {
      id: raw.id,
      index: raw.index,
      trainerClass: raw.trainerClass,
      className: classes[raw.trainerClass]?.name ?? raw.trainerClass,
      name: raw.name,
      displayName: titleCase(raw.name).trim(),
      gender: raw.female ? "female" : "male",
      encounterMusic: raw.encounterMusic,
      pic: raw.pic,
      picFile: picFile && battleFronts.has(picFile) ? picFile : null,
      items: raw.items.map((constant) => {
        const item = resolveItem(constant, aliases, lookup);
        if (!item) throw new Error(`${raw.id}: item ${constant} sem dados`);
        return item.name;
      }),
      aiFlags: ruby ? ruby.aiFlags.filter((_flag, bit) => Number(raw.aiFlags[0] ?? 0) & (1 << bit)) : raw.aiFlags,
      doubleBattle: raw.doubleBattle,
      partyType: raw.partyType,
      party,
      nameHash: gameStringHash(raw.name, charmap),
      baseMoney: moneyByClass.get(raw.trainerClass) ?? money.defaultMoney,
      locations: locations.get(raw.id) ?? [],
      texts: refs,
      ...(rematch ? { rematch: { base: rematch.base, tier: rematch.tier } } : {}),
      ...(starter ? { playerStarter: starter } : {}),
    };
  });
  const byId = new Map(trainers.map((trainer) => [trainer.id, trainer]));

  // Ginásios: flags, TM e treinadores tirados dos scripts do líder.
  const machines = lookup.machines[versionGroup] ?? [];
  const gyms: GymData[] = GYMS[versionGroup].map((def) => {
    const leader = byId.get(def.leader);
    if (!leader) throw new Error(`${versionGroup}: líder ${def.leader} não existe em gTrainers`);
    const gymMaps = maps.filter((map) => map.name === def.mapPrefix || map.name.startsWith(`${def.mapPrefix}_`));
    if (gymMaps.length === 0) throw new Error(`${versionGroup}: mapa ${def.mapPrefix} não encontrado`);
    const calls = (callsByTrainer.get(def.leader) ?? []).filter((call) => !call.macro.includes("rematch"));
    const lines = reachableLines(index, calls.flatMap((call) => [call.label, ...(call.continueScript ? [call.continueScript] : [])]));
    const find = (pattern: RegExp) => lines.map((line) => pattern.exec(line)?.[1]).find(Boolean) ?? null;
    const tmConstant = find(/^(?:giveitem\w*|checkitemspace)\b.*\b(ITEM_TM\w+)/);
    const tmItem = tmConstant ? resolveItem(tmConstant, aliases, lookup) : undefined;
    const tmMove = tmItem ? machines.find((machine) => machine.item === tmItem.name)?.move : undefined;
    if (!tmItem || !tmMove) warn(`${def.leader}: TM do ginásio não encontrado (${tmConstant})`);
    const badgeFlag = find(/^setflag\s+(FLAG_BADGE0\d_GET)\b/);
    if (badgeFlag !== `FLAG_BADGE0${def.order}_GET`) warn(`${def.leader}: flag de insígnia ${badgeFlag} != ordem ${def.order}`);
    const gymMapIds = new Set(gymMaps.map((map) => map.id));
    const rematches = [...rematchOf].filter(([, entry]) => entry.base === def.leader).sort((a, b) => a[1].tier - b[1].tier).map(([id]) => id);
    const gymTrainers = trainers
      .filter((trainer) => trainer.id !== def.leader && !rematches.includes(trainer.id) && trainer.locations.some((entry) => gymMapIds.has(entry.map) && entry.via !== "rematch"))
      .map((trainer) => trainer.id);
    const mainMap = leader.locations.find((entry) => gymMapIds.has(entry.map))?.map ?? gymMaps[0]!.id;
    return {
      order: def.order,
      leader: def.leader,
      rematches,
      badge: def.badge,
      badgeFlag,
      defeatedFlag: find(/^setflag\s+(FLAG_DEFEATED_\w+)/),
      tm: tmItem && tmMove ? { item: tmItem.name, move: tmMove } : null,
      tmFlag: find(/^setflag\s+(FLAG_\w*TM\w*)/),
      map: mainMap,
      maps: gymMaps.map((map) => map.id),
      city: sections.get(mapsById.get(mainMap)!.section) ?? mainMap,
      type: def.type,
      doubleBattle: leader.doubleBattle,
      trainers: gymTrainers,
    };
  });

  const league: LeagueMemberData[] = LEAGUE[versionGroup].map((def, i) => {
    const map = mapsByName.get(def.mapName);
    if (!map) throw new Error(`${versionGroup}: mapa ${def.mapName} não encontrado`);
    for (const id of [...def.trainers, ...def.rematches]) if (!byId.has(id)) throw new Error(`${versionGroup}: ${id} não existe em gTrainers`);
    const mapLines = [...index.blocks.values()].filter((block) => block.file === `data/maps/${def.mapName}/scripts.inc`).flatMap((block) => block.lines);
    const variant = (trainer: string, rematch: boolean) => {
      const starter = byId.get(trainer)!.playerStarter;
      return { trainer, ...(starter ? { playerStarter: starter } : {}), rematch };
    };
    return {
      order: i + 1,
      role: def.role,
      name: def.name,
      trainer: def.trainers[0]!,
      variants: [...def.trainers.map((id) => variant(id, false)), ...def.rematches.map((id) => variant(id, true))],
      map: map.id,
      defeatedFlag: mapLines.map((line) => /^setflag\s+(FLAG_DEFEATED_\w+)/.exec(line)?.[1]).find(Boolean) ?? null,
    };
  });

  const unlocated = trainers.filter((trainer) => trainer.index !== 0 && trainer.locations.length === 0).map((trainer) => trainer.id);
  return {
    data: {
      repo,
      commit,
      classes,
      moneyTable: money.entries,
      defaultMoney: money.defaultMoney,
      trainers,
      gyms,
      league,
      texts: sortTexts(texts),
      ...(ruby ? { symbols: ruby.symbols } : {}),
    },
    warnings,
    unlocated,
  };
}

/** Ruby e Sapphire têm os mesmos treinadores: o que muda é em qual das duas cada recruta aparece. */
function joinEditions(ruby: VersionResult, sapphire: VersionResult): VersionResult {
  const warnings = [...new Set([...ruby.warnings, ...sapphire.warnings])];
  const other = new Map(sapphire.data.trainers.map((trainer) => [trainer.id, trainer]));
  const trainers = ruby.data.trainers.map((trainer) => {
    const theirs = other.get(trainer.id)!;
    if (!trainer.locations.length) return theirs;
    if (theirs.locations.length && JSON.stringify(theirs) !== JSON.stringify(trainer)) warnings.push(`ruby-sapphire: ${trainer.id} muda de uma versão para a outra`);
    return trainer;
  });
  return {
    data: { ...ruby.data, trainers, texts: sortTexts({ ...sapphire.data.texts, ...ruby.data.texts }) },
    warnings,
    unlocated: ruby.unlocated.filter((id) => sapphire.unlocated.includes(id)),
  };
}

export async function scrapeTrainers(): Promise<TrainersFile> {
  const lookup = await loadGameData();
  const battleAssets = JSON.parse(await readFile(path.join(paths.generatedData, "battle-assets.json"), "utf8")) as {
    versionGroups: Record<string, { trainerFronts: Record<string, string> }>;
  };
  const versionGroups = {} as TrainersFile["versionGroups"];
  const frontsOf = (versionGroup: string) => new Set(Object.keys(battleAssets.versionGroups[versionGroup]?.trainerFronts ?? {}));
  const hoenn = (edition: RubyEdition) => scrapeVersion({ versionGroup: "ruby-sapphire", repo: "pokeruby", edition }, lookup, frontsOf("emerald"));
  const results: [TrainerSet, VersionResult][] = [];
  for (const game of GAMES) results.push([game.versionGroup, await scrapeVersion(game, lookup, frontsOf(game.versionGroup))]);
  results.push(["ruby-sapphire", joinEditions(await hoenn("ruby"), await hoenn("sapphire"))]);
  for (const [versionGroup, { data, warnings, unlocated }] of results) {
    versionGroups[versionGroup] = data;
    for (const warning of warnings) console.warn(`aviso: ${warning}`);
    const located = data.trainers.length - 1 - unlocated.length;
    console.log(
      `${versionGroup}: ${data.trainers.length - 1} treinadores (${located} com local, ${unlocated.length} sem), ${data.gyms.length} ginásios, ` +
        `${data.league.length} membros da Liga, ${Object.keys(data.texts).length} textos, ${Object.keys(data.classes).length} classes`,
    );
  }
  const file: TrainersFile = { schemaVersion: 1, generatedAt: new Date().toISOString(), versionGroups };
  await writeFileAtomic(TRAINERS_FILE, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`Treinadores -> ${path.relative(paths.root, TRAINERS_FILE)}`);
  return file;
}
