import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../shared/paths.js";

/** Os tópicos do menu principal da AJUDA (enum HelpSystemTopics, sem o EXIT: a saída é o botão Fechar). */
export const HELP_TOPICS = ["whatToDo", "howTo", "terms", "about", "types"] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number];

/** data/generated/help-system.json (tools/scraper/help/scrapeHelpSystem.ts): o help_system.c em JSON. */
export interface HelpSystemData {
  /** sHelpSystemTopicPtrs e sHelpSystemTopicMouseoverDescriptionPtrs: rótulos dos textos. */
  topics: Record<HelpTopic, { title: string; description: string }>;
  /** Help_Text_Greetings: a primeira vez que a AJUDA abre (FLAG_SYS_SAW_HELP_SYSTEM_INTRO). */
  greeting: string;
  /** Cada item de cada tópico (HELP_PLAYING_FOR_FIRST_TIME, HELP_USING_POKEDEX, HELP_TERM_HP...; tabela de tipos: 1 a 35). */
  items: Record<HelpTopic, Record<string, { title: string; body: string }>>;
  /** sHelpSystemSubmenuItemLists com sHelpSystemContextTopicFlags: os itens de cada tópico em cada HELPCONTEXT (null = sem o tópico). */
  contexts: Record<string, Record<HelpTopic, string[] | null>>;
  /** sTerms_Basic: os termos que entram em todo "Termos" depois de vencer o Brock. */
  basicTerms: string[];
  /** sMartMaps, sGymMaps, sDungeonMaps e sSaveLocationPokeCenterList (save_location.c). */
  maps: { mart: string[]; gym: string[]; dungeon: string[]; pokeCenter: string[] };
  /** Rótulo -> texto em inglês (data/text/help_system.inc). */
  texts: Record<string, string>;
}

export type HelpTranslations = Record<string, { en: string; pt: string }>;

let cached: { data: HelpSystemData; pt: HelpTranslations } | undefined;

/** O help_system.c com os textos de data/translations/pt-BR/help-system.json (o inglês se faltar). */
export function helpSystem(): { data: HelpSystemData; pt: HelpTranslations } {
  cached ??= {
    data: JSON.parse(readFileSync(path.join(paths.generatedData, "help-system.json"), "utf8")) as HelpSystemData,
    pt: JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "help-system.json"), "utf8")) as HelpTranslations,
  };
  return cached;
}

/** O texto de um rótulo em pt-BR: \n é quebra fixa (no jogo também \l e \p). */
export function helpText(label: string): string {
  const { data, pt } = helpSystem();
  return pt[label]?.pt ?? data.texts[label] ?? label;
}
