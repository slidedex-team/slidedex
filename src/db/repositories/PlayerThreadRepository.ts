import { and, eq } from "drizzle-orm";
import type { Database } from "../client.js";
import { playerThreads, type PlayerThreadRow } from "../schema.js";

/** O tópico de jogo de cada jogador em cada servidor ("Jogo de <username>"). */
export class PlayerThreadRepository {
  private readonly cache = new Map<string, PlayerThreadRow | null>();

  constructor(private readonly db: Database) {}

  async get(guildId: string, userId: string): Promise<PlayerThreadRow | undefined> {
    const key = guildId + ":" + userId;
    if (this.cache.has(key)) return this.cache.get(key) ?? undefined;
    const row = await this.db.query.playerThreads.findFirst({ where: and(eq(playerThreads.guildId, guildId), eq(playerThreads.userId, userId)) });
    this.cache.set(key, row ?? null);
    return row;
  }

  async set(guildId: string, userId: string, threadId: string, parentId: string): Promise<void> {
    const row = { guildId, userId, threadId, parentId, updatedAt: new Date() };
    await this.db.insert(playerThreads).values(row).onConflictDoUpdate({ target: [playerThreads.guildId, playerThreads.userId], set: { threadId, parentId, updatedAt: row.updatedAt } });
    this.cache.set(guildId + ":" + userId, row);
  }

  /** De quem é o tópico (undefined: não é tópico de jogo). */
  async owner(threadId: string): Promise<string | undefined> {
    for (const row of this.cache.values()) if (row?.threadId === threadId) return row.userId;
    return (await this.db.query.playerThreads.findFirst({ where: eq(playerThreads.threadId, threadId) }))?.userId;
  }
}
