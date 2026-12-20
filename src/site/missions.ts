import { dayKey, weekKey } from "../modules/chat/rules.js";
import { dailyMissions, type MissionKind } from "../modules/missions/rules.js";
import type { SiteMission, SiteProfile } from "../modules/site/SiteSync.js";
import { TYPE_LABELS } from "../modules/presentation/labels.js";
import { POKEMON_TYPES, type PokemonType } from "../domain/types.js";

/**
 * As missões de quem entrou, para o mapa do site: o texto, o progresso e onde dá para cumprir (as rotas e cavernas com
 * Pokémon do tipo pedido ou com o Pokémon da semana; o Surto e as aparições o mapa já sabe onde estão).
 */

const KINDS: MissionKind[] = ["catch", "catch-type", "featured", "wild", "trainer", "evolve", "chat", "journey", "outbreak", "sighting", "link"];

/** As missões como vieram do bot, só com o que o site usa. */
export function parseMissions(value: unknown): SiteProfile["missions"] | undefined {
  const missions = value as Partial<NonNullable<SiteProfile["missions"]>> | undefined;
  if (!missions || typeof missions !== "object" || !Array.isArray(missions.list)) return undefined;
  const day = typeof missions.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(missions.day) ? missions.day : "";
  const week = typeof missions.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(missions.week) ? missions.week : "";
  const list = missions.list.slice(0, 12).flatMap((entry): SiteMission[] => {
    const m = entry as Partial<SiteMission> | undefined;
    if (!m || typeof m !== "object" || typeof m.id !== "string" || !KINDS.includes(m.kind as MissionKind) || (m.periodo !== "dia" && m.periodo !== "semana")) return [];
    const target = Math.max(1, Math.min(1000, Math.floor(Number(m.target)) || 1));
    return [
      {
        id: m.id.slice(0, 30),
        periodo: m.periodo,
        kind: m.kind as MissionKind,
        target,
        progress: Math.max(0, Math.min(target, Math.floor(Number(m.progress)) || 0)),
        done: Boolean(m.done),
        ...(POKEMON_TYPES.includes(m.type as PokemonType) ? { type: m.type as PokemonType } : {}),
        ...(typeof m.species === "number" && m.species > 0 && m.species <= 500 ? { species: Math.floor(m.species) } : {}),
      },
    ];
  });
  return { day, week, list };
}

export interface MissionArea {
  map: string;
  label: string;
  soon?: boolean;
  encounters: { method: string; rows: { dex: number }[] }[];
}

export interface MissionSpecies {
  slug: string;
  nome: string;
  types: PokemonType[];
}

/** Uma missão como a API manda para o mapa. */
export interface MissionView {
  id: string;
  periodo: "dia" | "semana";
  texto: string;
  valor: number;
  meta: number;
  feita: boolean;
  /** surto e aparicoes: o mapa usa o lugar do Surto e o das aparições de agora */
  onde?: "lugares" | "surto" | "aparicoes";
  lugares?: { mapa: string; nome: string }[];
  especie?: string;
  tipo?: PokemonType;
}

const plural = (count: number, one: string, many: string) => count + " " + (count === 1 ? one : many);

export function missionText(mission: Pick<SiteMission, "kind" | "target" | "type">, speciesName?: string): string {
  switch (mission.kind) {
    case "catch":
      return "Capture " + plural(mission.target, "Pokémon", "Pokémon");
    case "catch-type":
      return "Capture " + plural(mission.target, "Pokémon", "Pokémon") + " do tipo " + (mission.type ? TYPE_LABELS[mission.type] : "pedido");
    case "featured":
      return "Capture o Pokémon da semana: " + (speciesName ?? "Pokémon");
    case "wild":
      return "Derrote " + plural(mission.target, "Pokémon selvagem", "Pokémon selvagens");
    case "trainer":
      return "Vença " + plural(mission.target, "batalha", "batalhas") + " contra treinadores";
    case "evolve":
      return "Evolua " + plural(mission.target, "Pokémon", "Pokémon");
    case "chat":
      return "Mande " + plural(mission.target, "mensagem", "mensagens") + " que contam no chat";
    case "journey":
      return "Chegue ao destino de " + plural(mission.target, "viagem", "viagens");
    case "outbreak":
      return "Capture " + plural(mission.target, "Pokémon", "Pokémon") + " de Surto";
    case "sighting":
      return "Enfrente " + plural(mission.target, "aparição", "aparições") + " do servidor";
    case "link":
      return "Termine " + plural(mission.target, "batalha", "batalhas") + " contra outros jogadores";
  }
}

/** As tabelas de encontro de um mapa do jogo (o land, o water, a pesca e o Rock Smash). */
export interface MissionMap {
  id: string;
  label: string;
  encounters: { land?: { mons: { species: string }[] }; water?: { mons: { species: string }[] }; fishing?: { mons: { species: string }[] }; rockSmash?: { mons: { species: string }[] } } | null;
}

/** A pesca do FireRed: os 2 primeiros da tabela são da Old Rod, os 3 seguintes da Good Rod e os 5 últimos da Super Rod. */
const ROD_SLOTS: [string, number, number][] = [
  ["old-rod", 0, 2],
  ["good-rod", 2, 5],
  ["super-rod", 5, 10],
];

/** Os lugares com Pokémon selvagem para as missões: os mapas que o site mostra, com cada jeito de encontrar separado. */
export function missionAreasOf(maps: MissionMap[], dexOf: (species: string) => number | undefined): MissionArea[] {
  const rows = (mons: { species: string }[]) => mons.flatMap((mon) => {
    const dex = dexOf(mon.species);
    return dex ? [{ dex }] : [];
  });
  return maps.flatMap((map) => {
    const tables = map.encounters;
    if (!tables) return [];
    const encounters = [
      ...(tables.land ? [{ method: "land", rows: rows(tables.land.mons) }] : []),
      ...(tables.water ? [{ method: "water", rows: rows(tables.water.mons) }] : []),
      ...(tables.fishing ? ROD_SLOTS.map(([method, from, to]) => ({ method, rows: rows(tables.fishing!.mons.slice(from, to)) })) : []),
      ...(tables.rockSmash ? [{ method: "rock-smash", rows: rows(tables.rockSmash.mons) }] : []),
    ].filter((table) => table.rows.length);
    return encounters.length ? [{ map: map.id, label: map.label, encounters }] : [];
  });
}

/** O que o jogador consegue fazer: andar no mato sempre; Surf, cada vara e o Rock Smash só com eles. */
export function canEncounter(abilities: { moves: Partial<Record<string, string>>; rods: string[] } | undefined): (method: string) => boolean {
  return (method) =>
    method === "land" || (method === "water" ? Boolean(abilities?.moves.surf) : method === "rock-smash" ? Boolean(abilities?.moves["rock-smash"]) : Boolean(abilities?.rods.includes(method)));
}

/** Os lugares (um por mapa) onde aparece um Pokémon que serve, do jeito que o jogador consegue: os visitados primeiro. */
export function placesFor(areas: MissionArea[], fits: (dex: number) => boolean, visited: Set<string>, can: (method: string) => boolean = (method) => method === "land"): { mapa: string; nome: string }[] {
  const seen = new Map<string, string>();
  for (const area of areas) {
    if (area.soon || seen.has(area.map)) continue;
    if (area.encounters.some((table) => can(table.method) && table.rows.some((row) => fits(row.dex)))) seen.set(area.map, area.label);
  }
  const list = [...seen].map(([mapa, nome]) => ({ mapa, nome }));
  return [...list.filter((place) => visited.has(place.mapa)), ...list.filter((place) => !visited.has(place.mapa))].slice(0, 60);
}

/**
 * As missões de agora: as que o bot mandou, se ainda são do dia e da semana de agora. Com o dia virado (o jogador não
 * jogou desde então), as do dia saem do mesmo sorteio do bot, sem progresso; as da semana só voltam quando o bot mandar.
 */
export function missionsView(
  userId: string,
  saved: SiteProfile["missions"] | undefined,
  options: { now: number; areas: MissionArea[]; visited?: string[]; can?: (method: string) => boolean; species: (dex: number) => MissionSpecies | undefined },
): MissionView[] {
  const today = dayKey(options.now);
  const week = weekKey(options.now);
  const daily: SiteMission[] =
    saved && saved.day === today
      ? saved.list.filter((mission) => mission.periodo === "dia")
      : dailyMissions(userId, today).map((mission) => ({ id: mission.id, periodo: "dia", kind: mission.kind, target: mission.target, progress: 0, done: false, ...(mission.type ? { type: mission.type } : {}) }));
  const weekly = saved && saved.week === week ? saved.list.filter((mission) => mission.periodo === "semana") : [];
  const visited = new Set(options.visited ?? []);
  return [...daily, ...weekly].map((mission) => {
    const species = mission.species ? options.species(mission.species) : undefined;
    const view: MissionView = { id: mission.id, periodo: mission.periodo, texto: missionText(mission, species?.nome), valor: mission.progress, meta: mission.target, feita: mission.done };
    if (mission.kind === "catch-type" && mission.type) {
      const type = mission.type;
      Object.assign(view, { onde: "lugares", tipo: type, lugares: placesFor(options.areas, (dex) => Boolean(options.species(dex)?.types.includes(type)), visited, options.can) });
    } else if (mission.kind === "featured" && mission.species) {
      const dexOf = mission.species;
      Object.assign(view, { onde: "lugares", lugares: placesFor(options.areas, (dex) => dex === dexOf, visited, options.can), ...(species ? { especie: species.slug } : {}) });
    } else if (mission.kind === "outbreak") view.onde = "surto";
    else if (mission.kind === "sighting") view.onde = "aparicoes";
    return view;
  });
}
