import path from "node:path";
import {
  arrayBody,
  parseDefines,
  parseDesignatedArray,
  parseList,
  parseStruct,
  splitTopLevel,
  stripComments,
  type Defines,
} from "../decomp/cparse.js";
import type { TrainerPartyType } from "../../../src/domain/trainers/types.js";

export type Charmap = Map<string, number[]>;

/** charmap.txt: 'c' = XX e NOME = XX YY (só a parte latina; o bloco japonês reaproveita os bytes e vem depois). */
export function parseFullCharmap(text: string): Charmap {
  const map: Charmap = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/@.*$/, "").trim();
    const match = /^('(?:\\'|[^'])'|[A-Z_][A-Z0-9_]*)\s*=\s*((?:[0-9A-Fa-f]{2}\s*)+)$/.exec(line);
    if (!match) continue;
    let key = match[1]!;
    if (key.startsWith("'")) {
      key = key.slice(1, -1);
      if (key === "\\'") key = "'";
      const code = key.codePointAt(0)!;
      if (code >= 0x2e80 && code !== 0x2025 && code !== 0x22ef) continue;
    } else key = `{${key}}`;
    if (map.has(key)) continue;
    map.set(
      key,
      match[2]!
        .trim()
        .split(/\s+/)
        .map((byte) => parseInt(byte, 16)),
    );
  }
  return map;
}

/** Codifica um literal _("...") como o preproc do decomp (charmap.txt), sem o terminador EOS. */
export function encodeGameString(text: string, charmap: Charmap): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; ) {
    if (text[i] === "{") {
      const end = text.indexOf("}", i);
      const code = charmap.get(text.slice(i, end + 1));
      if (!code) throw new Error(`Código ${text.slice(i, end + 1)} fora do charmap`);
      bytes.push(...code);
      i = end + 1;
      continue;
    }
    const char = String.fromCodePoint(text.codePointAt(i)!);
    const code = charmap.get(char);
    if (!code) throw new Error(`Caractere "${char}" fora do charmap (em "${text}")`);
    bytes.push(...code);
    i += char.length;
  }
  return bytes;
}

/** Soma de bytes usada em CreateNPCTrainerParty (nameHash += trainerName[j] / gSpeciesNames[species][j]). */
export function gameStringHash(text: string, charmap: Charmap): number {
  return encodeGameString(text, charmap).reduce((sum, byte) => sum + byte, 0);
}

function rawCString(value: string): string {
  const match = /_\(\s*"((?:[^"\\]|\\.)*)"\s*\)/.exec(value);
  if (!match) throw new Error(`String C inválida: ${value}`);
  return match[1]!;
}

export interface RawTrainerMon {
  iv: number;
  lvl: number;
  species: string;
  heldItem: string | null;
  moves: string[] | null;
}

export interface RawTrainer {
  id: string;
  index: number;
  trainerClass: string;
  encounterMusicGender: string;
  female: boolean;
  encounterMusic: string;
  pic: string;
  name: string;
  items: string[];
  doubleBattle: boolean;
  aiFlags: string[];
  partyType: TrainerPartyType;
  partySymbol: string | null;
  party: RawTrainerMon[];
}

/** O pokeruby diz o tipo pelo campo da union: .party = {.ItemCustomMoves = gTrainerParty_Steven }. */
const PARTY_MACROS: Record<string, TrainerPartyType> = {
  NoItemDefaultMoves: "NoItemDefaultMoves",
  NoItemCustomMoves: "NoItemCustomMoves",
  ItemDefaultMoves: "ItemDefaultMoves",
  ItemCustomMoves: "ItemCustomMoves",
  NO_ITEM_DEFAULT_MOVES: "NoItemDefaultMoves",
  NO_ITEM_CUSTOM_MOVES: "NoItemCustomMoves",
  ITEM_DEFAULT_MOVES: "ItemDefaultMoves",
  ITEM_CUSTOM_MOVES: "ItemCustomMoves",
};

/** Expande macros-objeto (#define NOME { ... }) como as DUMMY_TRAINER_MON de pokefirered/src/data/trainer_parties.h. */
function expandObjectMacros(source: string): string {
  const macros = new Map<string, string>();
  const withoutDefines = source.replace(/^[ \t]*#define[ \t]+([A-Za-z_]\w*)[ \t]+((?:.*\\\r?\n)*.*)$/gm, (_all, name: string, body: string) => {
    macros.set(name, body.replace(/\\\r?\n/g, " "));
    return "";
  });
  if (macros.size === 0) return withoutDefines;
  const pattern = new RegExp(`\\b(${[...macros.keys()].join("|")})\\b`, "g");
  return withoutDefines.replace(pattern, (name) => macros.get(name)!);
}

function matchingBrace(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return i;
  }
  throw new Error("Chave sem fechamento em trainer_parties.h");
}

export function parseParties(source: string, defines: Defines): Map<string, RawTrainerMon[]> {
  const clean = expandObjectMacros(stripComments(source));
  const parties = new Map<string, RawTrainerMon[]>();
  for (const match of clean.matchAll(/(?:static\s+)?const\s+struct\s+TrainerMon\w+\s+(\w+)\s*\[\s*\]\s*=\s*\{/g)) {
    const open = match.index + match[0].length - 1;
    const body = clean.slice(open + 1, matchingBrace(clean, open));
    parties.set(
      match[1]!,
      splitTopLevel(body).map((entry) => {
        const fields = parseStruct(entry);
        const number = (field: string) => {
          const value = fields[field];
          if (value === undefined) return 0;
          const parsed = defines.get(value) ?? Number(value);
          if (!Number.isFinite(parsed)) throw new Error(`${match[1]}: .${field} = ${value} não avaliado`);
          return parsed;
        };
        return {
          iv: number("iv"),
          lvl: number(fields.level === undefined ? "lvl" : "level"),
          species: fields.species ?? "SPECIES_NONE",
          heldItem: fields.heldItem && fields.heldItem !== "ITEM_NONE" ? fields.heldItem : null,
          moves: fields.moves ? parseList(fields.moves) : null,
        };
      }),
    );
  }
  return parties;
}

export function parseTrainers(trainersSource: string, partiesSource: string, defines: Defines): RawTrainer[] {
  const parties = parseParties(partiesSource, defines);
  const trainers: RawTrainer[] = [];
  for (const [id, value] of parseDesignatedArray(trainersSource, "gTrainers")) {
    const index = defines.get(id);
    if (index === undefined) throw new Error(`Constante ${id} sem valor`);
    const fields = parseStruct(value);
    const partyMatch = /^(\w+)\s*\(\s*(\w+)\s*\)/.exec(fields.party ?? "") ?? /^\{\s*\.(\w+)\s*=\s*(?!NULL\b)(\w+)\s*\}/.exec(fields.party ?? "");
    const partyType = partyMatch ? PARTY_MACROS[partyMatch[1]!] : "NoItemDefaultMoves";
    if (!partyType) throw new Error(`${id}: party ${fields.party} desconhecida`);
    const partySymbol = partyMatch?.[2] ?? null;
    const party = partySymbol ? parties.get(partySymbol) : [];
    if (!party) throw new Error(`${id}: party ${partySymbol} não encontrada`);
    const musicGender = fields.encounterMusic_gender ?? "0";
    const parts = musicGender.split("|").map((part) => part.trim());
    trainers.push({
      id,
      index,
      trainerClass: fields.trainerClass ?? "TRAINER_CLASS_PKMN_TRAINER_1",
      encounterMusicGender: musicGender,
      female: parts.includes("F_TRAINER_FEMALE"),
      encounterMusic: parts.find((part) => part !== "F_TRAINER_FEMALE") ?? "TRAINER_ENCOUNTER_MUSIC_MALE",
      pic: fields.trainerPic ?? "TRAINER_PIC_HIKER",
      name: rawCString(fields.trainerName ?? '_("")'),
      items: fields.items ? parseList(fields.items).filter((item) => item !== "ITEM_NONE") : [],
      doubleBattle: fields.doubleBattle === "TRUE",
      aiFlags: fields.aiFlags && fields.aiFlags !== "0" ? fields.aiFlags.split("|").map((flag) => flag.trim()) : [],
      partyType,
      partySymbol,
      party,
    });
  }
  return trainers.sort((a, b) => a.index - b.index);
}

export function parseTrainerClassNames(source: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const [id, value] of parseDesignatedArray(source, "gTrainerClassNames")) names.set(id, rawCString(value));
  return names;
}

/** gTrainerMoneyTable (src/battle_main.c): {classe, valor}, terminada por {0xFF, padrão}. */
export function parseMoneyTable(battleMain: string): { entries: { trainerClass: string; value: number }[]; defaultMoney: number } {
  const entries: { trainerClass: string; value: number }[] = [];
  let defaultMoney: number | undefined;
  for (const entry of splitTopLevel(arrayBody(battleMain, "gTrainerMoneyTable"))) {
    const [trainerClass, value] = parseList(entry);
    if (trainerClass === "0xFF") defaultMoney = Number(value);
    else entries.push({ trainerClass: trainerClass!, value: Number(value) });
  }
  if (defaultMoney === undefined) throw new Error("gTrainerMoneyTable sem a entrada 0xFF");
  return { entries, defaultMoney };
}

/**
 * gTrainerFrontPicTable (src/data/trainer_graphics/front_pic_tables.h) liga TRAINER_PIC_* ao símbolo
 * gTrainerFrontPic_*, e src/data/graphics/trainers.h liga o símbolo ao PNG. O id do arquivo segue
 * parseTrainerFrontPics (tools/scraper/battle/scrapeBattleAssets.ts).
 */
export function parseTrainerPicFiles(frontPicTables: string, graphics: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const [, symbol, file] of graphics.matchAll(/gTrainerFrontPic_(\w+)\[\]\s*=\s*INC(?:BIN|GFX)_U\d+\(\s*"([^"]+)"/g)) {
    const png = file!.replace(/\.4bpp(\.lz)?$/, ".png");
    files.set(symbol!, path.posix.basename(png, ".png").replace(/_front_pic$/, "").replaceAll("_", "-"));
  }
  const pics = new Map<string, string>();
  for (const [, pic, symbol] of stripComments(frontPicTables).matchAll(/TRAINER_SPRITE\(\s*(\w+)\s*,\s*gTrainerFrontPic_(\w+)/g)) {
    const file = files.get(symbol!);
    if (file) pics.set(`TRAINER_PIC_${pic}`, file);
  }
  return pics;
}

/** FOREACH_TM / FOREACH_HM (pokeemerald include/constants/tms_hms.h): ITEM_TM_<MOVE> = ITEM_TMnn. */
export function tmHmAliases(tmsHms: string | undefined): Map<string, string> {
  const aliases = new Map<string, string>();
  if (!tmsHms) return aliases;
  for (const kind of ["TM", "HM"] as const) {
    const start = tmsHms.indexOf(`#define FOREACH_${kind}(F)`);
    if (start < 0) continue;
    const end = tmsHms.indexOf("\n\n", start);
    const block = tmsHms.slice(start, end < 0 ? undefined : end);
    [...block.matchAll(/\bF\((\w+)\)/g)].forEach(([, move], i) => {
      aliases.set(`ITEM_${kind}_${move}`, `ITEM_${kind}${String(i + 1).padStart(2, "0")}`);
    });
  }
  return aliases;
}

export function loadDefines(sources: readonly (string | undefined)[]): Defines {
  const defines: Defines = new Map();
  for (const source of sources) if (source) parseDefines(source, defines);
  return defines;
}
