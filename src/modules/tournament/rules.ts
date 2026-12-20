/**
 * O Torneio do servidor: um admin abre as inscrições, quem quer entra, e na hora marcada começa a eliminação simples,
 * 1 contra 1, com o time de cada um no nível 50. Cada rodada tem 24 horas: quem não jogou no prazo perde por W.O.
 */
export interface Match {
  a: string;
  /** null: ninguém para enfrentar nesta rodada (passa direto) */
  b: string | null;
  /** quem passou (null: os dois saíram); ausente: ainda não jogaram */
  winner?: string | null;
  how?: "batalha" | "wo" | "bye" | "sorteio" | "ninguem";
  /** quem já chamou a batalha (o .torneio jogar): conta no W.O. */
  ready: string[];
}

export interface Tournament {
  id: string;
  guildId: string;
  channelId: string;
  openedBy: string;
  status: "inscricoes" | "andamento" | "fim";
  createdAt: number;
  /** quando as inscrições fecham e a primeira rodada começa */
  closesAt: number;
  players: string[];
  rounds: Match[][];
  /** o prazo da rodada de agora */
  deadline?: number;
  champion?: string;
  runnerUp?: string;
  endedAt?: number;
  /** cancelado por um admin, ou por falta de gente */
  cancelled?: boolean;
}

export const ROUND_MS = 24 * 3_600_000;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 32;
export const TOURNAMENT_LEVEL = 50;
/** Horas de inscrição: 2 se não disser, de meia hora a 2 dias. */
export const DEFAULT_SIGNUP_HOURS = 2;
export const SIGNUP_HOURS: readonly [number, number] = [0.5, 48];

export const PRIZES = {
  champion: { money: 20_000, points: 30 },
  runnerUp: { money: 8_000, points: 10 },
} as const;

/** A rodada: os jogadores embaralhados, em pares; com número ímpar, o último passa direto. */
export function pairRound(players: readonly string[], roll: () => number = Math.random): Match[] {
  const order = [...players];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(roll() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return pairInOrder(order);
}

/** Da segunda rodada em diante a chave segue a ordem: o vencedor do jogo 1 pega o do jogo 2, e assim por diante. */
export function pairInOrder(order: readonly string[]): Match[] {
  const matches: Match[] = [];
  for (let i = 0; i < order.length; i += 2) {
    const a = order[i]!;
    const b = order[i + 1];
    matches.push(b ? { a, b, ready: [] } : { a, b: null, winner: a, how: "bye", ready: [] });
  }
  return matches;
}

export function currentRound(tournament: Tournament): Match[] {
  return tournament.rounds[tournament.rounds.length - 1] ?? [];
}

/** A partida que falta jogar de alguém na rodada de agora. */
export function pendingMatch(tournament: Tournament, userId: string): Match | undefined {
  if (tournament.status !== "andamento") return undefined;
  return currentRound(tournament).find((match) => match.winner === undefined && (match.a === userId || match.b === userId));
}

export function opponentOf(match: Match, userId: string): string | null {
  return match.a === userId ? match.b : match.a;
}

/** O nome da rodada pelo número de jogadores nela. */
export function roundName(matches: number, index: number): string {
  if (matches === 1) return "Final";
  if (matches === 2) return "Semifinal";
  if (matches <= 4) return "Quartas de final";
  return index + 1 + "ª rodada";
}

/** Começa a primeira rodada (com pelo menos 2 inscritos; com menos, o torneio é cancelado). */
export function startTournament(tournament: Tournament, now: number, roll: () => number = Math.random): Tournament {
  if (tournament.players.length < MIN_PLAYERS) return { ...tournament, status: "fim", cancelled: true, endedAt: now };
  return advance({ ...tournament, status: "andamento", rounds: [pairRound(tournament.players, roll)], deadline: now + ROUND_MS }, now);
}

/** Uma batalha do torneio acabou: o vencedor passa e, com a rodada completa, vem a próxima (ou o campeão). */
export function recordWin(tournament: Tournament, winner: string, loser: string, now: number): Tournament | undefined {
  const match = pendingMatch(tournament, winner);
  if (!match || opponentOf(match, winner) !== loser) return undefined;
  const rounds = tournament.rounds.map((round, index) => (index === tournament.rounds.length - 1 ? round.map((entry) => (entry === match ? { ...entry, winner, how: "batalha" as const } : entry)) : round));
  return advance({ ...tournament, rounds }, now);
}

/** Marca que alguém chamou a batalha (vale no W.O.). */
export function markReady(tournament: Tournament, userId: string): Tournament {
  const match = pendingMatch(tournament, userId);
  if (!match || match.ready.includes(userId)) return tournament;
  const rounds = tournament.rounds.map((round, index) => (index === tournament.rounds.length - 1 ? round.map((entry) => (entry === match ? { ...entry, ready: [...entry.ready, userId] } : entry)) : round));
  return { ...tournament, rounds };
}

/**
 * O prazo da rodada passou: quem chamou a batalha passa por W.O.; se os dois chamaram e não terminaram, sorteio; se
 * nenhum chamou, os dois saem.
 */
export function closeRound(tournament: Tournament, now: number, roll: () => number = Math.random): Tournament {
  if (tournament.status !== "andamento" || !tournament.deadline || now < tournament.deadline) return tournament;
  const round = currentRound(tournament).map((match): Match => {
    if (match.winner !== undefined) return match;
    const ready = match.ready.filter((userId) => userId === match.a || userId === match.b);
    if (ready.length === 1) return { ...match, winner: ready[0]!, how: "wo" };
    if (ready.length === 2) return { ...match, winner: roll() < 0.5 ? match.a : match.b, how: "sorteio" };
    return { ...match, winner: null, how: "ninguem" };
  });
  return advance({ ...tournament, rounds: [...tournament.rounds.slice(0, -1), round] }, now);
}

/** Com a rodada completa: a próxima (com prazo novo), ou o fim com o campeão e o vice. */
export function advance(tournament: Tournament, now: number): Tournament {
  const round = currentRound(tournament);
  if (tournament.status !== "andamento" || round.some((match) => match.winner === undefined)) return tournament;
  const winners = round.flatMap((match) => (match.winner ? [match.winner] : []));
  if (winners.length > 1) return { ...tournament, rounds: [...tournament.rounds, pairInOrder(winners)], deadline: now + ROUND_MS };
  const final = round.length === 1 ? round[0] : undefined;
  const runnerUp = final && final.winner && final.b && final.how !== "bye" ? opponentOf(final, final.winner) ?? undefined : undefined;
  return { ...tournament, status: "fim", endedAt: now, ...(winners[0] ? { champion: winners[0] } : {}), ...(runnerUp ? { runnerUp } : {}) };
}
