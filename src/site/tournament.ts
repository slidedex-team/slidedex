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

export type TournamentView = Omit<SiteTournament, "nomes"> & { jogadores: Record<string, TournamentPlayerView> };

/** O torneio para quem é do servidor dele: os nomes vêm do servidor (quem vê está nele) e o boneco do jogo no site. */
export function tournamentView(players: PlayerStore, tournament: SiteTournament): TournamentView {
  const { nomes, ...rest } = tournament;
  const jogadores: Record<string, TournamentPlayerView> = {};
  for (const userId of tournament.players) {
    const record = players.get(userId);
    const visual = record ? visualOf(record) : undefined;
    jogadores[userId] = { nome: nomes[userId] ?? record?.name ?? "Treinador", menina: record?.female ?? false, ...(visual ? { visual } : {}), ...(record?.name ? { perfil: record.name } : {}) };
  }
  return { ...rest, jogadores };
}
