import { eq, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import { teamBattles, type TeamBattleRow } from "../schema.js";

export class TeamBattleRepository {
  constructor(private readonly db: Database) {}

  async get(id: string): Promise<TeamBattleRow | undefined> {
    return this.db.query.teamBattles.findFirst({ where: eq(teamBattles.id, id) });
  }

  /** Sala ou batalha de que o jogador participa (no máximo uma). */
  async findByUser(userId: string): Promise<TeamBattleRow | undefined> {
    return this.db.query.teamBattles.findFirst({ where: sql`EXISTS (SELECT 1 FROM json_array_elements(${teamBattles.players}) AS player(value) WHERE player.value ->> 'userId' = ${userId})` });
  }

  /** As salas e batalhas entre jogadores de um servidor (a tela de comunicação sem fio conta quem está batalhando). */
  async inGuild(guildId: string): Promise<TeamBattleRow[]> {
    return this.db.query.teamBattles.findMany({ where: eq(teamBattles.guildId, guildId) });
  }

  async save(row: TeamBattleRow): Promise<void> {
    await this.db
      .insert(teamBattles)
      .values(row)
      .onConflictDoUpdate({
        target: teamBattles.id,
        set: {
          channelId: row.channelId,
          messageId: row.messageId,
          status: row.status,
          players: row.players,
          state: row.state,
          log: row.log,
          updatedAt: row.updatedAt,
        },
      });
  }

  /** A mensagem da sala, sem mexer no resto: alguém pode ter ficado pronto (ou saído) antes de ela chegar. */
  async setMessage(id: string, messageId: string): Promise<void> {
    await this.db.update(teamBattles).set({ messageId }).where(eq(teamBattles.id, id));
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(teamBattles).where(eq(teamBattles.id, id));
  }
}
