import { and, eq, sql } from "drizzle-orm";
import type { MissionProgress } from "../../modules/missions/rules.js";
import { afterCommit } from "../atomic.js";
import { selectRows, type Database } from "../client.js";
import { achievements, missions } from "../schema.js";

/** O progresso das missões de cada período e as conquistas desbloqueadas. */
export class MissionRepository {
  /** Avisa quando o progresso muda (o site mostra as missões no mapa). */
  onSave: ((userId: string) => void) | undefined;

  constructor(private readonly db: Database) {}

  async get(userId: string, period: string): Promise<MissionProgress> {
    const row = await this.db.query.missions.findFirst({ where: and(eq(missions.userId, userId), eq(missions.period, period)) });
    return { progress: row?.progress ?? {}, done: row?.done ?? [] };
  }

  async save(userId: string, period: string, value: MissionProgress): Promise<void> {
    await this.db
      .insert(missions)
      .values({ userId, period, progress: value.progress, done: value.done })
      .onConflictDoUpdate({ target: [missions.userId, missions.period], set: { progress: value.progress, done: value.done } });
    afterCommit(() => this.onSave?.(userId));
  }

  /** Missões cumpridas no total (todos os períodos). */
  async completed(userId: string): Promise<number> {
    const [row] = await selectRows<{ total: string | number | null }>(this.db, sql`SELECT SUM(json_array_length(${missions.done})) AS total FROM ${missions} WHERE ${missions.userId} = ${userId}`);
    return Number(row?.total ?? 0);
  }

  async achievements(userId: string): Promise<{ id: string; at: Date }[]> {
    return this.db.select({ id: achievements.id, at: achievements.at }).from(achievements).where(eq(achievements.userId, userId)).orderBy(achievements.at);
  }

  /** Devolve só as que entraram agora (a que outra checagem já guardou não volta). */
  async unlock(userId: string, ids: string[], now = Date.now()): Promise<string[]> {
    if (!ids.length) return [];
    const inserted = await this.db
      .insert(achievements)
      .values(ids.map((id) => ({ userId, id, at: new Date(now) })))
      .onConflictDoNothing()
      .returning({ id: achievements.id });
    return inserted.map((row) => row.id);
  }
}
