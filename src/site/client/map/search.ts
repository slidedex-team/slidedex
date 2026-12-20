/**
 * A busca de lugares do "Ir para": cada palavra digitada tem que começar uma palavra do nome ("mt moon" acha "Mt. Moon",
 * "ilha" não acha "trilha"), os números batem inteiros ("route 1" não traz a Route 10) e as palavras em português
 * valem pelas do jogo ("torre" acha a Pokémon Tower, "ilha" as Sevii Islands, "rota 12" a Route 12).
 */

const ALIASES: Record<string, string> = {
  torre: "tower",
  floresta: "forest",
  ilha: "island",
  ilhas: "islands",
  caverna: "cave",
  rota: "route",
  cidade: "city",
  monte: "mt",
  mansao: "mansion",
  tunel: "tunnel",
  centro: "center",
  ginasio: "gym",
};

const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** As palavras do texto, sem acento nem pontuação, com número separado ("route12" vira "route", "12"). */
export function searchWords(text: string): string[] {
  return fold(text)
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function wordMatches(query: string, word: string): boolean {
  if (/^\d+$/.test(query)) return word === query;
  if (word.startsWith(query)) return true;
  const alias = ALIASES[query];
  return alias !== undefined && word.startsWith(alias);
}

/** O nome bate com a busca: toda palavra digitada começa alguma palavra dele. */
export function searchMatches(label: string, query: string): boolean {
  const wanted = searchWords(query);
  if (!wanted.length) return true;
  const words = searchWords(label);
  return wanted.every((part) => words.some((word) => wordMatches(part, word)));
}

/** Quanto o nome bate (para o Enter ir no melhor): 3 igual, 2 começa igual, 1 só contém, 0 não bate. */
export function searchScore(label: string, query: string): number {
  if (!searchMatches(label, query)) return 0;
  const wanted = searchWords(query).join(" ");
  const words = searchWords(label).join(" ");
  if (words === wanted) return 3;
  if (words.startsWith(wanted)) return 2;
  return 1;
}
