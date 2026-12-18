import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { DecompSource } from "../decomp/source.js";
import type { HelpSystemData, HelpTopic } from "../../../src/modules/help/data.js";

/** data/text/help_system.inc: rótulo -> texto (sem o $ do fim; \n, \l e \p continuam). */
export function parseHelpTexts(source: string): Record<string, string> {
  const texts: Record<string, string> = {};
  let label: string | undefined;
  for (const line of source.split(/\r?\n/)) {
    const head = /^(\w+)::/.exec(line);
    if (head) {
      label = head[1]!;
      texts[label] = "";
      continue;
    }
    const body = /^\s*\.string "(.*)"\s*$/.exec(line);
    if (body && label) texts[label] += body[1]!;
  }
  for (const key of Object.keys(texts)) texts[key] = texts[key]!.replace(/\$$/, "");
  return texts;
}

/** O corpo de `nome[...] = { ... };` do C, sem os comentários. */
function cBody(source: string, name: string): string {
  const start = source.search(new RegExp("\\b" + name + "(\\s*\\[[^\\]]*\\])+\\s*=\\s*\\{"));
  if (start < 0) throw new Error("Ajuda: não achei " + name);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i).replace(/\/\/[^\n]*/g, "");
  }
  throw new Error("Ajuda: " + name + " sem fim");
}

/** `[CHAVE] = Valor` de um array de ponteiros. */
function cIndexed(source: string, name: string): Record<string, string> {
  return Object.fromEntries([...cBody(source, name).matchAll(/\[(\w+)\]\s*=\s*(\w+)/g)].map((match) => [match[1]!, match[2]!]));
}

/** Os identificadores de um enum que começa em `primeiro = 1`, na ordem. */
function cEnum(source: string, first: string): string[] {
  const start = source.indexOf(first + " = 1");
  if (start < 0) throw new Error("Ajuda: não achei o enum de " + first);
  const body = source.slice(start, source.indexOf("}", start)).replace(/\/\/[^\n]*/g, "");
  return [...body.matchAll(/\b([A-Z][A-Z0-9_]+)\b(?:\s*=\s*\d+)?\s*,?/g)].map((match) => match[1]!);
}

/** Uma lista `static const u8 sX[] = { HELP_..., HELP_END };` (HELP_TYPE_MATCHUPS = 1 a 35). */
function cList(source: string, name: string): (string | number)[] {
  const out: (string | number)[] = [];
  for (const token of cBody(source, name).split(",").map((part) => part.trim()).filter(Boolean)) {
    if (token === "HELP_END") break;
    if (token === "HELP_TYPE_MATCHUPS") for (let i = 1; i <= 35; i++) out.push(i);
    else out.push(token);
  }
  return out;
}

const TOPICS = ["whatToDo", "howTo", "terms", "about", "types"] as const;

/**
 * O sistema de AJUDA do FireRed (src/help_system.c, data/text/help_system.inc): os tópicos de cada contexto
 * (sHelpSystemSubmenuItemLists e sHelpSystemContextTopicFlags), as perguntas e respostas de cada item, os termos básicos
 * (sTerms_Basic) e os mapas que escolhem o contexto (sMartMaps, sGymMaps, sDungeonMaps, sSaveLocationPokeCenterList).
 */
export async function scrapeHelpSystem(): Promise<HelpSystemData> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const texts = parseHelpTexts(await source.read("data/text/help_system.inc"));
  const code = await source.read("src/help_system.c");
  const used = new Set<string>();
  const text = (label: string | undefined): string => {
    if (!label || texts[label] === undefined) throw new Error("Ajuda: texto " + label + " não existe");
    used.add(label);
    return label;
  };
  const families: Record<(typeof TOPICS)[number], { first: string | null; title: string; body: string }> = {
    whatToDo: { first: "HELP_PLAYING_FOR_FIRST_TIME", title: "sHelpSystemSpecializedQuestionTextPtrs", body: "sHelpSystemSpecializedAnswerTextPtrs" },
    howTo: { first: "HELP_USING_POKEDEX", title: "sHelpSystemMenuTopicTextPtrs", body: "sHelpSystemHowToUseMenuTextPtrs" },
    terms: { first: "HELP_TERM_HP", title: "sHelpSystemTermTextPtrs", body: "sHelpSystemTermDefinitionsTextPtrs" },
    about: { first: "HELP_THE_HELP_SYSTEM", title: "sHelpSystemGeneralTopicTextPtrs", body: "sHelpSystemGeneralTopicDescriptionTextPtrs" },
    types: { first: null, title: "sHelpSystemTypeMatchupTextPtrs", body: "sHelpSystemTypeMatchupDescriptionTextPtrs" },
  };
  const items = {} as HelpSystemData["items"];
  for (const topic of TOPICS) {
    const family = families[topic];
    const titles = cIndexed(code, family.title);
    const bodies = cIndexed(code, family.body);
    const ids = family.first ? cEnum(code, family.first) : Array.from({ length: 35 }, (_, i) => String(i + 1));
    items[topic] = Object.fromEntries(ids.map((id) => [id, { title: text(titles[id]), body: text(bodies[id]) }]));
  }
  const topicNames = cIndexed(code, "sHelpSystemTopicPtrs");
  const topicDescs = cIndexed(code, "sHelpSystemTopicMouseoverDescriptionPtrs");
  const ORDER = ["TOPIC_WHAT_TO_DO", "TOPIC_HOW_TO_DO", "TOPIC_TERMS", "TOPIC_ABOUT_GAME", "TOPIC_TYPE_MATCHUP"];
  const topics = Object.fromEntries(TOPICS.map((topic, i) => [topic, { title: text(topicNames[ORDER[i]!]), description: text(topicDescs[ORDER[i]!]) }])) as Record<HelpTopic, { title: string; description: string }>;

  // a tabela [HELPCONTEXT_COUNT][5] escrita em linhas com o nome do contexto no comentário
  const listsBody = code.slice(code.indexOf("sHelpSystemSubmenuItemLists"), code.indexOf("};", code.indexOf("sHelpSystemSubmenuItemLists")));
  const flagsBody = cBody(code, "sHelpSystemContextTopicFlags");
  const contexts: HelpSystemData["contexts"] = {};
  for (const line of listsBody.split("\n")) {
    const match = /^\s*(\w+),\s*(\w+),\s*(\w+),\s*(\w+),\s*(\w+),?\s*\/\/\s*(HELPCONTEXT_\w+)/.exec(line);
    if (!match) continue;
    const id = match[6]!;
    const flags = new RegExp("\\[" + id + "\\]\\s*=\\s*CONTEXT_TOPIC_FLAGS\\(([^)]*)\\)").exec(flagsBody);
    // CONTEXT_TOPIC_FLAGS(whatToDo, howToDo, terms, aboutGame, typeMatchup, exit)
    const on = flags ? flags[1]!.split(",").map((part) => part.trim() === "TRUE") : [];
    const lists = Object.fromEntries(TOPICS.map((topic, i) => [topic, on[i] && match[i + 1] !== "NULL" ? cList(code, match[i + 1]!).map(String) : null]));
    contexts[id] = lists as HelpSystemData["contexts"][string];
  }

  // os mapas: os de sDungeonMaps são o primeiro e os n seguintes do mesmo grupo (MAP_NUM + j)
  const groups = JSON.parse(await source.read("data/maps/map_groups.json")) as Record<string, string[]> & { group_order: string[] };
  const ids = new Map<string, { group: string; index: number }>();
  const names = new Map<string, string>();
  for (const group of groups.group_order) {
    for (const [index, name] of (groups[group] ?? []).entries()) {
      const id = (JSON.parse(await source.read("data/maps/" + name + "/map.json")) as { id: string }).id;
      ids.set(id, { group, index });
      names.set(group + ":" + index, id);
    }
  }
  const mapList = (body: string) => [...body.matchAll(/\b(MAP_\w+)\b/g)].map((match) => match[1]!).filter((id) => id !== "MAP_UNDEFINED");
  const dungeon: string[] = [];
  for (const match of cBody(code, "sDungeonMaps").matchAll(/MAP_GROUP\((MAP_\w+)\)[^,]*,[^,]*,\s*(\d+)/g)) {
    const at = ids.get(match[1]!);
    if (!at) throw new Error("Ajuda: mapa " + match[1]);
    for (let j = 0; j < Number(match[2]); j++) {
      const id = names.get(at.group + ":" + (at.index + j));
      if (id) dungeon.push(id);
    }
  }
  const location = await source.read("src/save_location.c");
  const data: HelpSystemData = {
    topics,
    greeting: text("Help_Text_Greetings"),
    items,
    contexts,
    basicTerms: cList(code, "sTerms_Basic").map(String),
    maps: { mart: mapList(cBody(code, "sMartMaps")), gym: mapList(cBody(code, "sGymMaps")), dungeon, pokeCenter: mapList(cBody(location, "sSaveLocationPokeCenterList")) },
    texts: Object.fromEntries([...used].sort().map((label) => [label, texts[label]!])),
  };
  await writeFileAtomic(path.join(paths.generatedData, "help-system.json"), JSON.stringify(data, null, 2) + "\n");
  console.log("Ajuda: " + Object.keys(contexts).length + " contextos, " + used.size + " textos -> data/generated/help-system.json");
  return data;
}
