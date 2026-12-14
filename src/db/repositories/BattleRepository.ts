import { eq } from "drizzle-orm";
import type { Database } from "../client.js";
import { battles, type BattleRow } from "../schema.js";

export class BattleRepository {
  constructor(private readonly db: Database) {}

  async get(userId: string): Promise<BattleRow | undefined> {
    return this.db.query.battles.findFirst({ where: eq(battles.userId, userId) });
  }

  async save(row: BattleRow): Promise<void> {
    await this.db
      .insert(battles)
      .values(row)
      .onConflictDoUpdate({
        target: battles.userId,
        set: { guildId: row.guildId, channelId: row.channelId, messageId: row.messageId, partyIds: row.partyIds, state: row.state, log: row.log, updatedAt: row.updatedAt },
      });
  }

  async delete(userId: string): Promise<void> {
    await this.db.delete(battles).where(eq(battles.userId, userId));
  }
}
