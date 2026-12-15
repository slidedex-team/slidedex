import { and, eq, gte, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import { trainers, type TrainerRow } from "../schema.js";

/** Pausa maior que isso não conta como tempo de jogo (o jogador saiu). */
export const PLAY_GAP_MS = 120_000;

export class TrainerRepository {
  constructor(private readonly db: Database) {}

  async find(userId: string): Promise<TrainerRow | undefined> {
    return this.db.query.trainers.findFirst({ where: eq(trainers.userId, userId) });
  }

  async create(userId: string, ids: { trainerId: number; secretId: number }, profile: TrainerProfile): Promise<TrainerRow> {
    const [row] = await this.db
      .insert(trainers)
      .values({ userId, trainerId: ids.trainerId, secretId: ids.secretId, gender: profile.gender, clockOffset: profile.clockOffset, createdAt: new Date() })
      .onConflictDoNothing()
      .returning();
    return row ?? (await this.find(userId))!;
  }

  /** Marca uma ação do jogador: o tempo desde a anterior entra no tempo de jogo se a pausa foi curta. */
  async touch(userId: string, now = Date.now()): Promise<void> {
    await this.db
      .update(trainers)
      .set({
        playMs: sql`${trainers.playMs} + CASE WHEN ${trainers.lastActiveAt} IS NOT NULL AND ${now} - ${trainers.lastActiveAt} BETWEEN 0 AND ${PLAY_GAP_MS} THEN ${now} - ${trainers.lastActiveAt} ELSE 0 END`,
        lastActiveAt: now,
      })
      .where(eq(trainers.userId, userId));
  }

  async select(userId: string, pokemonId: number | null): Promise<void> {
    await this.db.update(trainers).set({ selectedPokemonId: pokemonId }).where(eq(trainers.userId, userId));
  }

  async setProfile(userId: string, profile: TrainerProfile): Promise<void> {
    await this.db.update(trainers).set(profile).where(eq(trainers.userId, userId));
  }

  async setClock(userId: string, clockOffset: number): Promise<void> {
    await this.db.update(trainers).set({ clockOffset }).where(eq(trainers.userId, userId));
  }

  async spend(userId: string, amount: number): Promise<boolean> {
    const rows = await this.db
      .update(trainers)
      .set({ money: sql`${trainers.money} - ${amount}` })
      .where(and(eq(trainers.userId, userId), gte(trainers.money, amount)))
      .returning({ money: trainers.money });
    return rows.length > 0;
  }

  /** Só para os comandos do dono do bot: o dinheiro vira esse valor (0 a 999.999). */
  async setMoney(userId: string, amount: number): Promise<void> {
    await this.db.update(trainers).set({ money: Math.max(0, Math.min(999_999, Math.floor(amount))) }).where(eq(trainers.userId, userId));
  }

  async earn(userId: string, amount: number): Promise<void> {
    await this.db
      .update(trainers)
      .set({ money: sql`min(${trainers.money} + ${amount}, 999999)` })
      .where(eq(trainers.userId, userId));
  }

  async reserveIndex(userId: string): Promise<number> {
    const [row] = await this.db
      .update(trainers)
      .set({ nextIndex: sql`${trainers.nextIndex} + 1` })
      .where(eq(trainers.userId, userId))
      .returning({ next: trainers.nextIndex });
    if (!row) throw new Error(`Treinador ${userId} não existe`);
    return row.next - 1;
  }
}

export interface TrainerProfile {
  gender: "male" | "female";
  /** Minutos somados à hora real (UTC) para dar a hora do relógio do jogo. */
  clockOffset: number;
}

export function otIdOf(trainer: Pick<TrainerRow, "trainerId" | "secretId">): number {
  return ((trainer.secretId << 16) | trainer.trainerId) >>> 0;
}
