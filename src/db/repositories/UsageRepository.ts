import { and, countDistinct, desc, gte, lte, sql, sum } from "drizzle-orm";
import type { Database } from "../client.js";
import { usageCounts, usageUsers } from "../schema.js";

/** O uso do bot por dia: as contagens de cada comando, botão e pedido do site, e quem usou algo em cada dia. */
export class UsageRepository {
  constructor(private readonly db: Database) {}

  /** Soma as contagens (sem chave repetida na lista) e marca quem usou em cada dia. */
  async add(counts: { day: string; key: string; count: number }[], users: { day: string; userId: string }[]): Promise<void> {
    if (counts.length) await this.db.insert(usageCounts).values(counts).onConflictDoUpdate({ target: [usageCounts.day, usageCounts.key], set: { count: sql`${usageCounts.count} + excluded.count` } });
    if (users.length) await this.db.insert(usageUsers).values(users).onConflictDoNothing();
  }

  /** O total de cada chave entre os dois dias (inclusive), do mais usado para o menos. */
  async totals(from: string, to: string): Promise<{ key: string; count: number }[]> {
    const total = sum(usageCounts.count).mapWith(Number);
    const rows = await this.db.select({ key: usageCounts.key, count: total }).from(usageCounts).where(and(gte(usageCounts.day, from), lte(usageCounts.day, to))).groupBy(usageCounts.key).orderBy(desc(total), usageCounts.key);
    return rows.map((row) => ({ key: row.key, count: row.count ?? 0 }));
  }

  /** Quantas pessoas usaram algo em cada dia do período. */
  async activeByDay(from: string, to: string): Promise<{ day: string; users: number }[]> {
    const users = countDistinct(usageUsers.userId).mapWith(Number);
    return this.db.select({ day: usageUsers.day, users }).from(usageUsers).where(and(gte(usageUsers.day, from), lte(usageUsers.day, to))).groupBy(usageUsers.day).orderBy(usageUsers.day);
  }

  /** Quantas pessoas diferentes usaram algo no período. */
  async activeUsers(from: string, to: string): Promise<number> {
    const [row] = await this.db.select({ users: countDistinct(usageUsers.userId).mapWith(Number) }).from(usageUsers).where(and(gte(usageUsers.day, from), lte(usageUsers.day, to)));
    return row?.users ?? 0;
  }
}
