import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { arrayBody, evaluate, parseCString, parseDesignatedArray, parseList, parseStaticStrings, parseStruct, splitTopLevel, unwrapBraces, type Defines } from "../decomp/cparse.js";
import { DecompSource } from "../decomp/source.js";
import { pyramidTables } from "./pyramid.js";
import { writeFileAtomic } from "../lib/fs.js";
import { loadDefines, parseTrainerPicFiles, tmHmAliases } from "../trainers/parseTrainers.js";

/**
 * Battle Frontier e Battle Tents (src/data/battle_frontier, src/battle_tower.c e src/frontier_util.c do pokeemerald) ->
 * data/generated/hoenn/frontier.json; Trainer Hill (src/data/battle_frontier/trainer_hill.h) -> data/generated/hoenn/trainer-hill.json.
 * As falas são as do Easy Chat, em inglês; a tradução fica em data/translations/pt-BR/hoenn-easy-chat.json.
 */

const EASY_CHAT_FILES = ["trainer", "status", "battle", "greetings", "people", "voices", "speech", "endings", "feelings", "conditions", "actions", "lifestyle", "hobbies", "time", "misc", "adjectives", "events", "trendy_saying"];
const HEADERS = ["battle_dome", "battle_frontier", "battle_frontier_mons", "battle_frontier_trainers", "battle_tent", "battle_tent_mons", "battle_tent_trainers", "battle_pyramid", "trainer_hill", "pokemon"];
const TENTS = ["Slateport", "Verdanturf", "Fallarbor"];
const HILL_MODES = ["Normal", "Variety", "Unique", "Expert"];
const EV_FIELDS = ["hpEV", "attackEV", "defenseEV", "speedEV", "spAttackEV", "spDefenseEV"];
const IV_FIELDS = ["hpIV", "attackIV", "defenseIV", "speedIV", "spAttackIV", "spDefenseIV"];

type Speech = [before: string, win: string, lose: string];

interface FacilityMonJson {
  species: number;
  moves: string[];
  item: string | null;
  /** F_EV_SPREAD_* */
  evs: number;
  nature: number;
}

interface FacilityTrainerJson {
  name: string;
  facilityClass: string;
  speech: Speech;
  /** Índice em monSets. */
  set: number;
}

class Reader {
  constructor(
    readonly defines: Defines,
    private readonly speciesByName: Map<string, { dex: number; displayName: string }>,
    private readonly movesById: Map<number, { name: string; displayName: string }>,
    private readonly itemsByConstant: Map<string, string>,
    private readonly tms: Map<string, string>,
    private readonly words: Map<string, string>,
  ) {}

  num(expression: string): number {
    const value = evaluate(expression, this.defines);
    if (value === undefined) throw new Error("Valor desconhecido: " + expression);
    return value;
  }

  species(constant: string): { dex: number; displayName: string } {
    const found = this.speciesByName.get(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"));
    if (!found) throw new Error("Espécie sem dados: " + constant);
    return found;
  }

  move(constant: string): { name: string; displayName: string } {
    const found = this.movesById.get(this.num(constant));
    if (!found) throw new Error("Golpe sem dados: " + constant);
    return found;
  }

  moves(list: string): string[] {
    return parseList(list).filter((move) => move !== "MOVE_NONE").map((move) => this.move(move).name);
  }

  item(constant: string | undefined): string | null {
    if (!constant || constant === "ITEM_NONE") return null;
    const found = this.itemsByConstant.get(this.tms.get(constant) ?? constant);
    if (!found) throw new Error("Item sem dados: " + constant);
    return found;
  }

  items(source: string, name: string): string[] {
    return splitTopLevel(arrayBody(source, name)).filter((entry) => entry !== "ITEM_LIST_END").map((entry) => this.item(entry)!);
  }

  /** ConvertEasyChatWordsToString, numa linha só. */
  speech(raw: string | undefined): string {
    if (!raw) return "";
    return parseList(raw)
      .flatMap((word) => {
        if (word === "EC_EMPTY_WORD" || word === "-1") return [];
        const move = /^EC_MOVE2?\((\w+)\)$/.exec(word);
        if (move) return [this.move("MOVE_" + move[1]).displayName.toUpperCase()];
        const mon = /^EC_POKEMON(?:_NATIONAL)?\((\w+)\)$/.exec(word);
        if (mon) return [this.species("SPECIES_" + mon[1]).displayName.toUpperCase()];
        const text = this.words.get(word);
        if (text === undefined) throw new Error("Palavra do Easy Chat sem texto: " + word);
        return [text];
      })
      .join(" ")
      .replace(/\s+([!?.,])/g, "$1")
      .trim();
  }
}

/** As listas do #define FRONTIER_MONS_*, com ou sem parâmetros (e o ## que cola o parâmetro no nome). */
function monSetExpander(source: string): (list: string) => string[] {
  const macros = new Map<string, { params: string[]; body: string }>();
  for (const [, name, params, body] of source.matchAll(/^[ \t]*#define[ \t]+(FRONTIER_MONS_\w+)(?:\(([^)]*)\))?[ \t]+((?:.*\\\r?\n)*.*)$/gm)) {
    macros.set(name!, { params: params?.split(",").map((param) => param.trim()) ?? [], body: body!.replace(/\\\r?\n/g, " ") });
  }
  const expand = (list: string): string =>
    list.replace(/\b(FRONTIER_MONS_\w+)(?:\(([^)]*)\))?/g, (_all, name: string, args: string | undefined) => {
      const macro = macros.get(name);
      if (!macro) throw new Error("Macro desconhecida: " + name);
      const values = args === undefined ? [] : splitTopLevel(args);
      return expand(macro.params.reduce((text, param, i) => text.replace(new RegExp("\\b" + param + "\\b", "g"), values[i]!), macro.body.replace(/\s*##\s*/g, "\u0001")).replaceAll("\u0001", ""));
    });
  return (list) => splitTopLevel(expand(list));
}

/** src/battle_dome.c: as características de cada golpe e os limites de cada estilo (a ficha do treinador) e as linhas da chave. */
function domeTables(source: string, reader: Reader) {
  const points = (raw: string) => [...parseDesignatedArray("x[] = " + raw + ";", "x")].map(([key, value]) => [reader.num(key), reader.num(value)] as const);
  const styles = [...parseDesignatedArray(source, "sBattleStyleMovePoints")].filter(([move]) => move !== "MOVE_NONE").map(([move, raw]) => [reader.move(move).name, points(raw).map(([point]) => point)] as const);
  const thresholds: (readonly (readonly [number, number])[])[] = [];
  for (const [style, raw] of parseDesignatedArray(source, "sBattleStyleThresholds")) thresholds[reader.num(style)] = points(raw);

  const macros = new Map<string, { param?: string; body: string }>();
  for (const [, name, param, body] of source.matchAll(/^#define (LINESECTION_\w+)(?:\((\w+)\))?[ \t]*\\\r?\n((?:.*\\\r?\n)*.*)$/gm)) macros.set(name!, { ...(param ? { param } : {}), body: body!.replace(/\\\r?\n/g, " ") });
  const expand = (body: string): string =>
    body.replace(/(LINESECTION_\w+)(?:\((\w+)\))?/g, (_all, name: string, arg: string | undefined) => {
      const macro = macros.get(name);
      if (!macro) throw new Error("Macro desconhecida: " + name);
      return expand(macro.param ? macro.body.replace(new RegExp("\\b" + macro.param + "\\b", "g"), arg!) : macro.body);
    });
  /** O avanço de cada treinador em cada rodada: coluna, linha e o tile de tourney_tree.png. */
  const lines = splitTopLevel(arrayBody(source, "sTourneyTreeLineSections")).map((rounds) =>
    parseList(rounds).map((name) =>
      splitTopLevel(expand(arrayBody(source, name))).map((raw) => {
        const section = parseStruct(raw);
        return [reader.num(section.x!), reader.num(section.y!), reader.num(section.tile!) & 0x3ff];
      }),
    ),
  );
  return { styles: Object.fromEntries(styles), thresholds, lines };
}

export async function scrapeHoennFrontier(): Promise<void> {
  const source = await DecompSource.open("pokeemerald", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokeemerald);
  const frontier = (file: string) => source.read("src/data/battle_frontier/" + file + ".h");
  const load = async <T>(file: string) => JSON.parse(await readFile(path.join(paths.gen3Data, file), "utf8")) as T;
  const [tower, util, dome, pike, rawWild, rawMons, rawTrainers, rawSets, rawTents, exchange, pyramidCode, pyramid50, pyramidOpen, rawApprentices, rawHill, hillCode, lookups, frontPics, graphics] = await Promise.all([
    source.read("src/battle_tower.c"),
    source.read("src/frontier_util.c"),
    source.read("src/battle_dome.c"),
    source.read("src/battle_pike.c"),
    source.read("src/data/wild_encounters.json"),
    frontier("battle_frontier_mons"),
    frontier("battle_frontier_trainers"),
    frontier("battle_frontier_trainer_mons"),
    frontier("battle_tent"),
    frontier("battle_frontier_exchange_corner"),
    source.read("src/battle_pyramid.c"),
    frontier("battle_pyramid_level_50_wild_mons"),
    frontier("battle_pyramid_open_level_wild_mons"),
    frontier("apprentice"),
    frontier("trainer_hill"),
    source.read("src/trainer_hill.c"),
    source.read("src/data/pokemon/trainer_class_lookups.h"),
    source.read("src/data/trainer_graphics/front_pic_tables.h"),
    source.read("src/data/graphics/trainers.h"),
  ]);
  const headers = await Promise.all(["moves", ...HEADERS].map((name) => source.read("include/constants/" + name + ".h")));
  const species = await load<{ dex: number; name: string; displayName: string }[]>("species.json");
  const moves = await load<{ id: number; name: string; displayName: string }[]>("moves.json");
  const items = await load<{ constant: string; name: string }[]>("items.json");

  const words = new Map<string, string>();
  for (const file of EASY_CHAT_FILES) {
    const text = await source.read("src/data/easy_chat/easy_chat_group_" + file + ".h");
    const strings = parseStaticStrings(text);
    for (const [, word, symbol] of text.matchAll(/\[EC_INDEX\((EC_WORD_\w+)\)\]\s*=\s*\{\s*\.text\s*=\s*(\w+)/g)) words.set(word!, strings.get(symbol!) ?? "");
  }
  const reader = new Reader(
    loadDefines([...headers, dome]),
    new Map(species.map((entry) => [entry.name, entry])),
    new Map(moves.map((move) => [move.id, move])),
    new Map(items.map((item) => [item.constant, item.name])),
    tmHmAliases(await source.read("include/constants/tms_hms.h")),
    words,
  );

  const heldItems = parseDesignatedArray(tower, "gBattleFrontierHeldItems");
  const indexed = <T>(text: string, name: string, read: (fields: Record<string, string>) => T): T[] => {
    const out: T[] = [];
    for (const [key, value] of parseDesignatedArray(text, name)) out[reader.num(key)] = read(parseStruct(value));
    const missing = out.findIndex((entry) => entry === undefined);
    if (missing >= 0 || Object.keys(out).length !== out.length) throw new Error(name + " com buraco");
    return out;
  };
  const facilityMon = (fields: Record<string, string>): FacilityMonJson => ({
    species: reader.species(fields.species!).dex,
    moves: reader.moves(fields.moves!),
    item: reader.item(heldItems.get(fields.itemTableId!)),
    evs: reader.num(fields.evSpread!),
    nature: reader.num(fields.nature!),
  });

  const monSets: number[][] = [];
  const setIndex = new Map<string, number>();
  const expand = monSetExpander(rawSets);
  const monSet = (text: string, name: string): number => {
    const ids = expand(arrayBody(text, name));
    const end = ids.indexOf("-1");
    if (end < 0) throw new Error(name + " sem fim");
    const list = ids.slice(0, end).map((id) => reader.num(id));
    const key = list.join(",");
    if (!setIndex.has(key)) {
      setIndex.set(key, monSets.length);
      monSets.push(list);
    }
    return setIndex.get(key)!;
  };
  const facilityTrainer = (sets: string) => (fields: Record<string, string>): FacilityTrainerJson => ({
    name: parseCString(fields.trainerName!),
    facilityClass: fields.facilityClass!,
    speech: [reader.speech(fields.speechBefore), reader.speech(fields.speechWin), reader.speech(fields.speechLose)],
    set: monSet(sets, fields.monSet!),
  });

  const trainerClasses = parseDesignatedArray(lookups, "gFacilityClassToTrainerClass");
  const trainerPics = parseDesignatedArray(lookups, "gFacilityClassToPicIndex");
  const picFiles = parseTrainerPicFiles(frontPics, graphics);
  const towerGfx = new Map<string, string>();
  const towerClassesOf = (gender: "Male" | "Female") => {
    const gfx = splitTopLevel(arrayBody(tower, "gTower" + gender + "TrainerGfxIds"));
    const facilityClasses = splitTopLevel(arrayBody(tower, "gTower" + gender + "FacilityClasses"));
    facilityClasses.forEach((facilityClass, i) => towerGfx.set(facilityClass, gfx[i]!));
    return facilityClasses;
  };
  const towerClasses = { male: towerClassesOf("Male"), female: towerClassesOf("Female") };
  const classes = Object.fromEntries(
    [...trainerClasses].map(([facilityClass, trainerClass]) => [facilityClass, { trainerClass, pic: picFiles.get(trainerPics.get(facilityClass) ?? "") ?? null, gfx: towerGfx.get(facilityClass) ?? null }]),
  );

  const mons = indexed(rawMons, "gBattleFrontierMons", facilityMon);
  const trainers = indexed(rawTrainers, "gBattleFrontierTrainers", facilityTrainer(rawSets));
  const tents = Object.fromEntries(
    TENTS.map((tent) => [tent.toLowerCase(), { mons: indexed(rawTents, "g" + tent + "BattleTentMons", facilityMon), trainers: indexed(rawTents, "g" + tent + "BattleTentTrainers", facilityTrainer(rawTents)) }]),
  );

  const facilities = Array.from({ length: reader.num("NUM_FRONTIER_FACILITIES") }, (_, facility) => facility);
  const byFacility = (name: string) => {
    const table = new Map([...parseDesignatedArray(util, name)].map(([key, value]) => [reader.num(key), value]));
    return facilities.map((facility) => table.get(facility)!);
  };
  const brainTrainers = byFacility("sFrontierBrainTrainerIds");
  const brainGfx = byFacility("sFrontierBrainObjEventGfx").map(parseList);
  const appearances = byFacility("sFrontierBrainStreakAppearances").map((entry) => parseList(entry).map(Number));
  const brains = byFacility("sFrontierBrainsMons").map((teams, facility) => ({
    trainer: brainTrainers[facility]!,
    gfx: brainGfx[facility]![0]!,
    female: brainGfx[facility]![1] === "TRUE",
    streaks: appearances[facility]!,
    mons: parseList(teams).map((team) =>
      parseList(team).map((raw) => {
        const mon = parseStruct(raw);
        return { species: reader.species(mon.species!).dex, item: reader.item(mon.heldItem), iv: reader.num(mon.fixedIV!), nature: reader.num(mon.nature!), evs: parseList(mon.evs!).map(Number), moves: reader.moves(mon.moves!) };
      }),
    ),
  }));
  const battlePoints = splitTopLevel(arrayBody(util, "sBattlePointAwards")).map((challenge) => parseList(challenge).map((modes) => parseList(modes).map(Number)));
  const banned = splitTopLevel(arrayBody(util, "gFrontierBannedSpecies")).filter((entry) => entry !== "0xFFFF").map((entry) => reader.species(entry).dex);
  const ranges = (name: string) => splitTopLevel(arrayBody(tower, name)).map((range) => parseList(range).map((id) => reader.num(id)));

  const decorations = (name: string) => splitTopLevel(arrayBody(exchange, name)).filter((entry) => entry !== "ITEM_LIST_END");
  const corner = (name: string, prizes: string[]) => {
    const texts = splitTopLevel(arrayBody(exchange, "sFrontierExchangeCorner_" + name + "Descriptions"));
    return prizes.map((prize, i) => ({ prize, text: texts[i]! }));
  };

  const wildMons = (text: string, prefix: string) =>
    Array.from({ length: 20 }, (_, round) =>
      splitTopLevel(arrayBody(text, prefix + "_Round" + (round + 1))).map((raw) => {
        const mon = parseStruct(raw);
        return { species: reader.species(mon.species!).dex, level: Number(mon.lvl), ability: mon.abilityNum === "ABILITY_RANDOM" ? null : reader.num(mon.abilityNum!), moves: reader.moves(mon.moves!) };
      }),
    );

  const pikeWild = ["sLvl50Mons", "sLvlOpenMons"].map((name) =>
    splitTopLevel(arrayBody(pike, name)).map((table) =>
      splitTopLevel(arrayBody(pike, table)).map((raw) => {
        const mon = parseStruct(raw);
        return { species: reader.species(mon.species!).dex, levelDelta: Number(mon.levelDelta), moves: reader.moves(mon.moves!) };
      }),
    ),
  );
  const { wild_encounter_groups: groups } = JSON.parse(rawWild) as { wild_encounter_groups: { label: string; encounters: { land_mons: { encounter_rate: number; mons: { species: string }[] } }[] }[] };
  // SpeciesToPikeMonId: qual dos três da tabela está em cada um dos 12 espaços do mato
  const pikeSlots = groups.find((group) => group.label === "gBattlePikeWildMonHeaders")!.encounters.map((header, table) =>
    header.land_mons.mons.map(({ species }) => pikeWild[0]![table]!.findIndex((mon) => mon.species === reader.species(species).dex)),
  );
  if (pikeSlots.flat().includes(-1)) throw new Error("Selvagem da Battle Pike fora da tabela");
  const pikeSpeeches = splitTopLevel(arrayBody(pike, "sNPCSpeeches")).map((raw) => reader.speech(raw));
  const pikeNpcs = splitTopLevel(arrayBody(pike, "sNPCTable")).map((raw) => {
    const npc = parseStruct(raw);
    return { gfx: npc.graphicsId!, speech: [npc.speechId1, npc.speechId2, npc.speechId3].map((id) => pikeSpeeches[Number(id)]!) };
  });

  const apprentices = splitTopLevel(arrayBody(rawApprentices, "gApprentices")).map((raw) => {
    const fields = parseStruct(raw);
    return { name: parseCString(parseList(fields.name!)[1]!), otId: Number(fields.otId), facilityClass: fields.facilityClass!, species: parseList(fields.species!).map((entry) => reader.species(entry).dex), speechLost: reader.speech(fields.speechLost) };
  });
  const validMoves = [...parseDesignatedArray(rawApprentices, "sValidApprenticeMoves")].filter(([, valid]) => valid === "TRUE").map(([move]) => reader.move(move).name);

  const partnerTexts = Object.fromEntries(splitTopLevel(arrayBody(tower, "sPartnerTrainerTextTables")).map((raw) => parseList(raw)).map(([facilityClass, texts]) => [facilityClass!, texts!.replace(/^sPartnerTexts/, "")]));

  const out = path.join(paths.generatedData, "hoenn");
  const data = {
    mons,
    monSets,
    trainers,
    classes,
    towerClasses,
    trainerRanges: ranges("sFrontierTrainerIdRanges"),
    trainerRangesHard: ranges("sFrontierTrainerIdRangesHard"),
    tents,
    brains,
    battlePoints,
    banned,
    exchange: {
      decor1: corner("Decor1", decorations("sFrontierExchangeCorner_Decor1")),
      decor2: corner("Decor2", decorations("sFrontierExchangeCorner_Decor2")),
      vitamins: corner("Vitamins", reader.items(exchange, "sFrontierExchangeCorner_Vitamins")),
      holdItems: corner("HoldItems", reader.items(exchange, "sFrontierExchangeCorner_HoldItems")),
    },
    dome: domeTables(dome, reader),
    pike: { wild: pikeWild, slots: pikeSlots, npcs: pikeNpcs },
    pyramid: { level50: wildMons(pyramid50, "sLevel50WildMons"), open: wildMons(pyramidOpen, "sOpenLevelWildMons"), ...pyramidTables(pyramidCode, reader, groups.find((group) => group.label === "gBattlePyramidWildMonHeaders")!.encounters) },
    apprentices,
    apprenticeMoves: validMoves,
    partnerTexts,
  };
  await writeFileAtomic(path.join(out, "frontier.json"), JSON.stringify(data) + "\n");

  const prizeLists = (name: string) => splitTopLevel(arrayBody(hillCode, name)).map((list) => reader.items(hillCode, list));
  const hill = {
    prizes: [prizeLists("sPrizeLists1"), prizeLists("sPrizeLists2")],
    modes: await Promise.all(
      HILL_MODES.map((mode) =>
        Promise.all(
          [...parseDesignatedArray(rawHill, "sFloors_" + mode).values()].map(async (raw) => {
            const floor = parseStruct(raw);
            const map = parseStruct(floor.map!);
            const bin = (field: string) => source.readBinary(/"([^"]+)"/.exec(map[field]!)![1]!);
            const collision = await bin("collisionData");
            const nibbles = (value: string) => parseList(value).map((entry) => /\(([^)]*)\)/.exec(entry)![1]!.split(",").map((part) => part.trim()));
            const [directions] = nibbles(map.trainerDirections!);
            const [sight] = nibbles(map.trainerRanges!);
            return {
              trainerNums: [Number(floor.trainerNum1), Number(floor.trainerNum2)],
              trainers: parseList(floor.trainers!).map((entry) => {
                const trainer = parseStruct(entry.replace(/^\[\d+\]\s*=\s*/, ""));
                return {
                  name: parseCString(trainer.name!),
                  facilityClass: trainer.facilityClass!,
                  speech: [reader.speech(trainer.speechBefore), reader.speech(trainer.speechWin), reader.speech(trainer.speechLose), reader.speech(trainer.speechAfter)],
                  mons: parseList(trainer.mons!).map((value) => {
                    const mon = parseStruct(value.replace(/^\[\d+\]\s*=\s*/, ""));
                    return {
                      species: reader.species(mon.species!).dex,
                      item: reader.item(mon.heldItem),
                      moves: reader.moves(mon.moves!),
                      evs: EV_FIELDS.map((field) => Number(mon[field] ?? 0)),
                      ivs: IV_FIELDS.map((field) => reader.num(mon[field] ?? "0")),
                      abilityNum: Number(mon.abilityNum ?? 0),
                      personality: Number(mon.personality ?? 0),
                      friendship: reader.num(mon.friendship ?? "0"),
                    };
                  }),
                };
              }),
              metatiles: [...(await bin("metatileData"))],
              /** Um u16 por linha: o bit 15 - x diz se a coluna x bloqueia. */
              collision: Array.from({ length: collision.length / 2 }, (_, i) => collision[i * 2]! | (collision[i * 2 + 1]! << 8)),
              coords: nibbles(unwrapBraces(map.trainerCoords!)).map((pair) => pair.map(Number)),
              directions: directions!,
              sight: sight!.map(Number),
            };
          }),
        ),
      ),
    ),
  };
  await writeFileAtomic(path.join(out, "trainer-hill.json"), JSON.stringify(hill) + "\n");

  const phrases = new Set([...trainers, ...TENTS.flatMap((tent) => tents[tent.toLowerCase()]!.trainers), ...hill.modes.flat().flatMap((floor) => floor.trainers)].flatMap((trainer) => trainer.speech).concat(apprentices.map((entry) => entry.speechLost), pikeNpcs.flatMap((npc) => npc.speech)));
  phrases.delete("");
  const file = path.join(paths.translations, "pt-BR", "hoenn-easy-chat.json");
  const translated = JSON.parse(await readFile(file, "utf8").catch(() => "{}")) as Record<string, string>;
  const missing = [...phrases].filter((phrase) => !translated[phrase]);
  console.log("Battle Frontier: " + mons.length + " Pokémon, " + trainers.length + " treinadores, " + monSets.length + " conjuntos; " + phrases.size + " falas (" + missing.length + " sem tradução)");
}
