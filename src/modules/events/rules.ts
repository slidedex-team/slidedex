import { EDITIONS, type EditionId } from "../../domain/games.js";

/**
 * Os eventos do SlideDex: uma janela por dia (à noite nos dias de semana, a tarde e a noite no fim de semana) com um
 * efeito no jogo de todo mundo. Agenda fixa (dá para saber o próximo sem guardar nada) e o dono do bot pode começar um
 * na hora. Os efeitos seguem o jogo: o Surto é o mass outbreak do Emerald (metade dos encontros do mato do mapa).
 */
export type EventKind = "surto" | "brilho" | "experiencia";

/** Um Surto: no mato do mapa, metade dos encontros vira a espécie (com o nível sorteado entre min e max). */
export interface Outbreak {
  map: string;
  /** a constante do jogo (SPECIES_*), como nas tabelas de encontro */
  species: string;
  /** quem joga outra versão encontra outra espécie, quando a do Surto já vive ali no jogo dela */
  versions?: Partial<Record<EditionId, string>>;
  /** onde ele vale para quem joga em Hoenn, em qualquer versão de lá */
  hoenn?: Pick<Outbreak, "map" | "species" | "min" | "max">;
  min: number;
  max: number;
  /** Os golpes com que eles aparecem (só o surto da TV de Hoenn). */
  moves?: readonly string[];
}

export interface GameEvent {
  /** o mesmo evento tem sempre o mesmo id (para avisar uma vez só) */
  id: string;
  kind: EventKind;
  start: number;
  end: number;
  outbreak?: Outbreak;
  /** começado pelo dono do bot */
  manual?: true;
}

export const EVENT_KINDS: readonly EventKind[] = ["surto", "brilho", "experiencia"];

export const EVENT_INFO: Record<EventKind, { emoji: string; name: string }> = {
  surto: { emoji: "🌿", name: "Surto" },
  brilho: { emoji: "✨", name: "Chuva de Brilho" },
  experiencia: { emoji: "📈", name: "EXP em Dobro" },
};

/** Chuva de Brilho: a personalidade do selvagem é sorteada até 8 vezes (a chance de shiny fica 8 vezes maior). */
export const SHINY_ROLLS = 8;
/** EXP em Dobro: toda EXP das batalhas do jogo (selvagens e treinadores). */
export const EXP_MULTIPLIER = 2;
/** DoMassOutbreakEncounterTest do Emerald: 50% dos encontros do mapa. */
export const OUTBREAK_PERCENT = 50;

/**
 * Os Surtos: Pokémon que não aparecem no mato desse lugar na versão de quem joga (os exclusivos da outra versão e os
 * raros), no nível da área. Todos com mato no mapa (o teste confere).
 */
export const OUTBREAKS: readonly Outbreak[] = [
  { map: "MAP_ROUTE2", hoenn: { map: "MAP_ROUTE102", species: "SPECIES_PIKACHU", min: 3, max: 5 }, species: "SPECIES_PIKACHU", min: 4, max: 6 },
  { map: "MAP_ROUTE3", hoenn: { map: "MAP_ROUTE104", species: "SPECIES_SURSKIT", min: 4, max: 6 }, species: "SPECIES_SANDSHREW", versions: { leafgreen: "SPECIES_EKANS" }, min: 6, max: 8 },
  { map: "MAP_ROUTE4", hoenn: { map: "MAP_ROUTE116", species: "SPECIES_MEDITITE", min: 7, max: 9 }, species: "SPECIES_CLEFAIRY", min: 8, max: 10 },
  { map: "MAP_ROUTE24", hoenn: { map: "MAP_ROUTE110", species: "SPECIES_ROSELIA", min: 12, max: 14 }, species: "SPECIES_BELLSPROUT", versions: { leafgreen: "SPECIES_ODDISH" }, min: 12, max: 14 },
  { map: "MAP_ROUTE25", hoenn: { map: "MAP_ROUTE117", species: "SPECIES_EEVEE", min: 13, max: 15 }, species: "SPECIES_EEVEE", min: 12, max: 14 },
  { map: "MAP_ROUTE7", hoenn: { map: "MAP_ROUTE112", species: "SPECIES_VULPIX", min: 14, max: 16 }, species: "SPECIES_VULPIX", versions: { leafgreen: "SPECIES_GROWLITHE" }, min: 18, max: 20 },
  { map: "MAP_ROUTE12", hoenn: { map: "MAP_ROUTE119", species: "SPECIES_SCYTHER", min: 25, max: 27 }, species: "SPECIES_SCYTHER", min: 24, max: 26 },
  { map: "MAP_ROUTE13", hoenn: { map: "MAP_ROUTE118", species: "SPECIES_FARFETCHD", min: 24, max: 26 }, species: "SPECIES_FARFETCHD", min: 24, max: 26 },
  { map: "MAP_ROUTE15", hoenn: { map: "MAP_ROUTE121", species: "SPECIES_CHANSEY", min: 26, max: 28 }, species: "SPECIES_CHANSEY", min: 25, max: 27 },
  { map: "MAP_SAFARI_ZONE_CENTER", hoenn: { map: "MAP_ROUTE123", species: "SPECIES_PINSIR", min: 26, max: 28 }, species: "SPECIES_PINSIR", versions: { leafgreen: "SPECIES_SCYTHER" }, min: 23, max: 25 },
  { map: "MAP_SEAFOAM_ISLANDS_1F", hoenn: { map: "MAP_METEOR_FALLS_1F_1R", species: "SPECIES_CLEFAIRY", min: 15, max: 20 }, species: "SPECIES_SLOWPOKE", versions: { leafgreen: "SPECIES_PSYDUCK" }, min: 27, max: 31 },
  { map: "MAP_POKEMON_MANSION_1F", hoenn: { map: "MAP_JAGGED_PASS", species: "SPECIES_MAGMAR", min: 20, max: 22 }, species: "SPECIES_MAGMAR", versions: { leafgreen: "SPECIES_GROWLITHE" }, min: 32, max: 34 },
];

/** O Surto como a versão da pessoa o vê. */
export function outbreakFor(outbreak: Outbreak, edition: EditionId | undefined): Outbreak {
  if (edition && EDITIONS[edition].region === "hoenn") return outbreak.hoenn ?? outbreak;
  const species = edition && outbreak.versions?.[edition];
  return species ? { ...outbreak, species } : outbreak;
}

/** Todas as espécies do Surto (a de cada versão), sem repetir. */
export const outbreakSpecies = (outbreak: Outbreak): string[] => [...new Set([outbreak.species, ...Object.values(outbreak.versions ?? {}), ...(outbreak.hoenn ? [outbreak.hoenn.species] : [])])];

/** Dias de semana das 19h às 23h; sábado e domingo do meio-dia às 23h (horário de Brasília). */
export const WEEKDAY_HOURS: readonly [number, number] = [19, 23];
export const WEEKEND_HOURS: readonly [number, number] = [12, 23];

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** Brasília: UTC-3 o ano inteiro. */
const BRASILIA_MS = 3 * HOUR_MS;
const dayNumber = (now: number) => Math.floor((now - BRASILIA_MS) / DAY_MS);
/** 0 = domingo (1º de janeiro de 1970 foi uma quinta). */
const weekday = (day: number) => (((day + 4) % 7) + 7) % 7;
/** Embaralha a ordem dos Surtos (dias seguidos não repetem o mesmo lugar em sequência). */
const mix = (day: number) => (Math.imul(day, 2654435761) >>> 0) % OUTBREAKS.length;

/** O evento da agenda do dia (contado em dias de Brasília desde 1970). */
export function scheduledEvent(day: number): GameEvent {
  const [from, to] = weekday(day) === 0 || weekday(day) === 6 ? WEEKEND_HOURS : WEEKDAY_HOURS;
  const midnight = day * DAY_MS + BRASILIA_MS;
  const kind = EVENT_KINDS[((day % EVENT_KINDS.length) + EVENT_KINDS.length) % EVENT_KINDS.length]!;
  return { id: "dia-" + day, kind, start: midnight + from * HOUR_MS, end: midnight + to * HOUR_MS, ...(kind === "surto" ? { outbreak: OUTBREAKS[mix(day)]! } : {}) };
}

/** O evento valendo agora: o do dono do bot, se houver, senão o da agenda. */
export function eventAt(now: number, manual?: GameEvent): GameEvent | undefined {
  if (manual && manual.start <= now && now < manual.end) return manual;
  const today = scheduledEvent(dayNumber(now));
  return today.start <= now && now < today.end ? today : undefined;
}

/** Os próximos da agenda (o de hoje entra se ainda não acabou). */
export function upcomingEvents(now: number, count: number): GameEvent[] {
  const list: GameEvent[] = [];
  for (let day = dayNumber(now); list.length < count; day++) {
    const event = scheduledEvent(day);
    if (event.end > now) list.push(event);
  }
  return list;
}

/** Um evento começado agora pelo dono do bot (o Surto sorteia o lugar se não vier escolhido). */
export function manualEvent(kind: EventKind, now: number, hours: number, outbreak?: Outbreak): GameEvent {
  const chosen = kind === "surto" ? (outbreak ?? OUTBREAKS[mix(Math.floor(now / HOUR_MS))]!) : undefined;
  return { id: "dono-" + now.toString(36), kind, start: now, end: now + Math.round(hours * HOUR_MS), manual: true, ...(chosen ? { outbreak: chosen } : {}) };
}

/** O que o evento faz, em uma frase (o nome da espécie e do lugar vêm de quem chama). */
export function eventEffect(event: GameEvent, names: { species?: string; place?: string; versions?: Partial<Record<EditionId, string>>; hoenn?: { species: string; place: string } } = {}): string {
  const bold = (name: string) => (name.includes("**") ? name : "**" + name + "**");
  switch (event.kind) {
    case "surto":
      return "Metade dos Pokémon do mato de " + bold(names.place ?? event.outbreak?.map ?? "") + " são " + bold(names.species ?? event.outbreak?.species ?? "") + " (Nv. " + event.outbreak?.min + " a " + event.outbreak?.max + ")." + Object.entries(names.versions ?? {}).map(([edition, species]) => " No " + EDITIONS[edition as EditionId].label + ", " + bold(species) + ".").join("") + (names.hoenn ? " Em Hoenn, " + bold(names.hoenn.species) + " em " + bold(names.hoenn.place) + "." : "");
    case "brilho":
      return "Shiny " + SHINY_ROLLS + " vezes mais comum nos selvagens do jogo e do chat.";
    case "experiencia":
      return "Toda batalha do jogo dá o dobro de EXP.";
  }
}
