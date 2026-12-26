import type { SiteTournament } from "../modules/site/SiteSync.js";
import type { PlayerStore } from "./players.js";
import { visualOf } from "./players.js";

/** Quem joga o torneio, como a página mostra: o nome no servidor, o boneco e o link do perfil (se tem jogo no site). */
export interface TournamentPlayerView {
  nome: string;
  menina: boolean;
  visual?: string;
  perfil?: string;
}

export type TournamentView = Omit<SiteTournament, "nomes" | "guildId"> & { jogadores: Record<string, TournamentPlayerView> };

/**
 * O torneio para quem é do servidor dele: os nomes vêm do servidor (quem vê está nele) e o boneco do jogo no site. Cada
 * pessoa vai com a chave pública dela (publicId): o ID do Discord e o do servidor não saem do site.
 */
export function tournamentView(players: PlayerStore, tournament: SiteTournament, publicId: (userId: string) => string): TournamentView {
  const { nomes, guildId: _guildId, champion, runnerUp, ...rest } = tournament;
  const jogadores: Record<string, TournamentPlayerView> = {};
  for (const userId of tournament.players) {
    const record = players.get(userId);
    const visual = record ? visualOf(record) : undefined;
    jogadores[publicId(userId)] = { nome: nomes[userId] ?? record?.name ?? "Treinador", menina: record?.female ?? false, ...(visual ? { visual } : {}), ...(record?.name ? { perfil: record.name } : {}) };
  }
  return {
    ...rest,
    ...(champion ? { champion: publicId(champion) } : {}),
    ...(runnerUp ? { runnerUp: publicId(runnerUp) } : {}),
    players: tournament.players.map(publicId),
    rounds: tournament.rounds.map((round) => round.map((match) => ({ ...match, a: publicId(match.a), b: match.b && publicId(match.b), ...(match.winner ? { winner: publicId(match.winner) } : {}), ready: match.ready.map(publicId) }))),
    jogadores,
  };
}
