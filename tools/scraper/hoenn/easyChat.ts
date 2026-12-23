import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { HoennArea } from "./kit.js";

/** Os grupos de palavras do Easy Chat, fora os de Pokémon e de golpes (que saem dos dados do jogo). */
const GROUPS = ["trainer", "status", "battle", "greetings", "people", "voices", "speech", "endings", "feelings", "conditions", "actions", "lifestyle", "hobbies", "time", "misc", "adjectives", "events", "trendy_saying"];

/** O vocabulário do Easy Chat (src/data/easy_chat), cada grupo na ordem do índice das palavras. */
export async function scrapeHoennEasyChat(): Promise<void> {
  const area = await HoennArea.open("easy-chat");
  const groups: Record<string, string[]> = {};
  const texts: Record<string, string> = {};
  for (const group of GROUPS) {
    const source = await area.text("src/data/easy_chat/easy_chat_group_" + group + ".h");
    const words = [...source.matchAll(/\.text = (gEasyChatWord_\w+)/g)].map((match) => match[1]!);
    for (const [, name, text] of source.matchAll(/const u8 (gEasyChatWord_\w+)\[\] = _\("([^"]*)"\)/g)) if (words.includes(name!)) texts[name!] = text!.replace("{PK}RS", "PKRS").replace("{POKEBLOCK}", "POKéBLOCK");
    if (words.some((name) => texts[name] === undefined)) throw new Error("Palavra do Easy Chat sem texto em " + group);
    groups[group.toUpperCase()] = words;
  }
  await writeFileAtomic(path.join(paths.generatedData, "hoenn", "easy-chat.json"), JSON.stringify({ groups, texts }) + "\n");
  console.log("Hoenn/easy-chat: " + Object.keys(texts).length + " palavras em " + GROUPS.length + " grupos");
}
