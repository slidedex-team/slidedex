import { eq } from "drizzle-orm";
import type { Database } from "../client.js";
import { saveKey, saveOwner } from "../saves.js";
import { battles, type BattleRow } from "../schema.js";

export class BattleRepository {
  constructor(private readonly db: Database) {}

  async get(userId: string): Promise<BattleRow | undefined> {
    const row = await this.db.query.battles.findFirst({ where: eq(battles.userId, saveKey(userId)) });
    return row && { ...row, userId: saveOwner(row.userId) };
  }

  async save(row: BattleRow): Promise<void> {
    await this.db
      .insert(battles)
      .values({ ...row, userId: saveKey(row.userId) })
      .onConflictDoUpdate({
        target: battles.userId,
        set: { guildId: row.guildId, channelId: row.channelId, messageId: row.messageId, partyIds: row.partyIds, state: row.state, log: row.log, updatedAt: row.updatedAt },
      });
  }

  /** A mensagem em que a batalha está, sem mexer no resto: a batalha pode já ter andado (ou acabado) quando ela chega. */
  async setMessage(userId: string, message: { messageId: string | null; channelId?: string }): Promise<void> {
    await this.db.update(battles).set(message).where(eq(battles.userId, saveKey(userId)));
  }

  async delete(userId: string): Promise<void> {
    await this.db.delete(battles).where(eq(battles.userId, saveKey(userId)));
  }
}
