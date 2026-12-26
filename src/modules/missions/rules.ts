import type { PokemonType } from "../../domain/types.js";
import type { ChatReward, WildEntry } from "../chat/rules.js";

/**
 * Missões do dia e da semana, o Pokémon da semana e as conquistas (com os títulos do cartão): regras puras.
 * As missões de cada jogador saem de um sorteio fixo pelo id e pelo período (todo mundo vê as suas, sempre as mesmas).
 */

/** O que acontece no jogo e conta para as missões. */
export type ProgressEvent =
  | { kind: "caught"; userId: string; species: number; types: PokemonType[]; shiny?: boolean; /** a espécie do Surto de agora */ outbreak?: boolean }
  | { kind: "wild-defeated"; userId: string }
  | { kind: "trainer-win"; userId: string }
  | { kind: "hatched"; userId: string }
  | { kind: "evolved"; userId: string }
  | { kind: "chat"; userId: string; weight: number }
  | { kind: "journey"; userId: string }
  /** Uma batalha contra a aparição do servidor (finished: foi quem capturou ou derrotou). */
  | { kind: "sighting"; userId: string; finished: boolean }
  /** Uma batalha contra outro jogador que terminou (Colosseum ou torneio). */
  | { kind: "link-battle"; userId: string; won: boolean };

export type MissionKind = "catch" | "catch-type" | "featured" | "wild" | "trainer" | "evolve" | "chat" | "journey" | "outbreak" | "sighting" | "link";

export interface Mission {
  id: string;
  kind: MissionKind;
  target: number;
  /** catch-type: o tipo; featured: a espécie. */
  type?: PokemonType;
  species?: number;
  reward: ChatReward;
}

/** Tipos que aparecem bastante em Kanto (a missão do dia precisa dar para fazer em qualquer ponto do jogo). */
export const DAILY_TYPES: PokemonType[] = ["normal", "water", "grass", "bug", "flying", "poison"];

const money = (value: number): ChatReward => ({ money: value, items: [] });

const DAILY: Omit<Mission, "id">[] = [
  { kind: "catch", target: 3, reward: money(600) },
  { kind: "catch-type", target: 2, reward: money(800) },
  { kind: "wild", target: 6, reward: money(500) },
  { kind: "trainer", target: 3, reward: money(800) },
  { kind: "chat", target: 15, reward: money(500) },
  { kind: "journey", target: 1, reward: money(400) },
];

const WEEKLY: Omit<Mission, "id">[] = [
  { kind: "catch", target: 15, reward: money(5_000) },
  { kind: "wild", target: 40, reward: money(4_000) },
  { kind: "trainer", target: 10, reward: money(5_000) },
  { kind: "chat", target: 100, reward: money(4_000) },
  { kind: "evolve", target: 2, reward: money(4_000) },
  { kind: "journey", target: 5, reward: money(3_000) },
];

/** As da semana com o que é do servidor (Surto, aparições e batalhas entre jogadores), a partir desta semana. */
const WEEKLY_EVENTS: Omit<Mission, "id">[] = [
  ...WEEKLY,
  { kind: "outbreak", target: 3, reward: money(4_000) },
  { kind: "sighting", target: 2, reward: money(4_000) },
  { kind: "link", target: 2, reward: money(3_000) },
];
/** A semana (segunda-feira) em que as missões novas entram no sorteio: mudar no meio da semana trocaria as de todo mundo. */
export const WEEKLY_EVENTS_FROM = "2026-12-21";

/** Completar as 3 do dia ou as 3 da semana paga um bônus. */
export const DAILY_BONUS: ChatReward = { money: 0, items: [{ item: "ultra-ball", quantity: 3 }] };
export const WEEKLY_BONUS: ChatReward = { money: 0, items: [{ item: "rare-candy", quantity: 2 }] };
export const FEATURED_REWARD: ChatReward = { money: 3_000, items: [{ item: "rare-candy", quantity: 1 }] };
/** O Pokémon da semana aparece 5 vezes mais nos selvagens do chat. */
export const FEATURED_WEIGHT = 5;

/** FNV-1a de 32 bits: o sorteio fixo de cada jogador e período. */
export function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) value = Math.imul(value ^ text.charCodeAt(index), 0x01000193) >>> 0;
  return value;
}

/** Um gerador simples a partir da semente (mulberry32). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick<T>(list: T[], count: number, random: () => number): T[] {
  const rest = [...list];
  const chosen: T[] = [];
  while (chosen.length < count && rest.length) chosen.push(rest.splice(Math.floor(random() * rest.length), 1)[0]!);
  return chosen;
}

/** As 3 missões do dia (dia AAAA-MM-DD de Brasília) do jogador. */
export function dailyMissions(userId: string, day: string): Mission[] {
  const random = seeded(hash(userId + ":d:" + day));
  return pick(DAILY, 3, random).map((mission) => ({
    ...mission,
    id: "d-" + mission.kind,
    ...(mission.kind === "catch-type" ? { type: DAILY_TYPES[Math.floor(random() * DAILY_TYPES.length)]! } : {}),
  }));
}

/** As 3 da semana: o Pokémon da semana e mais duas. */
export function weeklyMissions(userId: string, week: string, featured: number): Mission[] {
  const random = seeded(hash(userId + ":w:" + week));
  const pool = week >= WEEKLY_EVENTS_FROM ? WEEKLY_EVENTS : WEEKLY;
  return [{ id: "w-featured", kind: "featured", target: 1, species: featured, reward: FEATURED_REWARD }, ...pick(pool, 2, random).map((mission) => ({ ...mission, id: "w-" + mission.kind }))];
}

/** O Pokémon da semana (o mesmo para todo mundo): sorteado entre os selvagens do FireRed, sem os raros demais. */
export function featuredSpecies(week: string, pool: WildEntry[]): number {
  const common = pool.filter((entry) => entry.weight >= 3);
  const list = common.length ? common : pool;
  return list[hash("featured:" + week) % list.length]!.dex;
}

/** Quanto o acontecimento soma na missão (0 se não conta). */
export function missionStep(mission: Mission, event: ProgressEvent): number {
  switch (mission.kind) {
    case "catch":
      return event.kind === "caught" ? 1 : 0;
    case "catch-type":
      return event.kind === "caught" && mission.type && event.types.includes(mission.type) ? 1 : 0;
    case "featured":
      return event.kind === "caught" && event.species === mission.species ? 1 : 0;
    case "wild":
      return event.kind === "wild-defeated" ? 1 : 0;
    case "trainer":
      return event.kind === "trainer-win" ? 1 : 0;
    case "evolve":
      return event.kind === "evolved" ? 1 : 0;
    case "chat":
      return event.kind === "chat" ? 1 : 0;
    case "journey":
      return event.kind === "journey" ? 1 : 0;
    case "outbreak":
      return event.kind === "caught" && event.outbreak ? 1 : 0;
    case "sighting":
      return event.kind === "sighting" ? 1 : 0;
    case "link":
      return event.kind === "link-battle" ? 1 : 0;
  }
}

/** Os números de sempre que só as missões veem passar (para as conquistas): guardados no período "total". */
export const TOTAL_PERIOD = "total";
export function lifetimeStep(event: ProgressEvent): Record<string, number> {
  if (event.kind === "caught" && event.outbreak) return { outbreak: 1 };
  if (event.kind === "sighting") return event.finished ? { sightings: 1, sightingWins: 1 } : { sightings: 1 };
  return {};
}

export interface MissionProgress {
  progress: Record<string, number>;
  done: string[];
}

/** Soma o acontecimento nas missões do período: devolve as que acabaram de ser cumpridas (e se fechou todas). */
export function applyProgress(missions: Mission[], saved: MissionProgress, event: ProgressEvent): { next: MissionProgress; completed: Mission[]; all: boolean } {
  const next: MissionProgress = { progress: { ...saved.progress }, done: [...saved.done] };
  const completed: Mission[] = [];
  for (const mission of missions) {
    if (next.done.includes(mission.id)) continue;
    const step = missionStep(mission, event);
    if (!step) continue;
    const value = Math.min(mission.target, (next.progress[mission.id] ?? 0) + step);
    next.progress[mission.id] = value;
    if (value >= mission.target) {
      next.done.push(mission.id);
      completed.push(mission);
    }
  }
  const all = completed.length > 0 && missions.every((mission) => next.done.includes(mission.id));
  return { next, completed, all };
}

/** O que os números do jogador dizem (para as conquistas). */
export interface AchievementStats {
  caught: number;
  shinies: number;
  badges: number;
  hallOfFame: number;
  playMs: number;
  hatched: number;
  bestStreak: number;
  chatMessages: number;
  missions: number;
  /** Vezes no pódio de uma temporada (o ranking do mês) e vezes em 1º. */
  podiums: number;
  wins: number;
  /** Torneios do servidor vencidos e finais jogadas. */
  tournaments?: number;
  finals?: number;
  /** Batalhas contra outros jogadores vencidas. */
  linkWins?: number;
  /** Aparições enfrentadas, as que a pessoa capturou ou derrotou, e Pokémon de Surto capturados. */
  sightings?: number;
  sightingWins?: number;
  outbreak?: number;
}

export interface Achievement {
  id: string;
  /** O título que o jogador pode usar no cartão. */
  title: string;
  description: string;
  emoji: string;
  /** O ícone do jogo (o nome do app emoji) no lugar do emoji, quando há. */
  icon?: string;
  unlocked(stats: AchievementStats): boolean;
}

const HOUR = 3_600_000;

export const ACHIEVEMENTS: Achievement[] = [
  { id: "caught-1", title: "Novato", emoji: "🎒", icon: "i_poke_ball", description: "Capturar o primeiro Pokémon.", unlocked: (s) => s.caught >= 1 },
  { id: "caught-25", title: "Colecionador", emoji: "📗", description: "Ter 25 espécies capturadas na Pokédex.", unlocked: (s) => s.caught >= 25 },
  { id: "caught-75", title: "Pesquisador", emoji: "📘", description: "Ter 75 espécies capturadas na Pokédex.", unlocked: (s) => s.caught >= 75 },
  { id: "caught-151", title: "Mestre de Kanto", emoji: "📕", description: "Ter 151 espécies capturadas na Pokédex.", unlocked: (s) => s.caught >= 151 },
  { id: "caught-250", title: "Enciclopédia Viva", emoji: "📚", description: "Ter 250 espécies capturadas na Pokédex.", unlocked: (s) => s.caught >= 250 },
  { id: "badge-1", title: "Desafiante", emoji: "🪨", icon: "badge_1", description: "Ganhar a primeira insígnia.", unlocked: (s) => s.badges >= 1 },
  { id: "badge-4", title: "Meio Caminho", emoji: "🌈", icon: "badge_4", description: "Ganhar 4 insígnias.", unlocked: (s) => s.badges >= 4 },
  { id: "badge-8", title: "Oito Insígnias", emoji: "🌋", icon: "badge_8", description: "Ganhar as 8 insígnias de Kanto.", unlocked: (s) => s.badges >= 8 },
  { id: "champion", title: "Campeão", emoji: "👑", description: "Entrar no Hall da Fama.", unlocked: (s) => s.hallOfFame >= 1 },
  { id: "champion-5", title: "Lenda da Liga", emoji: "🏆", description: "Entrar 5 vezes no Hall da Fama.", unlocked: (s) => s.hallOfFame >= 5 },
  { id: "shiny-1", title: "Caçador de Shiny", emoji: "✨", description: "Ter um Pokémon shiny.", unlocked: (s) => s.shinies >= 1 },
  { id: "shiny-5", title: "Brilho Raro", emoji: "🌟", description: "Ter 5 Pokémon shiny.", unlocked: (s) => s.shinies >= 5 },
  { id: "hatch-1", title: "Criador", emoji: "🥚", description: "Chocar um ovo.", unlocked: (s) => s.hatched >= 1 },
  { id: "hatch-10", title: "Berçário", emoji: "🐣", description: "Chocar 10 ovos.", unlocked: (s) => s.hatched >= 10 },
  { id: "streak-7", title: "Papo em Dia", emoji: "🔥", description: "7 dias seguidos cumprindo a meta de conversa.", unlocked: (s) => s.bestStreak >= 7 },
  { id: "streak-30", title: "Lenda do Chat", emoji: "💬", description: "30 dias seguidos cumprindo a meta de conversa.", unlocked: (s) => s.bestStreak >= 30 },
  { id: "chat-500", title: "Tagarela", emoji: "🗣️", description: "500 mensagens que contaram no chat.", unlocked: (s) => s.chatMessages >= 500 },
  { id: "missions-10", title: "Prestativo", emoji: "📋", description: "Cumprir 10 missões.", unlocked: (s) => s.missions >= 10 },
  { id: "missions-100", title: "Incansável", emoji: "🎖️", description: "Cumprir 100 missões.", unlocked: (s) => s.missions >= 100 },
  { id: "podium-1", title: "No Pódio", emoji: "🥉", description: "Ficar no pódio de uma temporada (o ranking do mês).", unlocked: (s) => s.podiums >= 1 },
  { id: "win-1", title: "Campeão da Temporada", emoji: "🥇", description: "Terminar uma temporada em 1º lugar.", unlocked: (s) => s.wins >= 1 },
  { id: "win-3", title: "Dinastia", emoji: "🏛️", description: "Terminar 3 temporadas em 1º lugar.", unlocked: (s) => s.wins >= 3 },
  { id: "tournament-1", title: "Campeão do Torneio", emoji: "🏆", description: "Vencer um torneio do servidor.", unlocked: (s) => (s.tournaments ?? 0) >= 1 },
  { id: "tournament-3", title: "Lenda do Torneio", emoji: "👑", description: "Vencer 3 torneios do servidor.", unlocked: (s) => (s.tournaments ?? 0) >= 3 },
  { id: "tournament-final", title: "Finalista", emoji: "🥈", description: "Chegar à final de um torneio do servidor.", unlocked: (s) => (s.finals ?? 0) >= 1 },
  { id: "link-10", title: "Duelista", emoji: "⚔️", description: "Vencer 10 batalhas contra outros jogadores.", unlocked: (s) => (s.linkWins ?? 0) >= 10 },
  { id: "sighting-1", title: "Caça-Aparições", emoji: "🌟", description: "Capturar ou derrotar uma aparição do servidor.", unlocked: (s) => (s.sightingWins ?? 0) >= 1 },
  { id: "sighting-10", title: "Força-Tarefa", emoji: "🤝", description: "Enfrentar 10 aparições do servidor.", unlocked: (s) => (s.sightings ?? 0) >= 10 },
  { id: "outbreak-10", title: "Rei do Surto", emoji: "🌿", description: "Capturar 10 Pokémon de Surto.", unlocked: (s) => (s.outbreak ?? 0) >= 10 },
  { id: "play-10", title: "Viajante", emoji: "🧭", description: "10 horas de jogo.", unlocked: (s) => s.playMs >= 10 * HOUR },
  { id: "play-50", title: "Veterano", emoji: "⏳", description: "50 horas de jogo.", unlocked: (s) => s.playMs >= 50 * HOUR },
];

/** De qual número sai o progresso de cada conquista (pelo id, ou pelo começo dele: "caught-25" é caught). */
const ACHIEVEMENT_STAT: Record<string, { stat: keyof AchievementStats; unit?: number }> = {
  caught: { stat: "caught" },
  badge: { stat: "badges" },
  champion: { stat: "hallOfFame" },
  shiny: { stat: "shinies" },
  hatch: { stat: "hatched" },
  streak: { stat: "bestStreak" },
  chat: { stat: "chatMessages" },
  missions: { stat: "missions" },
  play: { stat: "playMs", unit: HOUR },
  podium: { stat: "podiums" },
  win: { stat: "wins" },
  tournament: { stat: "tournaments" },
  "tournament-final": { stat: "finals" },
  link: { stat: "linkWins" },
  "sighting-1": { stat: "sightingWins" },
  sighting: { stat: "sightings" },
  outbreak: { stat: "outbreak" },
};

/** Quanto já foi feito de uma conquista e a meta ("caught-25": 12 de 25; as de uma vez só têm meta 1). */
export function achievementProgress(entry: Achievement, stats: Partial<AchievementStats>): { value: number; goal: number } {
  const [prefix = "", goalText] = entry.id.split("-");
  const kind = ACHIEVEMENT_STAT[entry.id] ?? ACHIEVEMENT_STAT[prefix] ?? { stat: "caught" as const };
  const goal = Number(goalText) || 1;
  return { value: Math.min(Math.floor((stats[kind.stat] ?? 0) / (kind.unit ?? 1)), goal), goal };
}

export const achievementEmoji = (emojis: { named?(name: string): string | undefined } | undefined, { icon, emoji }: Achievement): string => (icon && emojis?.named?.(icon)) || emoji;

export function achievement(id: string | null | undefined): Achievement | undefined {
  return ACHIEVEMENTS.find((entry) => entry.id === id);
}

/** As conquistas que os números já dão e ainda não estão guardadas. */
export function newAchievements(stats: AchievementStats, unlocked: Iterable<string>): Achievement[] {
  const have = new Set(unlocked);
  return ACHIEVEMENTS.filter((entry) => !have.has(entry.id) && entry.unlocked(stats));
}
