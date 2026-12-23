import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../../shared/paths.js";
import type { ScriptHost } from "../script.js";
import { random16 } from "./random.js";

/** O vocabulário do Easy Chat (tools/scraper/hoenn/easyChat.ts): o jogador escreve o que quiser, e daqui saem as palavras que o jogo sorteia. */

interface EasyChatFile {
  groups: Record<string, string[]>;
  texts: Record<string, string>;
}

export type WordGroup = "TRAINER" | "STATUS" | "BATTLE" | "GREETINGS" | "PEOPLE" | "VOICES" | "SPEECH" | "ENDINGS" | "FEELINGS" | "CONDITIONS" | "ACTIONS" | "LIFESTYLE" | "HOBBIES" | "TIME" | "MISC" | "ADJECTIVES" | "EVENTS" | "TRENDY_SAYING";

const file = path.join(paths.generatedData, "hoenn", "easy-chat.json");
const data: EasyChatFile = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as EasyChatFile) : { groups: {}, texts: {} };

/** As palavras entram em world.texts com o resto dos textos de Hoenn. */
export function addVocabulary(texts: Record<string, string>, translated: Record<string, { pt?: string }>): void {
  for (const [label, en] of Object.entries(data.texts)) texts[label] = translated[label]?.pt ?? en;
}

export const wordsIn = (group: WordGroup): readonly string[] => data.groups[group] ?? [];
export const wordText = ({ world }: Pick<ScriptHost, "world">, label: string): string => world.texts[label] ?? "";

/** GetRandomEasyChatWordFromGroup */
export function randomWord(host: Pick<ScriptHost, "world" | "rng">, group: WordGroup): string {
  const words = wordsIn(group);
  return words.length ? wordText(host, words[random16(host) % words.length]!) : "";
}

/** EC_INDEX da palavra, se ela é do vocabulário; para as que o jogador inventou, a soma das letras. */
export function wordIndex({ world }: Pick<ScriptHost, "world">, word: string): number {
  const wanted = word.trim().toUpperCase();
  for (const words of Object.values(data.groups)) {
    const index = words.findIndex((label) => world.texts[label]?.toUpperCase() === wanted);
    if (index >= 0) return index;
  }
  return [...wanted].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0);
}
