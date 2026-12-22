import { eq, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import { accessList, type AccessRow } from "../schema.js";

/** A lista de quem pode usar o SlideDex no teste fechado e a waitlist. */
export class AccessRepository {
  constructor(private readonly db: Database) {}

  all(): Promise<AccessRow[]> {
    return this.db.select().from(accessList);
  }

  /** A decisão do dono sobre um id (cria a linha de quem nunca pediu). */
  async decide(userId: string, status: "allowed" | "refused" | "removed", by: string, at: Date): Promise<AccessRow> {
    const [row] = await this.db
      .insert(accessList)
      .values({ userId, status, decidedAt: at, decidedBy: by })
      .onConflictDoUpdate({ target: accessList.userId, set: { status, decidedAt: at, decidedBy: by } })
      .returning();
    return row!;
  }

  /** Entra na waitlist com o próximo número; quem já está na tabela (em qualquer situação) fica como está. */
  async join(userId: string, name: string, reason: string, at: Date): Promise<AccessRow> {
    const number = sql<number>`(SELECT COALESCE(MAX("number"), 0) + 1 FROM "access_list")`;
    const [created] = await this.db.insert(accessList).values({ userId, status: "waiting", number, name, reason, requestedAt: at }).onConflictDoNothing().returning();
    if (created) return created;
    const [row] = await this.db.select().from(accessList).where(eq(accessList.userId, userId));
    return row!;
  }
}
