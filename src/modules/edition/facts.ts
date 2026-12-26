import { EDITIONS, editionsOf, type EditionId } from "../../domain/games.js";
import { withEdition } from "../campaign/edition.js";
import { editionDetails } from "../campaign/editionDetails.js";
import { EDITION_TRADES, tradeNamed } from "../campaign/ingameTrades.js";
import { editionChoices } from "../campaign/script.js";
import { loadWorld, mapLabel, type World } from "../campaign/world.js";
import { isPostGame } from "../region/postGame.js";

/** O que a versão tem de diferente, lido dos dados do jogo: é o que o menu e o site mostram para a pessoa escolher. */
export interface EditionFacts {
  id: EditionId;
  /** selvagens daqui que faltam em alguma das outras versões da região */
  only: EditionMon[];
  /** selvagens das outras versões que aqui não aparecem */
  missing: EditionMon[];
  prizes: { species: string; coins: number }[];
  trades: { wanted: string; given: string; place: string }[];
  /** Hoenn: a equipe vilã e o lendário da história, e quem vaga pelas rotas depois da Liga (no Emerald, um dos dois, à escolha) */
  story?: { teams: ("aqua" | "magma")[]; legend: string; roamers: string[] };
}

export interface EditionMon {
  /** a constante do jogo (SPECIES_*) */
  species: string;
  /** os lugares, sem repetir, na ordem do jogo: os da história e, depois, os do pós-game */
  places: string[];
  /** só dá para pegar depois da Liga */
  postGame?: true;
}

/** Onde estão os NPCs das trocas que mudam. */
const TRADE_PLACES: Record<string, string> = {
  INGAME_TRADE_NIDORAN: "Route 5 (túnel)",
  INGAME_TRADE_NIDORINOA: "Route 11",
  INGAME_TRADE_LICKITUNG: "Route 18",
  INGAME_TRADE_SEEDOT: "Rustboro City",
  INGAME_TRADE_PLUSLE: "Fortree City",
  INGAME_TRADE_HORSEA: "Pacifidlog Town",
};

function storyOf(id: EditionId): NonNullable<EditionFacts["story"]> {
  const details = editionDetails(id);
  return details ? { teams: [details.team], legend: details.legend, roamers: [details.roamer] } : { teams: ["aqua", "magma"], legend: "SPECIES_RAYQUAZA", roamers: ["SPECIES_LATIAS", "SPECIES_LATIOS"] };
}

type Places = Map<string, Omit<EditionMon, "species">>;

function placesOf(world: World): Places {
  const found: Places = new Map();
  const maps = Object.values(world.maps).map((map) => ({ map, later: isPostGame(map.id, world.region) }));
  for (const { map, later } of [...maps.filter((entry) => !entry.later), ...maps.filter((entry) => entry.later)]) {
    for (const table of Object.values(map.encounters ?? {})) {
      for (const { species } of (table as { mons: { species: string }[] } | undefined)?.mons ?? []) {
        const mon = found.get(species) ?? { places: [], ...(later ? { postGame: true as const } : {}) };
        // os andares de um lugar contam uma vez só
        const place = mapLabel(map.id).replace(/ (B?\d+F|\(.*\)|\d+º andar)$/, "");
        if (!mon.places.includes(place)) mon.places.push(place);
        found.set(species, mon);
      }
    }
  }
  return found;
}

/** Primeiro os da história, depois os que só aparecem no pós-game. */
const storyFirst = (mons: [string, Omit<EditionMon, "species">][]): EditionMon[] => mons.map(([species, mon]) => ({ species, ...mon })).sort((a, b) => Number(a.postGame ?? false) - Number(b.postGame ?? false));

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
    only: storyFirst(only),
    missing: storyFirst([...missing]),
    prizes: region === "kanto" ? prizesOf(id) : [],
    trades: Object.keys(EDITION_TRADES[region === "kanto" ? "leafgreen" : "ruby"]!).flatMap((name) => ((trade) => (trade ? [{ wanted: trade.wanted, given: trade.given, place: TRADE_PLACES[name]! }] : []))(tradeNamed(name, id))),
    ...(region === "hoenn" ? { story: storyOf(id) } : {}),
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
