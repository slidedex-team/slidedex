import { EDITIONS, editionsOf, type EditionId } from "../../domain/games.js";
import { withEdition } from "../campaign/edition.js";
import { EDITION_TRADES, tradeNamed } from "../campaign/ingameTrades.js";
import { editionChoices } from "../campaign/script.js";
import { loadWorld, mapLabel, type World } from "../campaign/world.js";

/** O que a versão tem de diferente, lido dos dados do jogo: é o que o menu e o site mostram para a pessoa escolher. */
export interface EditionFacts {
  id: EditionId;
  /** selvagens daqui que faltam em alguma das outras versões da região */
  only: EditionMon[];
  /** selvagens das outras versões que aqui não aparecem */
  missing: EditionMon[];
  prizes: { species: string; coins: number }[];
  trades: { wanted: string; given: string; place: string }[];
}

export interface EditionMon {
  /** a constante do jogo (SPECIES_*) */
  species: string;
  /** os lugares, sem repetir, na ordem do jogo */
  places: string[];
}

/** Onde estão os NPCs das trocas que mudam. */
const TRADE_PLACES: Record<string, string> = {
  INGAME_TRADE_NIDORAN: "Route 5 (túnel)",
  INGAME_TRADE_NIDORINOA: "Route 11",
  INGAME_TRADE_LICKITUNG: "Route 18",
};

function placesOf(world: World): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const map of Object.values(world.maps)) {
    for (const table of Object.values(map.encounters ?? {})) {
      for (const { species } of (table as { mons: { species: string }[] } | undefined)?.mons ?? []) {
        const places = found.get(species) ?? [];
        // os andares de um lugar contam uma vez só
        const place = mapLabel(map.id).replace(/ (B?\d+F|\(.*\)|\d+º andar)$/, "");
        if (!places.includes(place)) places.push(place);
        found.set(species, places);
      }
    }
  }
  return found;
}

const cache = new Map<EditionId, EditionFacts>();

export function editionFacts(id: EditionId): EditionFacts {
  const known = cache.get(id);
  if (known) return known;
  const { region } = EDITIONS[id];
  const world = loadWorld(region);
  const here = placesOf(withEdition(world, id));
  const others = editionsOf(region).filter((other) => other !== id).map((other) => placesOf(withEdition(world, other)));
  const only = [...here].filter(([species]) => others.some((places) => !places.has(species)));
  const missing = new Map(others.flatMap((places) => [...places]).filter(([species]) => !here.has(species)));
  const facts: EditionFacts = {
    id,
    only: only.map(([species, places]) => ({ species, places })),
    missing: [...missing].map(([species, places]) => ({ species, places })),
    prizes: region === "kanto" ? prizesOf(id) : [],
    trades: region === "kanto" ? Object.keys(EDITION_TRADES.leafgreen!).flatMap((name) => ((trade) => (trade ? [{ wanted: trade.wanted, given: trade.given, place: TRADE_PLACES[name]! }] : []))(tradeNamed(name, id))) : [],
  };
  cache.set(id, facts);
  return facts;
}

/** Os Pokémon do Game Corner, como o menu do balcão mostra: "Abra (180 fichas)". */
const prizesOf = (id: EditionId): EditionFacts["prizes"] =>
  editionChoices("MULTICHOICE_GAME_CORNER_POKEMON_PRIZES", id).flatMap((option) => {
    const match = /^(.+) \(([\d.]+) fichas\)$/.exec(option);
    return match ? [{ species: "SPECIES_" + match[1]!.toUpperCase(), coins: Number(match[2]!.replace(/\./g, "")) }] : [];
  });
