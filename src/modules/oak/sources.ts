import { BOT_HELP } from "../help/bot.js";
import { storyStep } from "../guide/rules.js";
import type { KnowledgeEntry } from "./knowledge.js";

/** O tópico "Como o bot funciona" da Ajuda do jogo, com o prefixo dos comandos. */
export function botHelpEntries(prefix = "."): KnowledgeEntry[] {
  return BOT_HELP.map((item) => ({ source: "ajuda-do-jogo", title: "Ajuda do jogo > " + item.title, text: item.body.split("{P}").join(prefix).replace(/\n/g, " ") }));
}

/** As flags da história na ordem do jogo: cada passo do .agora vira um trecho. */
const STORY_FLAGS = [
  "FLAG_SYS_POKEMON_GET",
  "FLAG_SYS_POKEDEX_GET",
  "FLAG_BADGE01_GET",
  "FLAG_BADGE02_GET",
  "FLAG_GOT_SS_TICKET",
  "FLAG_GOT_HM01",
  "FLAG_BADGE03_GET",
  "FLAG_BADGE04_GET",
  "FLAG_RESCUED_MR_FUJI",
  "FLAG_BADGE05_GET",
  "FLAG_BADGE06_GET",
  "FLAG_BADGE07_GET",
  "FLAG_BADGE08_GET",
  "FLAG_SYS_GAME_CLEAR",
];

/** O caminho da história (o mesmo do .agora), um passo por trecho. */
export function storyEntries(): KnowledgeEntry[] {
  const seen = new Set<string>();
  const entries: KnowledgeEntry[] = [];
  for (let count = 0; count <= STORY_FLAGS.length; count++) {
    const step = storyStep(new Set(STORY_FLAGS.slice(0, count)));
    if (seen.has(step.title)) continue;
    seen.add(step.title);
    entries.push({ source: "historia", title: "Próximo passo da história > " + step.title, text: step.title + ": " + step.text });
  }
  return entries;
}
