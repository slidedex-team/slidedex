import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { HoennArea } from "./kit.js";

/** O corpo entre chaves de "const ... name[] = { ... };" */
function body(source: string, name: string): string {
  const start = source.search(new RegExp("\\b" + name + "(?:\\[[^\\]]*\\])*\\s*=\\s*\\{"));
  const end = source.indexOf("\n};", start);
  if (start < 0 || end < 0) throw new Error("Tabela do Match Call não encontrada: " + name);
  return source.slice(source.indexOf("{", start) + 1, end);
}

const field = (source: string, name: string): string | undefined => new RegExp("\\." + name + "\\s*=\\s*&?([\\w-]+)").exec(source)?.[1];

/** ALWAYS_AVAILABLE e NO_FLAG_TO_SET */
const flag = (name: string | undefined): string | undefined => (!name || /^(0xFFFF|ALWAYS_AVAILABLE|NO_FLAG_TO_SET)$/i.test(name) ? undefined : name);

/** As tabelas que escolhem cada fala: a de baixo é o assunto (TEXT_ID) e a posição, o número da mensagem. */
const TOPICS = {
  wild: "sMatchCallWildBattleTexts",
  negative: "sMatchCallNegativeBattleTexts",
  positive: "sMatchCallPositiveBattleTexts",
  same: "sMatchCallSameRouteBattleRequestTexts",
  different: "sMatchCallDifferentRouteBattleRequestTexts",
  personal: "sMatchCallPersonalizedTexts",
  streak: "sMatchCallBattleFrontierStreakTexts",
  record: "sMatchCallBattleFrontierRecordStreakTexts",
  dome: "sMatchCallBattleDomeTexts",
  pike: "sMatchCallBattlePikeTexts",
  pyramid: "sMatchCallBattlePyramidTexts",
};

const CHECK = ["Strategy", "Pokemon", "Intro1", "Intro2"];

/**
 * O Match Call (src/match_call.c, src/pokenav_match_call_data.c) e as revanches (gRematchTable, src/battle_setup.c): quem
 * liga, o que diz, a página VER DADOS e as equipes de cada revanche.
 */
export async function scrapeHoennMatchCall(): Promise<void> {
  const area = await HoennArea.open("match-call");
  const [setup, calls, data, pages, strings] = await Promise.all(["src/battle_setup.c", "src/match_call.c", "src/pokenav_match_call_data.c", "src/data/text/match_call_messages.h", "src/strings.c"].map((file) => area.text(file)));

  const rematches = [...body(setup!, "gRematchTable").matchAll(/\[(REMATCH_\w+)\] = REMATCH\(([^)]*)\)/g)].map(([, id, args]) => {
    const names = args!.split(",").map((name) => name.trim());
    return { id: id!, trainers: names.slice(0, 5), map: names[5]! };
  });

  const groups = Object.fromEntries([...calls!.matchAll(/#define (STRS_\w+)\s*\{([^}]*)\}/g)].map(([, name, list]) => [name!, list!]));
  const vars = (list: string) => list.split(",").map((name) => name.trim()).filter((name) => name.startsWith("STR_") && name !== "STR_NONE").map((name) => name.slice("STR_".length).toLowerCase().replaceAll("_", "-"));
  const topics = Object.fromEntries(
    Object.entries(TOPICS).map(([topic, table]) => [
      topic,
      [...body(calls!, table).matchAll(/\.text = (\w+),\s*\.stringVarFuncIds = (?:(STRS_\w+)|\{([^}]*)\})/g)].map(([, text, group, list]) => ({ text: text!, vars: vars(list ?? groups[group!]!) })),
    ]),
  );
  const callers = body(calls!, "sMatchCallTrainers").split(/\n    \},?/).flatMap((entry) => {
    const trainer = field(entry, "trainerId");
    if (!trainer) return [];
    const battle = /battleTopicTextIds = (?:BATTLE_TEXT_IDS\((\d+)\)|\{([^}]*)\})/.exec(entry)!;
    const last = (name: string) => Number(new RegExp("\\." + name + " = TEXT_ID\\(\\w+, (\\d+)\\)").exec(entry)![1]);
    if (!/generalTextId = TEXT_ID\(GEN_TOPIC_PERSONAL/.test(entry)) throw new Error("Fala geral de outro assunto: " + trainer);
    return [{
      trainer,
      battle: battle[1] ? [Number(battle[1]), Number(battle[1]), Number(battle[1])] : [...battle[2]!.matchAll(/TEXT_ID\(\w+, (\d+)\)/g)].map((match) => Number(match[1])),
      personal: last("generalTextId"),
      streak: Number(field(entry, "battleFrontierRecordStreakTextIndex")),
      same: last("sameRouteMatchCallTextId"),
      different: last("differentRouteMatchCallTextId"),
    }];
  });
  // o match_call.c usa a posição de uma tabela na outra
  callers.forEach(({ trainer }, index) => {
    if (rematches[index]?.trainers[0] !== trainer) throw new Error("sMatchCallTrainers fora da ordem de gRematchTable: " + trainer);
  });

  const specials = [...body(data!, "sMatchCallHeaders").matchAll(/\[MC_HEADER_(\w+)\]\s*=\s*\{\.\w+\s*=\s*&(\w+)\}/g)].map(([, id, header]) => {
    const entry = body(data!, header!);
    const type = field(entry, "type")!;
    const texts = field(entry, "textData");
    const places = field(entry, "locationData");
    const section = field(entry, "mapSec");
    const named = field(entry, "name");
    return {
      id: id!,
      type: type === "0" ? "npc" : type.slice("MC_TYPE_".length).toLowerCase(),
      section: section?.startsWith("MAPSEC_") && section !== "MAPSEC_NONE" ? section : undefined,
      flag: flag(field(entry, "flag")),
      gender: field(entry, "playerGender")?.toLowerCase(),
      rematch: field(entry, "rematchTableIdx"),
      desc: field(entry, "desc")!,
      name: named === "NULL" ? undefined : named,
      texts: texts && [...body(data!, texts).matchAll(/\{\s*(MatchCall_\w+),\s*(\w+),\s*(\w+)\s*\}/g)].map(([, text, when, set]) => ({ text: text!, when: flag(when), set: flag(set) })),
      places: places && [...body(data!, places).matchAll(/\{\s*(\w+),\s*(MAPSEC_\w+)\s*\}/g)].map(([, until, at]) => ({ flag: flag(until), section: at === "MAPSEC_NONE" ? undefined : at })),
    };
  });

  const texts: Record<string, string> = {};
  const define = (source: string) => {
    for (const [, name, text] of source.matchAll(/const u8 (gText_\w+)\[\] = _\("([^"]*)"\)/g)) if (/MatchCall/.test(name!)) texts[name!] = text!.replaceAll("{POKEBLOCK}", "POKéBLOCK").replaceAll("{PKMN}", "POKéMON");
  };
  define(pages!);
  define(strings!);
  const flavor = (name: string, suffix = "") => CHECK.map((part) => "gText_MatchCall" + name + "_" + part + (part.startsWith("Intro") ? suffix : ""));
  const check: Record<string, { flag?: string; texts: string[] }[]> = {};
  for (const [, id, name] of body(pages!, "gMatchCallFlavorTexts").matchAll(/\[(REMATCH_\w+)\] = MCFLAVOR\((\w+)\)/g)) check[id!] = [{ texts: flavor(name!) }];
  check.STEVEN = [{ texts: flavor("Steven", "_BeforeMeteorFallsBattle") }, { flag: "FLAG_DEFEATED_MOSSDEEP_GYM", texts: flavor("Steven", "_AfterMeteorFallsBattle") }];
  check.BRENDAN = [{ texts: flavor("Brendan") }];
  check.MAY = [{ texts: flavor("May") }];
  for (const label of Object.values(check).flatMap((entries) => entries.flatMap((entry) => entry.texts))) if (texts[label] === undefined) throw new Error("Texto do Match Call sem definição: " + label);

  if (rematches.length !== 78 || specials.length !== 21 || callers.length !== 64) throw new Error("Tabelas do Match Call incompletas: " + [rematches.length, specials.length, callers.length].join(", "));
  await writeFileAtomic(path.join(paths.generatedData, "hoenn", "match-call.json"), JSON.stringify({ rematches, callers, topics, specials, check, texts }) + "\n");
  console.log("Hoenn/match-call: " + rematches.length + " revanches, " + callers.length + " treinadores que ligam, " + specials.length + " contatos especiais e " + Object.keys(texts).length + " textos");
}
