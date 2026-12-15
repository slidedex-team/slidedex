import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { DecompSource } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";
import { parseTrainerPicFiles } from "../trainers/parseTrainers.js";

/**
 * Trainer Tower (src/trainer_tower_sets.c e src/trainer_tower.c do pokefirered) -> data/generated/trainer-tower.json:
 * - challenges: gTrainerTowerFloors[CHALLENGE_TYPE_*][8], o nome de cada andar em floors;
 * - floors: tipo do desafio, prêmio (sPrizeList[prize]) e os 3 treinadores, cada um com classe (gFacilityClassToTrainerClass),
 *   foto (gFacilityClassToPicIndex), as quatro falas do Easy Chat (ConvertEasyChatWordsToString, em inglês) e os 6
 *   Pokémon do BattleTowerPokemon (o jogo usa 2 ou 1 deles conforme o andar);
 * - singles / doubles: sSingleBattleTrainerInfo e sDoubleBattleTrainerInfo (sprite no mapa e gênero de cada classe).
 */

const CHALLENGES = ["SINGLE", "DOUBLE", "KNOCKOUT", "MIXED"];
const EC_GROUP_FILES: Record<number, string> = {
  0x1: "trainer",
  0x2: "status",
  0x3: "battle",
  0x4: "greetings",
  0x5: "people",
  0x6: "voices",
  0x7: "speech",
  0x8: "endings",
  0x9: "feelings",
  0xa: "conditions",
  0xb: "actions",
  0xc: "lifestyle",
  0xd: "hobbies",
  0xe: "time",
  0xf: "misc",
  0x10: "adjectives",
  0x11: "events",
  0x14: "trendy_saying",
};

export interface TowerMonJson {
  species: number;
  heldItem: string | null;
  moves: string[];
  evs: [number, number, number, number, number, number];
  ivs: [number, number, number, number, number, number];
  abilityNum: number;
  personality: number;
  otId: number;
  nickname: string;
  friendship: number;
}

export interface TowerTrainerJson {
  name: string;
  facilityClass: string;
  trainerClass: string;
  pic: string | null;
  speech: { before: string; win: string; lose: string; after: string };
  mons: TowerMonJson[];
}

export interface TowerFloorJson {
  floorIdx: number;
  challengeType: number;
  prize: string;
  trainers: TowerTrainerJson[];
}

function block(text: string, start: number): string {
  let depth = 0;
  for (let i = text.indexOf("{", start); i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(text.indexOf("{", start) + 1, i);
  }
  throw new Error("Bloco sem fim em " + start);
}

/** Os itens de primeiro nível de um bloco { ... } (separados por vírgula fora de chaves). */
function items(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of body) {
    if (char === "{") depth++;
    if (char === "}") depth--;
    if (char === "," && depth === 0) {
      if (current.trim()) out.push(current.trim());
      current = "";
    } else current += char;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

function field(body: string, name: string): string | undefined {
  for (const entry of items(body)) {
    const match = new RegExp("^\\." + name + "\\s*=\\s*([\\s\\S]*)$").exec(entry);
    if (match) return match[1]!.trim();
  }
  return undefined;
}

export async function scrapeTrainerTower(): Promise<void> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const [rawSets, tower, easyChat, lookups, frontPicTables, graphics, constants] = await Promise.all([
    source.read("src/trainer_tower_sets.c"),
    source.read("src/trainer_tower.c"),
    source.read("include/constants/easy_chat.h"),
    source.read("src/data/pokemon/trainer_class_lookups.h"),
    source.read("src/data/trainer_graphics/front_pic_tables.h"),
    source.read("src/data/graphics/trainers.h"),
    source.read("include/constants/trainer_tower.h"),
  ]);
  const sets = rawSets.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const load = async <T>(file: string) => JSON.parse(await readFile(path.join(paths.gen3Data, file), "utf8")) as T;
  const species = await load<{ dex: number; name: string; displayName: string }[]>("species.json");
  const moves = await load<{ id: number; name: string; displayName: string }[]>("moves.json");
  const moveConstants = await source.read("include/constants/moves.h");
  const itemList = await load<{ constant: string; name: string }[]>("items.json");
  const dexOf = new Map(species.map((entry) => [entry.name, entry]));
  const speciesOf = (constant: string) => {
    const found = dexOf.get(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"));
    if (!found) throw new Error("Espécie sem dados: " + constant);
    return found;
  };
  const moveIds = new Map(moves.map((move) => [move.id, move]));
  const moveOf = (constant: string) => {
    const found = moveIds.get(Number(new RegExp("#define " + constant + "\\s+(\\d+)").exec(moveConstants)?.[1]));
    if (!found) throw new Error("Golpe sem dados: " + constant);
    return found;
  };
  const itemOf = (constant: string) => {
    const found = itemList.find((item) => item.constant === constant);
    if (!found) throw new Error("Item sem dados: " + constant);
    return found.name;
  };

  // Easy Chat: EC_WORD_X = (grupo << 9) | índice e a palavra na ordem do grupo
  const words = new Map<string, string>();
  const groupWords = new Map<number, string[]>();
  for (const [group, file] of Object.entries(EC_GROUP_FILES)) {
    const text = await source.read("src/data/easy_chat/easy_chat_group_" + file + ".h");
    const strings = new Map([...text.matchAll(/(sEasyChatWord_\w+)\[\]\s*=\s*_\("((?:[^"\\]|\\.)*)"\)/g)].map((m) => [m[1]!, m[2]!]));
    groupWords.set(Number(group), [...text.matchAll(/\.text\s*=\s*(sEasyChatWord_\w+)/g)].map((m) => strings.get(m[1]!) ?? ""));
  }
  for (const [, name, group, index] of easyChat.matchAll(/#define (EC_WORD_\w+)\s+\(EC_GROUP_(\w+)\s*<<\s*9\)\s*\|\s*(0x[0-9a-fA-F]+|\d+)/g)) {
    const groupId = Number(new RegExp("#define EC_GROUP_" + group + "\\s+(0x[0-9a-fA-F]+|\\d+)").exec(easyChat)?.[1]);
    const word = groupWords.get(groupId)?.[Number(index)];
    if (word !== undefined) words.set(name!, word);
  }
  const speech = (raw: string | undefined): string => {
    const parts = items(raw ? raw.replace(/^\{|\}$/g, "") : "").flatMap((word) => {
      if (word === "0xFFFF") return [];
      const move = /^EC_MOVE2?\((\w+)\)$/.exec(word);
      if (move) return [moveOf("MOVE_" + move[1]).displayName.toUpperCase()];
      const mon = /^EC_POKEMON2?\((\w+)\)$/.exec(word);
      if (mon) return [speciesOf("SPECIES_" + mon[1]).displayName.toUpperCase()];
      const text = words.get(word);
      if (text === undefined) throw new Error("Palavra do Easy Chat sem texto: " + word);
      return [text];
    });
    return parts.join(" ").replace(/\s+([!?.,])/g, "$1").trim();
  };

  const facilityToClass = new Map([...block(lookups, lookups.indexOf("gFacilityClassToTrainerClass")).matchAll(/\[(FACILITY_CLASS_\w+)\]\s*=\s*(TRAINER_CLASS_\w+)/g)].map((m) => [m[1]!, m[2]!]));
  const facilityToPic = new Map([...block(lookups, lookups.indexOf("gFacilityClassToPicIndex")).matchAll(/\[(FACILITY_CLASS_\w+)\]\s*=\s*(TRAINER_PIC_\w+)/g)].map((m) => [m[1]!, m[2]!]));
  const picFiles = parseTrainerPicFiles(frontPicTables, graphics);
  const prizes = [...block(tower, tower.indexOf("sPrizeList[]")).matchAll(/ITEM_\w+/g)].map((m) => itemOf(m[0]));
  const prizeIndex = (constant: string) => {
    const index = Number(new RegExp("#define " + constant + "\\s+(\\d+)").exec(constants)?.[1]);
    if (!prizes[index]) throw new Error("Prêmio sem item: " + constant);
    return index;
  };

  const floors: Record<string, TowerFloorJson> = {};
  for (const [, name] of sets.matchAll(/static const struct TrainerTowerFloor (sTrainerTowerFloor_\w+) = \{/g)) {
    const body = block(sets, sets.indexOf(name + " = {"));
    const challenge = field(body, "challengeType")!;
    const prize = field(body, "prize")!;
    const trainers = items(field(body, "trainers")!.replace(/^\{|\}$/g, "")).map((entry): TowerTrainerJson => {
      if (entry.startsWith("DUMMY_TOWER_TEAM")) return { name: "", facilityClass: "", trainerClass: "", pic: null, speech: { before: "", win: "", lose: "", after: "" }, mons: [] };
      const trainer = entry.replace(/^\{|\}$/g, "");
      const facilityClass = field(trainer, "facilityClass")!;
      const pic = facilityToPic.get(facilityClass);
      const mons = items(field(trainer, "mons")!.replace(/^\{|\}$/g, "")).filter((raw) => !raw.startsWith("DUMMY_TOWER_MON")).map((raw): TowerMonJson => {
        const mon = raw.replace(/^\{|\}$/g, "");
        const num = (key: string) => {
          const value = field(mon, key) ?? "0";
          const shifted = /^(\d+)\s*\|\s*\((\d+)\s*<<\s*(\d+)\)$/.exec(value);
          return shifted ? (Number(shifted[1]) | (Number(shifted[2]) << Number(shifted[3]))) >>> 0 : Number(value);
        };
        const item = field(mon, "heldItem");
        return {
          species: speciesOf(field(mon, "species")!).dex,
          heldItem: item && item !== "ITEM_NONE" ? itemOf(item) : null,
          moves: items(field(mon, "moves")!.replace(/^\{|\}$/g, "")).filter((move) => move !== "MOVE_NONE").map((move) => moveOf(move).name),
          evs: [num("hpEV"), num("attackEV"), num("defenseEV"), num("speedEV"), num("spAttackEV"), num("spDefenseEV")],
          ivs: [num("hpIV"), num("attackIV"), num("defenseIV"), num("speedIV"), num("spAttackIV"), num("spDefenseIV")],
          abilityNum: num("abilityNum"),
          personality: num("personality"),
          otId: num("otId"),
          nickname: /_\("([^"]*)"\)/.exec(field(mon, "nickname") ?? "")?.[1] ?? "",
          friendship: num("friendship"),
        };
      });
      return {
        name: /_\("([^"]*)"\)/.exec(field(trainer, "name") ?? "")?.[1] ?? "",
        facilityClass,
        trainerClass: facilityToClass.get(facilityClass) ?? "TRAINER_CLASS_NONE",
        pic: (pic && picFiles.get(pic)) ?? null,
        speech: { before: speech(field(trainer, "speechBefore")), win: speech(field(trainer, "speechWin")), lose: speech(field(trainer, "speechLose")), after: speech(field(trainer, "speechAfter")) },
        mons,
      };
    });
    floors[name!] = {
      floorIdx: field(body, "floorIdx") === "MAX_TRAINER_TOWER_FLOORS" ? 8 : Number(field(body, "floorIdx")),
      challengeType: CHALLENGES.indexOf(challenge.replace(/^CHALLENGE_TYPE_/, "")),
      prize: prizes[prizeIndex(prize)]!,
      trainers,
    };
  }
  const table = block(sets, sets.indexOf("gTrainerTowerFloors["));
  const challenges = CHALLENGES.map((challenge) => [...block(table, table.indexOf("[CHALLENGE_TYPE_" + challenge + "]")).matchAll(/&(sTrainerTowerFloor_\w+)/g)].map((m) => m[1]!));

  const info = (name: string, keys: string[]) =>
    items(block(tower, tower.indexOf(name + "[]"))).map((entry) => {
      const values = entry.replace(/^\{|\}$/g, "").split(",").map((value) => value.trim());
      return Object.fromEntries(keys.map((key, i) => [key, values[i]!]));
    });
  const singles = Object.fromEntries(info("sSingleBattleTrainerInfo", ["gfx", "facilityClass", "gender"]).map((entry) => [entry.facilityClass, { gfx: entry.gfx, female: entry.gender === "FEMALE" }]));
  const doubles = Object.fromEntries(
    info("sDoubleBattleTrainerInfo", ["gfx1", "gfx2", "facilityClass", "gender1", "gender2"]).map((entry) => [entry.facilityClass, { gfx: [entry.gfx1, entry.gfx2], female: [entry.gender1 === "FEMALE", entry.gender2 === "FEMALE"] }]),
  );
  for (const floor of Object.values(floors)) if (floor.trainers.some((trainer) => !trainer.name && trainer.mons.length)) throw new Error("Treinador sem nome");
  await writeFileAtomic(path.join(paths.generatedData, "trainer-tower.json"), JSON.stringify({ prizes, challenges, floors, singles, doubles }) + "\n");
  const sentences = new Set(Object.values(floors).flatMap((floor) => floor.trainers.flatMap((trainer) => Object.values(trainer.speech))).filter(Boolean));
  console.log("Trainer Tower: " + Object.keys(floors).length + " andares, " + sentences.size + " falas -> data/generated/trainer-tower.json");
}
