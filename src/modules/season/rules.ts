import type { Activity } from "../activity/activity.js";
import { dayKey, dayStart, type ChatReward } from "../chat/rules.js";
import type { ProgressEvent } from "../missions/rules.js";

/**
 * A temporada: o ranking do mês (horário de Brasília) por pontos que o jogo dá, que zera no dia 1º e premia o pódio de
 * cada servidor. Regras puras.
 */

/** A temporada é o mês (AAAA-MM) em Brasília. */
export function seasonKey(now: number): string {
  return dayKey(now).slice(0, 7);
}

/** A temporada seguinte (AAAA-MM). */
export function nextSeason(season: string): string {
  const [year, month] = season.split("-").map(Number) as [number, number];
  return month === 12 ? year + 1 + "-01" : year + "-" + String(month + 1).padStart(2, "0");
}

/** Quando a temporada acaba: o dia 1º do mês seguinte, meia-noite de Brasília. */
export function seasonEnd(season: string): number {
  return dayStart(nextSeason(season) + "-01");
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "dezembro de 2026". */
export function seasonName(season: string): string {
  const [year, month] = season.split("-").map(Number) as [number, number];
  return MONTHS[month - 1] + " de " + year;
}

/** Quanto cada coisa vale na temporada. */
export const SEASON_POINTS = {
  caught: 1,
  shiny: 10,
  trainerWin: 2,
  hatched: 3,
  evolved: 2,
  mission: 5,
  achievement: 10,
  badge: 15,
  hallOfFame: 30,
  linkWin: 5,
  linkDraw: 2,
  /** capturar ou derrotar o Pokémon do servidor (Aparição) */
  sighting: 15,
  /** tirar HP dele sem ser quem terminou */
  sightingHelp: 3,
} as const;

/** As linhas do quadro de pontos (o .temporada e o site). */
export const SEASON_TABLE: { label: string; points: number }[] = [
  { label: "Capturar um Pokémon", points: SEASON_POINTS.caught },
  { label: "Capturar um shiny (a mais)", points: SEASON_POINTS.shiny },
  { label: "Vencer um treinador", points: SEASON_POINTS.trainerWin },
  { label: "Evoluir um Pokémon", points: SEASON_POINTS.evolved },
  { label: "Chocar um ovo", points: SEASON_POINTS.hatched },
  { label: "Cumprir uma missão", points: SEASON_POINTS.mission },
  { label: "Vencer uma batalha contra outro jogador", points: SEASON_POINTS.linkWin },
  { label: "Empatar uma batalha contra outro jogador", points: SEASON_POINTS.linkDraw },
  { label: "Desbloquear uma conquista", points: SEASON_POINTS.achievement },
  { label: "Ganhar uma insígnia", points: SEASON_POINTS.badge },
  { label: "Entrar no Hall of Fame", points: SEASON_POINTS.hallOfFame },
  { label: "Capturar ou derrotar o Pokémon de uma aparição", points: SEASON_POINTS.sighting },
  { label: "Ajudar a tirar o HP do Pokémon de uma aparição", points: SEASON_POINTS.sightingHelp },
];

/** Os pontos de um acontecimento das missões (capturas, treinadores, ovos e evoluções). */
export function progressPoints(event: ProgressEvent): number {
  switch (event.kind) {
    case "caught":
      return SEASON_POINTS.caught + (event.shiny ? SEASON_POINTS.shiny : 0);
    case "trainer-win":
      return SEASON_POINTS.trainerWin;
    case "hatched":
      return SEASON_POINTS.hatched;
    case "evolved":
      return SEASON_POINTS.evolved;
    default:
      return 0;
  }
}

/** Os pontos do que só passa pelo canal de atividade (insígnia, Hall of Fame e batalha entre jogadores), por jogador. */
export function activityPoints(event: Activity): { userId: string; points: number }[] {
  switch (event.kind) {
    case "badge":
      return [{ userId: event.userId, points: SEASON_POINTS.badge }];
    case "hall-of-fame":
      return [{ userId: event.userId, points: SEASON_POINTS.hallOfFame }];
    case "link-battle":
      return event.draw ? [...event.winners, ...event.losers].map((userId) => ({ userId, points: SEASON_POINTS.linkDraw })) : event.winners.map((userId) => ({ userId, points: SEASON_POINTS.linkWin }));
    default:
      return [];
  }
}

/** Pontos mínimos na temporada para entrar no pódio. */
export const SEASON_MIN_POINTS = 50;
export const SEASON_PRIZES: ChatReward[] = [
  { money: 30_000, items: [{ item: "rare-candy", quantity: 5 }] },
  { money: 15_000, items: [{ item: "rare-candy", quantity: 3 }] },
  { money: 7_500, items: [{ item: "rare-candy", quantity: 2 }] },
];

/** O pódio da temporada: os 3 com mais pontos (com o mínimo); empate fica com quem chegou antes (a ordem dada). */
export function seasonWinners<T extends { points: number }>(rows: T[]): (T & { place: number; prize: ChatReward })[] {
  return [...rows]
    .filter((row) => row.points >= SEASON_MIN_POINTS)
    .sort((a, b) => b.points - a.points)
    .slice(0, SEASON_PRIZES.length)
    .map((row, index) => ({ ...row, place: index + 1, prize: SEASON_PRIZES[index]! }));
}
