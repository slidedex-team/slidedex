import { and, eq, gte, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import { saveKey } from "../saves.js";
import { bagItems } from "../schema.js";

/** Prefixo das linhas que ainda vão para o PC de itens (não aparecem na mochila). */
const PC_INBOX = "pc:";

export class BagRepository {
  constructor(private readonly db: Database) {}

  async get(userId: string): Promise<Record<string, number>> {
    const rows = await this.db.select().from(bagItems).where(eq(bagItems.userId, saveKey(userId)));
    return Object.fromEntries(rows.filter((row) => row.quantity > 0 && !row.item.startsWith(PC_INBOX)).map((row) => [row.item, row.quantity]));
  }

  /** Prêmios do bot que não couberam na mochila e esperam a próxima gravação do jogo para entrar no PC de itens. */
  async pcInbox(userId: string): Promise<Record<string, number>> {
    const rows = await this.db.select().from(bagItems).where(eq(bagItems.userId, saveKey(userId)));
    return Object.fromEntries(rows.filter((row) => row.quantity > 0 && row.item.startsWith(PC_INBOX)).map((row) => [row.item.slice(PC_INBOX.length), row.quantity]));
  }

  async addPcInbox(userId: string, item: string, quantity: number): Promise<void> {
    await this.add(userId, PC_INBOX + item, quantity);
  }

  async takePcInbox(userId: string, item: string, quantity: number): Promise<boolean> {
    return this.take(userId, PC_INBOX + item, quantity);
  }

  async add(userId: string, item: string, quantity: number): Promise<void> {
    if (quantity <= 0) return;
    await this.db
      .insert(bagItems)
      .values({ userId: saveKey(userId), item, quantity })
      .onConflictDoUpdate({ target: [bagItems.userId, bagItems.item], set: { quantity: sql`LEAST(${bagItems.quantity} + ${quantity}, 999)` } });
  }

  async take(userId: string, item: string, quantity: number): Promise<boolean> {
    const rows = await this.db
      .update(bagItems)
      .set({ quantity: sql`${bagItems.quantity} - ${quantity}` })
      .where(and(eq(bagItems.userId, saveKey(userId)), eq(bagItems.item, item), gte(bagItems.quantity, quantity)))
      .returning({ quantity: bagItems.quantity });
    if (rows.length === 0) return false;
    // só apaga se continuar zerado (um add ao mesmo tempo não some)
    if (rows[0]!.quantity === 0) await this.db.delete(bagItems).where(and(eq(bagItems.userId, saveKey(userId)), eq(bagItems.item, item), eq(bagItems.quantity, 0)));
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
          .where(and(eq(bagItems.userId, saveKey(userId)), eq(bagItems.item, item)));
      }
      await tx.delete(bagItems).where(and(eq(bagItems.userId, saveKey(userId)), eq(bagItems.quantity, 0)));
    });
  }
}
