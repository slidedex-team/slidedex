import type { RankingStats } from "../../db/repositories/TrainerRepository.js";
import { pressingSpeedText } from "../minigames/berryCrush.js";

/** Uma categoria do ranking: quem entra, a ordem (desempate incluído) e como o número aparece. */
export interface RankingCategory {
  id: string;
  label: string;
  /** O emoji do bot (o mesmo dos itens, NPCs e Pokémon) e o de reserva se ele faltar. */
  icon: RankingIcon;
  /** Uma linha explicando o critério (vai no select e embaixo do título). */
  description: string;
  include(stats: RankingStats): boolean;
  compare(a: RankingStats, b: RankingStats): number;
  value(stats: RankingStats): string;
  /** O número curto da plaquinha do pódio. */
  short(stats: RankingStats): string;
}

export type RankingIcon = { kind: "item" | "ui"; name: string; fallback: string } | { kind: "pokemon"; dex: number; fallback: string };

/** O emoji da categoria pelo registro de emojis do bot. */
export function rankingEmoji(emojis: { item(name: string, fallback?: string): string; ui(name: string, fallback?: string): string; pokemon(dex: number, fallback?: string): string }, icon: RankingIcon): string {
  if (icon.kind === "pokemon") return emojis.pokemon(icon.dex, icon.fallback);
  return icon.kind === "item" ? emojis.item(icon.name, icon.fallback) : emojis.ui(icon.name, icon.fallback);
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
    icon: { kind: "item", name: "poke-ball", fallback: "📕" },
    description: "Mais espécies capturadas (empate: mais vistas).",
    include: (stats) => stats.caught > 0,
    compare: chain(desc((stats) => stats.caught), desc((stats) => stats.seen)),
    value: (stats) => plural(stats.caught, "capturado", "capturados"),
    short: (stats) => thousands(stats.caught),
  },
  {
    id: "badges",
    label: "Insígnias",
    icon: { kind: "ui", name: "badge_1", fallback: "🏅" },
    description: "Mais insígnias de Kanto (empate: menos tempo de jogo).",
    include: (stats) => stats.badges > 0,
    compare: chain(desc((stats) => stats.badges), asc((stats) => stats.playMs)),
    value: (stats) => plural(stats.badges, "insígnia", "insígnias"),
    short: (stats) => stats.badges + "/8",
  },
  {
    id: "hall-of-fame",
    label: "Hall of Fame",
    icon: { kind: "ui", name: "npc_lance", fallback: "👑" },
    description: "Quem virou Campeão com menos tempo de jogo.",
    include: (stats) => stats.hallOfFame > 0,
    compare: chain(asc(firstChampion), asc(firstChampionDate)),
    value: (stats) => (stats.firstHallOfFameMs != null ? "Campeão em " + playTime(stats.firstHallOfFameMs) : plural(stats.hallOfFame, "entrada", "entradas")),
    short: (stats) => (stats.firstHallOfFameMs != null ? playTime(stats.firstHallOfFameMs) : "Campeão"),
  },
  {
    id: "shiny",
    label: "Shinies",
    icon: { kind: "item", name: "star-piece", fallback: "✨" },
    description: "Mais Pokémon shiny guardados.",
    include: (stats) => stats.shinies > 0,
    compare: desc((stats) => stats.shinies),
    value: (stats) => thousands(stats.shinies) + " shiny",
    short: (stats) => thousands(stats.shinies),
  },
  {
    id: "money",
    label: "Dinheiro",
    icon: { kind: "item", name: "nugget", fallback: "💰" },
    description: "Mais dinheiro no bolso.",
    include: (stats) => stats.money > 0,
    compare: desc((stats) => stats.money),
    value: (stats) => "₽" + thousands(stats.money),
    short: (stats) => "₽" + thousands(stats.money),
  },
  {
    id: "play-time",
    label: "Tempo de jogo",
    icon: { kind: "item", name: "town-map", fallback: "⏱️" },
    description: "Mais horas de aventura.",
    include: (stats) => stats.playMs >= 60_000,
    compare: desc((stats) => stats.playMs),
    value: (stats) => playTime(stats.playMs),
    short: (stats) => playTime(stats.playMs),
  },
  {
    id: "steps",
    label: "Passos andados",
    icon: { kind: "item", name: "bicycle", fallback: "👣" },
    description: "Quem mais andou pelo mundo (a pé, de Bicycle, surfando e nas viagens).",
    include: (stats) => stats.steps > 0,
    compare: desc((stats) => stats.steps),
    value: (stats) => plural(stats.steps, "passo", "passos"),
    short: (stats) => thousands(stats.steps),
  },
  {
    id: "link-battles",
    label: "Batalhas link",
    icon: { kind: "ui", name: "npc_cable_club_receptionist", fallback: "⚔️" },
    description: "Mais vitórias em batalhas link contra outros jogadores (empate: menos derrotas).",
    include: (stats) => stats.linkWins > 0,
    compare: chain(desc((stats) => stats.linkWins), asc((stats) => stats.linkLosses)),
    value: (stats) => plural(stats.linkWins, "vitória", "vitórias"),
    short: (stats) => thousands(stats.linkWins),
  },
  {
    id: "pokemon-jump",
    label: "Pokémon Jump",
    icon: { kind: "pokemon", dex: 3, fallback: "🌿" },
    description: "Maior pontuação no Pokémon Jump.",
    include: (stats) => stats.pokemonJump > 0,
    compare: desc((stats) => stats.pokemonJump),
    value: (stats) => thousands(stats.pokemonJump) + " pts",
    short: (stats) => thousands(stats.pokemonJump),
  },
  {
    id: "dodrio",
    label: "Dodrio Berry Picking",
    icon: { kind: "pokemon", dex: 85, fallback: "🐦" },
    description: "Maior pontuação no Dodrio Berry Picking.",
    include: (stats) => stats.dodrio > 0,
    compare: desc((stats) => stats.dodrio),
    value: (stats) => thousands(stats.dodrio) + " pts",
    short: (stats) => thousands(stats.dodrio),
  },
  {
    id: "berry-crush",
    label: "Berry Crush",
    icon: { kind: "item", name: "oran-berry", fallback: "🫐" },
    description: "Apertos por segundo mais rápidos no Berry Crush.",
    include: (stats) => stats.berryCrush > 0,
    compare: desc((stats) => stats.berryCrush),
    value: (stats) => pressingSpeedText(stats.berryCrush) + "/s",
    short: (stats) => pressingSpeedText(stats.berryCrush) + "/s",
  },
  {
    id: "chat-week",
    label: "Conversa da semana",
    icon: { kind: "item", name: "orange-mail", fallback: "💬" },
    description: "Mais pontos de conversa no chat deste servidor nesta semana (o pódio ganha prêmio na segunda).",
    include: (stats) => (stats.chatWeek ?? 0) > 0,
    compare: desc((stats) => stats.chatWeek ?? 0),
    value: (stats) => plural(stats.chatWeek ?? 0, "ponto", "pontos"),
    short: (stats) => thousands(stats.chatWeek ?? 0),
  },
  {
    id: "season",
    label: "Temporada",
    icon: { kind: "item", name: "master-ball", fallback: "🏆" },
    description: "Pontos da temporada deste mês: capturas, treinadores, missões, conquistas e mais (o pódio ganha prêmio no dia 1º).",
    include: (stats) => (stats.season ?? 0) > 0,
    compare: desc((stats) => stats.season ?? 0),
    value: (stats) => plural(stats.season ?? 0, "ponto", "pontos"),
    short: (stats) => thousands(stats.season ?? 0),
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
