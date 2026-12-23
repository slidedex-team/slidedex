import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { arrayBody, evaluate, parseDefines, parseDesignatedArray, parseList, parseStruct, type Defines } from "../decomp/cparse.js";
import { writeFileAtomic } from "../lib/fs.js";
import { scrapeContestArt } from "./contestArt.js";
import { HoennArea } from "./kit.js";

const CONDITIONS = ["cool", "beauty", "cute", "smart", "tough"] as const;
const POOLS = CONDITIONS.map((name) => "aiPool_" + name[0]!.toUpperCase() + name.slice(1));

/** data/contest_ai_scripts.s: os comandos em fila, com o endereço de cada rótulo. O retail compila sem BUGFIX. */
function parseAi(source: string, defines: Defines): { scripts: string[]; labels: Record<string, number>; code: (string | number)[][] } {
  const scripts: string[] = [];
  const labels: Record<string, number> = {};
  const code: (string | number)[][] = [];
  const values: Defines = new Map([...defines, ["MON_1", 0], ["MON_2", 1], ["MON_3", 2], ["MON_4", 3], ["TRUE", 1], ["FALSE", 0]]);
  let skip = false;
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.replace(/@.*$/, "").trim();
    if (line.startsWith("#ifdef BUGFIX")) skip = true;
    else if (line.startsWith("#else")) skip = false;
    if (skip || !line || line.startsWith("#") || (line.startsWith(".") && !line.startsWith(".4byte")) || line.startsWith("enum")) continue;
    const label = /^(\w+)::?$/.exec(line)?.[1];
    if (label) {
      labels[label] = code.length;
      continue;
    }
    const [op, ...rest] = line.split(/[\s,]+/);
    if (op === ".4byte") {
      scripts.push(rest[0]!);
      continue;
    }
    code.push([op!, ...rest.map((arg) => (/^AI_/.test(arg) ? arg : (evaluate(arg, values) ?? arg)))]);
  }
  const lost = code.flatMap(([op, ...args]) => args.filter((arg) => typeof arg === "string" && labels[arg] === undefined).map((arg) => op + " " + arg));
  if (lost.length) throw new Error("contest_ai_scripts.s: não entendi " + lost.join("; "));
  return { scripts, labels, code };
}

const cText = (value: string | undefined): string => /_\("(.*)"\)/.exec(value ?? "")?.[1] ?? "";

/** contest_moves.h, contest_opponents.h, contest_text_tables.h e contest_ai_scripts.s. */
async function scrapeContestRules(area: HoennArea): Promise<void> {
  const defines = parseDefines(await area.text("include/constants/contest.h"));
  // CONTEST_CATEGORY_* fica em constants/global.h
  parseDefines(await area.text("include/constants/global.h"), defines);
  const moveIds = parseDefines(await area.text("include/constants/moves.h"));
  const dex = parseDefines(await area.text("include/constants/pokedex.h"));
  const moveList = JSON.parse(await readFile(path.join(paths.gen3Data, "moves.json"), "utf8")) as { id: number; name: string }[];
  const moveName = new Map(moveList.map((move) => [move.id, move.name]));
  const speciesList = JSON.parse(await readFile(path.join(paths.gen3Data, "species.json"), "utf8")) as { id: number; name: string }[];
  const speciesId = new Map(speciesList.map((entry) => [entry.name.toUpperCase().replace(/-/g, "_"), entry.id]));
  const number = (value: string | undefined): number => {
    const result = evaluate(value ?? "0", defines);
    if (result === undefined) throw new Error("Contests: não sei quanto vale " + value);
    return result;
  };
  const species = (constant: string): number => {
    const name = constant.replace("SPECIES_", "");
    const id = speciesId.get(name) ?? dex.get("NATIONAL_DEX_" + name);
    if (!id) throw new Error("Contests: não conheço " + constant);
    return id;
  };
  const move = (constant: string): string => moveName.get(moveIds.get(constant)!) ?? "";

  const rules = await area.text("src/data/contest_moves.h");
  const tables = await area.text("src/data/contest_text_tables.h");
  const labels = (name: string) => [...parseDesignatedArray(tables, name).values()].map((label) => label.trim());
  // CONTEST_STRING_*: a ordem do enum é a de sAppealResultTexts
  const strings = [...(await area.text("include/contest.h")).matchAll(/^\s+CONTEST_STRING_(\w+),/gm)].map((match) => match[1]!);
  const effects = [...parseDesignatedArray(rules, "gContestEffects").values()].map((value) => {
    const fields = parseStruct(value);
    return { type: number(fields.effectType), appeal: number(fields.appeal), jam: number(fields.jam) };
  });
  const descriptions = labels("gContestEffectDescriptionPointers");
  const moves: Record<string, { id: number; effect: number; category: number; starter: number; combos: number[] }> = {};
  for (const [key, value] of parseDesignatedArray(rules, "gContestMoves")) {
    const id = moveIds.get(key);
    const name = id && moveName.get(id);
    if (!id || !name) continue;
    const fields = parseStruct(value);
    moves[name] = { id, effect: number(fields.effect), category: number(fields.contestCategory), starter: number(fields.comboStarterId), combos: parseList(fields.comboMoves ?? "{}").map(number).filter(Boolean) };
  }

  const people = (await area.text("src/data/contest_opponents.h")).replace(/\\\r?\n/g, " ");
  // CONTEST_AI_COMMON: dos 32 scripts da IA só os 7 primeiros fazem alguma coisa, e todo oponente usa os 7
  const aiFlags = parseDefines(people, parseDefines((await area.text("include/constants/contest.h")).replace(/\\\r?\n/g, " ")));
  const filters = parseDesignatedArray(people, "gPostgameContestOpponentFilter");
  const opponents = [...parseDesignatedArray(people, "gContestOpponents")].map(([key, value]) => {
    const fields = parseStruct(value);
    if ((evaluate(fields.aiFlags!, aiFlags)! & 0x7f) !== 0x7f) throw new Error("Contests: " + key + " não usa todos os scripts da IA");
    return {
      species: species(fields.species!),
      name: cText(fields.nickname),
      trainer: cText(fields.trainerName),
      gfx: fields.trainerGfxId!,
      rank: number(fields.whichRank),
      pools: POOLS.flatMap((pool, category) => (fields[pool] === "TRUE" ? [category] : [])),
      moves: parseList(fields.moves!).map(move),
      condition: CONDITIONS.map((name) => number(fields[name])),
      sheen: number(fields.sheen),
      // CONTEST_FILTER_NO_POSTGAME e CONTEST_FILTER_ONLY_POSTGAME
      ...(/NO_POSTGAME/.test(filters.get(key)!) ? { postgame: false } : /ONLY_POSTGAME/.test(filters.get(key)!) ? { postgame: true } : {}),
    };
  });
  const winners = [...parseDesignatedArray(people, "gDefaultContestWinners").values()].map((value) => {
    const fields = parseStruct(value);
    return { species: species(fields.species!), name: cText(fields.monName), trainer: cText(fields.trainerName), category: number(fields.contestCategory), rank: number(fields.contestRank) };
  });
  if (effects.length !== 48 || descriptions.length !== 48 || Object.keys(moves).length !== 354 || opponents.length !== 96) throw new Error("Contests: " + [effects.length, descriptions.length, Object.keys(moves).length, opponents.length].join(", "));

  const ai = parseAi(await area.text("data/contest_ai_scripts.s"), defines);
  const data = {
    effects: effects.map((effect, index) => ({ ...effect, text: descriptions[index]! })),
    results: Object.fromEntries(labels("sAppealResultTexts").map((label, index) => [strings[index]!, label])),
    rounds: parseList("{" + arrayBody(tables, "sRoundResultTexts") + "}").slice(0, 6),
    ai: { ...ai, scripts: ai.scripts.slice(0, 7) },
    winners,
    opponents,
    moves,
  };
  await writeFileAtomic(path.join(paths.generatedData, "hoenn", "contests.json"), JSON.stringify(data) + "\n");
  console.log("Hoenn/contests: " + opponents.length + " oponentes, " + data.ai.code.length + " comandos da IA");
}

/** Os Contests de Lilycove (contest.c, contest_util.c e contest_painting.c). */
export async function scrapeHoennContests(): Promise<void> {
  const area = await HoennArea.open("contest");
  await scrapeContestRules(area);
  await scrapeContestArt(area);
}
