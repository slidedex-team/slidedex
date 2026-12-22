import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { afterCommit } from "../atomic.js";
import type { Database } from "../client.js";
import { seasonAwards, seasonPoints } from "../schema.js";

export interface SeasonRow {
  userId: string;
  points: number;
}

/** A temporada: os pontos do mês de cada jogador e os pódios já premiados. */
export class SeasonRepository {
  /** Chamado quando alguém soma pontos (o site atualiza o ranking da temporada). */
  onPoints: ((userId: string) => void) | undefined;

  constructor(private readonly db: Database) {}

  async add(userId: string, season: string, points: number): Promise<void> {
    if (points <= 0) return;
    await this.db
      .insert(seasonPoints)
      .values({ userId, season, points })
      .onConflictDoUpdate({ target: [seasonPoints.userId, seasonPoints.season], set: { points: sql`${seasonPoints.points} + ${points}` } });
    afterCommit(() => this.onPoints?.(userId));
  }

  /** Os pontos de uma pessoa na temporada. */
  async of(userId: string, season: string): Promise<number> {
    const [row] = await this.db.select({ points: seasonPoints.points }).from(seasonPoints).where(and(eq(seasonPoints.userId, userId), eq(seasonPoints.season, season)));
    return row?.points ?? 0;
  }

  /** Os pontos de todo mundo na temporada, do maior para o menor. */
  async season(season: string): Promise<SeasonRow[]> {
    return this.db.select({ userId: seasonPoints.userId, points: seasonPoints.points }).from(seasonPoints).where(eq(seasonPoints.season, season)).orderBy(desc(seasonPoints.points), seasonPoints.userId);
  }

  /** As temporadas que já acabaram (antes de current) e têm pontos. */
  async finished(current: string): Promise<string[]> {
    const rows = await this.db.selectDistinct({ season: seasonPoints.season }).from(seasonPoints).where(lt(seasonPoints.season, current));
    return rows.map((row) => row.season).sort();
  }

  /** Se o servidor já teve o pódio da temporada. */
  async awarded(guildId: string, season: string): Promise<boolean> {
    const [row] = await this.db.select({ season: seasonAwards.season }).from(seasonAwards).where(and(eq(seasonAwards.guildId, guildId), eq(seasonAwards.season, season)));
    return Boolean(row);
  }

  /** Marca o pódio do servidor como feito; false se outro já marcou. */
  async markAwarded(guildId: string, season: string, now = Date.now()): Promise<boolean> {
    const result = await this.db.insert(seasonAwards).values({ guildId, season, awardedAt: new Date(now) }).onConflictDoNothing().returning({ season: seasonAwards.season });
    return result.length > 0;
  }

  /** Guarda o lugar do prêmio; false se a pessoa já foi premiada nessa temporada (em outro servidor). */
  async claimPlace(userId: string, season: string, place: number): Promise<boolean> {
    const result = await this.db
      .update(seasonPoints)
      .set({ place })
      .where(and(eq(seasonPoints.userId, userId), eq(seasonPoints.season, season), isNull(seasonPoints.place)))
      .returning({ place: seasonPoints.place });
    return result.length > 0;
  }

  /** Quantas vezes a pessoa ficou no pódio e quantas em 1º. */
  async podiums(userId: string): Promise<{ podiums: number; wins: number }> {
    const rows = await this.db.select({ place: seasonPoints.place }).from(seasonPoints).where(eq(seasonPoints.userId, userId));
    const places = rows.map((row) => row.place).filter((place): place is number => place !== null);
    return { podiums: places.length, wins: places.filter((place) => place === 1).length };
  }
}
