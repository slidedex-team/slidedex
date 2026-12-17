import type { Container } from "../../core/container.js";

const NAME_PATTERNS = new WeakMap<object, { regex: RegExp; emojis: Map<string, string> }>();

function apostrophes(name: string): string {
  return name.replace(/’/g, "'");
}

const BADGE_NAMES = ["Boulder Badge", "Cascade Badge", "Thunder Badge", "Rainbow Badge", "Soul Badge", "Marsh Badge", "Volcano Badge", "Earth Badge"];

/** Nomes de Pokémon, itens e insígnias nas falas ficam em negrito com o emoji ao lado ("<:potion:…> **Potion**"). */
export function highlightNames(container: Container, line: string): string {
  const data = container.gameData as Container["gameData"] | undefined;
  if (!data?.allSpecies) return line;
  let pattern = NAME_PATTERNS.get(container);
  if (!pattern) {
    const emojis = new Map<string, string>();
    for (const species of data.allSpecies) emojis.set(apostrophes(species.displayName), container.emojis.pokemon(species.dex));
    for (const item of data.allItems) if (!emojis.has(apostrophes(item.displayName))) emojis.set(apostrophes(item.displayName), container.emojis.item(item.name, ""));
    // as insígnias não são itens: o emoji delas é o do estojo de insígnias (badge_1 a badge_8)
    BADGE_NAMES.forEach((badge, index) => emojis.set(badge, container.emojis.ui?.("badge_" + (index + 1), "🏅") ?? "🏅"));
    const names = [...emojis.keys()].filter((name) => name.length > 2).sort((a, b) => b.length - a.length);
    // os dados escrevem "Oak’s Parcel" e "King’s Rock" com o apóstrofo curvo; os textos do jogo, com o reto
    const escaped = names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/'/g, "['’]"));
    pattern = { regex: new RegExp("(?<![\\p{L}\\p{N}*])(" + escaped.join("|") + ")(?![\\p{L}\\p{N}*])", "gu"), emojis };
    NAME_PATTERNS.set(container, pattern);
  }
  const { regex, emojis } = pattern;
  return line.replace(regex, (name) => {
    const emoji = emojis.get(apostrophes(name));
    return (emoji ? emoji + " " : "") + "**" + name + "**";
  });
}
