import { and, eq, gte, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import { bagItems } from "../schema.js";

export class BagRepository {
  constructor(private readonly db: Database) {}

  async get(userId: string): Promise<Record<string, number>> {
    const rows = await this.db.select().from(bagItems).where(eq(bagItems.userId, userId));
    return Object.fromEntries(rows.filter((row) => row.quantity > 0).map((row) => [row.item, row.quantity]));
  }

  async add(userId: string, item: string, quantity: number): Promise<void> {
    if (quantity <= 0) return;
    await this.db
      .insert(bagItems)
      .values({ userId, item, quantity })
      .onConflictDoUpdate({ target: [bagItems.userId, bagItems.item], set: { quantity: sql`LEAST(${bagItems.quantity} + ${quantity}, 999)` } });
  }

  async take(userId: string, item: string, quantity: number): Promise<boolean> {
    const rows = await this.db
      .update(bagItems)
      .set({ quantity: sql`${bagItems.quantity} - ${quantity}` })
      .where(and(eq(bagItems.userId, userId), eq(bagItems.item, item), gte(bagItems.quantity, quantity)))
      .returning({ quantity: bagItems.quantity });
    if (rows.length === 0) return false;
    // só apaga se continuar zerado (um add ao mesmo tempo não some)
    if (rows[0]!.quantity === 0) await this.db.delete(bagItems).where(and(eq(bagItems.userId, userId), eq(bagItems.item, item), eq(bagItems.quantity, 0)));
    return true;
  }

  /** Tira tudo de uma vez (numa transação: ou sai tudo ou nada). */
  async consume(userId: string, consumed: Record<string, number>): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const [item, quantity] of Object.entries(consumed)) {
        if (quantity <= 0) continue;
        await tx
          .update(bagItems)
          .set({ quantity: sql`GREATEST(${bagItems.quantity} - ${quantity}, 0)` })
          .where(and(eq(bagItems.userId, userId), eq(bagItems.item, item)));
      }
      await tx.delete(bagItems).where(and(eq(bagItems.userId, userId), eq(bagItems.quantity, 0)));
    });
  }
}
