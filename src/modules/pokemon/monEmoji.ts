import type { Container } from "../../core/container.js";

const SPECIES_BY_NAME = new WeakMap<object, Map<string, number>>();
/** Um emoji do servidor (<:nome:id>) logo antes do nome. */
const EMOJI_BEFORE = /<a?:\w+:\d+> $/;

function speciesByName(container: Container): Map<string, number> {
  const data = container.gameData as Container["gameData"] | undefined;
  let names = data ? SPECIES_BY_NAME.get(data) : undefined;
  if (!names) {
    names = new Map((data?.allSpecies ?? []).map((species) => [species.displayName, species.dex]));
    if (data) SPECIES_BY_NAME.set(data, names);
  }
  return names;
}

/** A espécie de um nome em campo ("Pidgey inimigo", "Pikachu de Ash", um apelido conhecido). */
export function speciesOfName(container: Container, name: string, known: Record<string, number> = {}): number | undefined {
  const base = name.replace(/ (inimigo|selvagem)$/, "").replace(/ de .+$/, "");
  return known[name] ?? known[base] ?? speciesByName(container).get(base);
}

/** Todo nome de Pokémon em negrito ganha o emoji dele na frente ("<:pikachu:…> **Pikachu**"), sem repetir um que já está lá. */
export function withMonEmojis(container: Container, line: string, known: Record<string, number> = {}): string {
  return line.replace(/\*\*([^*\n]+?)\*\*/g, (whole, name: string, offset: number) => {
    if (EMOJI_BEFORE.test(line.slice(0, offset))) return whole;
    const species = speciesOfName(container, name, known);
    const emoji = species ? (container.emojis?.pokemon(species) ?? "") : "";
    return emoji ? emoji + " " + whole : whole;
  });
}

/** O nome em negrito com o emoji da espécie. */
export function monMention(container: Container, species: number, name: string): string {
  const emoji = container.emojis?.pokemon(species) ?? "";
  return (emoji ? emoji + " " : "") + "**" + name + "**";
}
