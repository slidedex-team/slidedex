import type { RankingStats } from "../../db/repositories/TrainerRepository.js";
import { pressingSpeedText } from "../minigames/berryCrush.js";

/** Uma categoria do ranking: quem entra, a ordem (desempate incluído) e como o número aparece. */
export interface RankingCategory {
  id: string;
  label: string;
  emoji: string;
  /** Uma linha explicando o critério (vai no select e embaixo do título). */
  description: string;
  include(stats: RankingStats): boolean;
  compare(a: RankingStats, b: RankingStats): number;
  value(stats: RankingStats): string;
  /** O número curto da plaquinha do pódio. */
  short(stats: RankingStats): string;
}

export interface RankingEntry {
  position: number;
  stats: RankingStats;
}

const thousands = (value: number) => Math.trunc(value).toLocaleString("pt-BR");
const plural = (count: number, one: string, many: string) => thousands(count) + " " + (count === 1 ? one : many);

/** Tempo de jogo como no cartão de treinador do jogo: horas:minutos. */
export function playTime(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  return Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0");
}

const desc = (pick: (stats: RankingStats) => number) => (a: RankingStats, b: RankingStats) => pick(b) - pick(a);
const asc = (pick: (stats: RankingStats) => number) => (a: RankingStats, b: RankingStats) => pick(a) - pick(b);
const chain =
  (...comparators: ((a: RankingStats, b: RankingStats) => number)[]) =>
  (a: RankingStats, b: RankingStats) => {
    for (const comparator of comparators) {
      const result = comparator(a, b);
      if (result) return result;
    }
    return 0;
  };
/** Primeira entrada no Hall of Fame: pelo tempo de jogo; saves antigos sem ele ficam depois, pela data. */
const firstChampion = (stats: RankingStats) => stats.firstHallOfFameMs ?? Number.MAX_SAFE_INTEGER;
const firstChampionDate = (stats: RankingStats) => (stats.firstHallOfFameAt ? Date.parse(stats.firstHallOfFameAt) || Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER);

export const RANKING_CATEGORIES: RankingCategory[] = [
  {
    id: "pokedex",
    label: "Pokédex",
    emoji: "📕",
    description: "Mais espécies capturadas (empate: mais vistas).",
    include: (stats) => stats.caught > 0,
    compare: chain(desc((stats) => stats.caught), desc((stats) => stats.seen)),
    value: (stats) => plural(stats.caught, "capturado", "capturados"),
    short: (stats) => thousands(stats.caught),
  },
  {
    id: "badges",
    label: "Insígnias",
    emoji: "🏅",
    description: "Mais insígnias de Kanto (empate: menos tempo de jogo).",
    include: (stats) => stats.badges > 0,
    compare: chain(desc((stats) => stats.badges), asc((stats) => stats.playMs)),
    value: (stats) => plural(stats.badges, "insígnia", "insígnias"),
    short: (stats) => stats.badges + "/8",
  },
  {
    id: "hall-of-fame",
    label: "Hall of Fame",
    emoji: "👑",
    description: "Quem virou Campeão com menos tempo de jogo.",
    include: (stats) => stats.hallOfFame > 0,
    compare: chain(asc(firstChampion), asc(firstChampionDate)),
    value: (stats) => (stats.firstHallOfFameMs != null ? "Campeão em " + playTime(stats.firstHallOfFameMs) : plural(stats.hallOfFame, "entrada", "entradas")),
    short: (stats) => (stats.firstHallOfFameMs != null ? playTime(stats.firstHallOfFameMs) : "Campeão"),
  },
  {
    id: "shiny",
    label: "Shinies",
    emoji: "✨",
    description: "Mais Pokémon shiny guardados.",
    include: (stats) => stats.shinies > 0,
    compare: desc((stats) => stats.shinies),
    value: (stats) => thousands(stats.shinies) + " shiny",
    short: (stats) => thousands(stats.shinies),
  },
  {
    id: "money",
    label: "Dinheiro",
    emoji: "💰",
    description: "Mais dinheiro no bolso.",
    include: (stats) => stats.money > 0,
    compare: desc((stats) => stats.money),
    value: (stats) => "₽" + thousands(stats.money),
    short: (stats) => "₽" + thousands(stats.money),
  },
  {
    id: "play-time",
    label: "Tempo de jogo",
    emoji: "⏱️",
    description: "Mais horas de aventura.",
    include: (stats) => stats.playMs >= 60_000,
    compare: desc((stats) => stats.playMs),
    value: (stats) => playTime(stats.playMs),
    short: (stats) => playTime(stats.playMs),
  },
  {
    id: "pokemon-jump",
    label: "Pokémon Jump",
    emoji: "🦘",
    description: "Maior pontuação no Pokémon Jump.",
    include: (stats) => stats.pokemonJump > 0,
    compare: desc((stats) => stats.pokemonJump),
    value: (stats) => thousands(stats.pokemonJump) + " pts",
    short: (stats) => thousands(stats.pokemonJump),
  },
  {
    id: "dodrio",
    label: "Dodrio Berry Picking",
    emoji: "🫐",
    description: "Maior pontuação no Dodrio Berry Picking.",
    include: (stats) => stats.dodrio > 0,
    compare: desc((stats) => stats.dodrio),
    value: (stats) => thousands(stats.dodrio) + " pts",
    short: (stats) => thousands(stats.dodrio),
  },
  {
    id: "berry-crush",
    label: "Berry Crush",
    emoji: "🍓",
    description: "Apertos por segundo mais rápidos no Berry Crush.",
    include: (stats) => stats.berryCrush > 0,
    compare: desc((stats) => stats.berryCrush),
    value: (stats) => pressingSpeedText(stats.berryCrush) + "/s",
    short: (stats) => pressingSpeedText(stats.berryCrush) + "/s",
  },
];

export function rankingCategory(id: string | undefined): RankingCategory {
  return RANKING_CATEGORIES.find((category) => category.id === id) ?? RANKING_CATEGORIES[0]!;
}

/** Ordena e numera; empate de verdade divide a posição (1º, 1º, 3º). */
export function rankEntries(category: RankingCategory, stats: RankingStats[]): RankingEntry[] {
  const sorted = stats.filter((entry) => category.include(entry)).sort((a, b) => category.compare(a, b) || (a.userId < b.userId ? -1 : 1));
  const ranked: RankingEntry[] = [];
  sorted.forEach((entry, index) => {
    const previous = ranked[index - 1];
    const tied = previous && category.compare(previous.stats, entry) === 0;
    ranked.push({ position: tied ? previous.position : index + 1, stats: entry });
  });
  return ranked;
}
