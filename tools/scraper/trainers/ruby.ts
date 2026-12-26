import path from "node:path";
import { invertDefines, parseList, splitTopLevel, stripComments, type Defines } from "../decomp/cparse.js";

/** O pokeruby guarda os mesmos dados do Emerald em outros arquivos e formatos: aqui fica o que é só dele. */
export const POKERUBY_COMMIT = "5784633ce4ef7ade1a7f2d2d0c288e3d5e6cdd7f";

export type RubyEdition = "ruby" | "sapphire";
export type TrainerSymbols = Record<RubyEdition, Record<string, string>>;

export const RUBY_FILES = {
  trainers: "src/data/trainers_en.h",
  classNames: "src/data/text/trainer_class_names_en.h",
  speciesNames: "src/data/text/species_names_en.h",
  battleMain: "data/trainer_money.inc",
  frontPicTables: "data/graphics/trainers/front_pic_table.inc",
  aiScripts: "data/battle_ai_scripts.s",
  version: "constants/version.inc",
} as const;

/**
 * O retrato do Emerald com o mesmo desenho (comparados pixel a pixel). O Wallace líder e a Courtney têm desenho só de Ruby
 * e Sapphire: ficam com o Wallace do Emerald e com a Recruta Magma.
 */
const EMERALD_PICS: Record<string, string> = {
  brendan: "brendan-rs",
  may: "may-rs",
  "cool-trainer-m": "cooltrainer-m",
  "cool-trainer-f": "cooltrainer-f",
  archie: "aqua-leader-archie",
  maxie: "magma-leader-maxie",
  "magma-admin-m": "magma-admin",
  "magma-admin-f": "magma-grunt-f",
  roxanne: "leader-roxanne",
  brawly: "leader-brawly",
  wattson: "leader-wattson",
  flannery: "leader-flannery",
  norman: "leader-norman",
  winona: "leader-winona",
  "tate-and-liza": "leader-tate-and-liza",
  wallace: "champion-wallace",
  sidney: "elite-four-sidney",
  phoebe: "elite-four-phoebe",
  glacia: "elite-four-glacia",
  drake: "elite-four-drake",
};

/** .ifdef SAPPHIRE / .ifndef / .if REVISION >= 1 / .if DEBUG: só as linhas da versão, na primeira revisão e sem o debug. */
export function versionLines(source: string, edition: RubyEdition): string {
  const defined = (name: string) => name === edition.toUpperCase() || name === "ENGLISH";
  const active: boolean[] = [];
  const kept: string[] = [];
  for (const line of source.split(/\r?\n/)) {
    const [, directive, name] = /^\s*\.(ifdef|ifndef|if|else|endif|endc)\b\s*(\w*)/.exec(line) ?? [];
    if (directive === "ifdef") active.push(defined(name!));
    else if (directive === "ifndef") active.push(!defined(name!));
    else if (directive === "if") active.push(false);
    else if (directive === "else") active.push(!active.pop());
    else if (directive) active.pop();
    if (directive) kept.push("");
    else kept.push(active.every(Boolean) ? line : "");
  }
  return kept.join("\n");
}

/** constants/version.inc: TRAINER_PETALBURG_WOODS_GRUNT é um recruta da Aqua em Sapphire e um da Magma em Ruby. */
export function parseTrainerSymbols(versionInc: string): TrainerSymbols {
  const of = (edition: RubyEdition) =>
    Object.fromEntries([...versionLines(versionInc, edition).matchAll(/^\s*\.set\s+(TRAINER_\w+)\s*,\s*(TRAINER_\w+)/gm)].map(([, symbol, trainer]) => [symbol!, trainer!]));
  return { ruby: of("ruby"), sapphire: of("sapphire") };
}

/** O script como o jogo o monta em cada versão, com os treinadores já trocados. */
export function rubyScript(source: string, edition: RubyEdition, symbols: TrainerSymbols): string {
  return versionLines(source, edition).replace(/\bTRAINER_\w+/g, (name) => symbols[edition][name] ?? name);
}

/** gTrainerMoney (data/trainer_money.inc): .byte CLASSE, valor, 0, 0, com -1 no fim. */
export function parseRubyMoney(source: string): { entries: { trainerClass: string; value: number }[]; defaultMoney: number } {
  const rows = [...source.matchAll(/^\s*\.byte\s+(-?\w+)\s*,\s*(\d+)/gm)].map(([, trainerClass, value]) => ({ trainerClass: trainerClass!, value: Number(value) }));
  const last = rows.pop();
  if (last?.trainerClass !== "-1") throw new Error("gTrainerMoney sem a entrada -1");
  return { entries: rows, defaultMoney: last.value };
}

/** gTrainerClassNames sem índices: a ordem é a do enum TRAINER_CLASS_*. */
export function parseRubyClassNames(source: string, defines: Defines): Map<string, string> {
  const ids = invertDefines(defines, "TRAINER_CLASS_");
  return new Map([...stripComments(source).matchAll(/_\("([^"]*)"\)/g)].map(([, name], index) => [ids.get(index)!, name!]));
}

/** gTrainerFrontPicTable: obj_tiles gTrainerFrontPic_X, tamanho, número do TRAINER_PIC_*. */
export function parseRubyPicFiles(table: string, graphics: string, defines: Defines): Map<string, string> {
  const files = new Map([...graphics.matchAll(/gTrainerFrontPic_(\w+)\[\]\s*=\s*INCBIN_U8\("([^"]+)\.4bpp\.lz"\)/g)].map(([, symbol, file]) => [symbol!, path.posix.basename(file!).replaceAll("_", "-")]));
  const ids = invertDefines(defines, "TRAINER_PIC_");
  return new Map(
    [...table.matchAll(/obj_tiles\s+gTrainerFrontPic_(\w+)\s*,\s*\w+\s*,\s*(\d+)/g)].flatMap(([, symbol, index]) => {
      const file = files.get(symbol!);
      return file ? [[ids.get(Number(index))!, EMERALD_PICS[file] ?? file] as const] : [];
    }),
  );
}

/** BattleAIs (data/battle_ai_scripts.s): o bit 1 é o CheckViability e o 2 o TryToFaint, ao contrário do Emerald. */
export function parseRubyAiFlags(source: string): string[] {
  const table = source.slice(source.indexOf("BattleAIs::"));
  return [...table.slice(0, table.indexOf("\n\n")).matchAll(/\.4byte\s+AI_(\w+)/g)].map(([, name]) => "AI_SCRIPT_" + name!.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase());
}

/** gTrainerEyeTrainers (src/battle_setup.c): { {equipes}, MAP_GROUP(mapa), MAP_NUM(mapa) }. */
export function parseTrainerEyes(source: string): { trainers: (string | null)[]; map: string }[] {
  const clean = stripComments(source);
  const start = clean.indexOf("gTrainerEyeTrainers[] =");
  const body = clean.slice(clean.indexOf("{", start) + 1, clean.indexOf("};", start));
  return splitTopLevel(body).map((entry) => {
    const [list, group] = parseList(entry);
    return { trainers: parseList(list!).map((id) => (id === "TRAINER_NONE" ? null : id)), map: /MAP_GROUP\((\w+)\)/.exec(group!)![1]! };
  });
}
