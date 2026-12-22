import { and, desc, eq, lt, sql } from "drizzle-orm";
import type { ChatDay } from "../../modules/chat/rules.js";
import { afterCommit } from "../atomic.js";
import type { Database } from "../client.js";
import { chatAwards, chatPlayers, chatWeeks } from "../schema.js";

export interface ChatWeekRow {
  userId: string;
  points: number;
  channelId: string;
}

/** A conversa como motor: a sequência de cada jogador e os pontos da semana em cada servidor. */
export class ChatRepository {
  /** Chamado quando alguém soma pontos (o site atualiza o placar da semana). */
  onPoints: ((userId: string) => void) | undefined;

  constructor(private readonly db: Database) {}

  async player(userId: string): Promise<ChatDay | undefined> {
    const row = await this.db.query.chatPlayers.findFirst({ where: eq(chatPlayers.userId, userId) });
    if (!row) return undefined;
    const { userId: _userId, ...day } = row;
    return day;
  }

  async savePlayer(userId: string, day: ChatDay): Promise<void> {
    await this.db.insert(chatPlayers).values({ userId, ...day }).onConflictDoUpdate({ target: chatPlayers.userId, set: day });
  }

  /** Soma pontos na semana deste servidor (o canal fica sendo o da última mensagem). */
  async addPoints(guildId: string, week: string, userId: string, points: number, channelId: string): Promise<void> {
    await this.db
      .insert(chatWeeks)
      .values({ guildId, week, userId, points, channelId })
      .onConflictDoUpdate({ target: [chatWeeks.guildId, chatWeeks.week, chatWeeks.userId], set: { points: sql`${chatWeeks.points} + ${points}`, channelId } });
    afterCommit(() => this.onPoints?.(userId));
  }

  /** Os pontos de uma pessoa na semana, em cada servidor. */
  async pointsOf(userId: string, week: string): Promise<{ guildId: string; points: number }[]> {
    return this.db
      .select({ guildId: chatWeeks.guildId, points: chatWeeks.points })
      .from(chatWeeks)
      .where(and(eq(chatWeeks.userId, userId), eq(chatWeeks.week, week)));
  }

  /** Os pontos da semana no servidor, do maior para o menor. */
  async week(guildId: string, week: string): Promise<ChatWeekRow[]> {
    return this.db
      .select({ userId: chatWeeks.userId, points: chatWeeks.points, channelId: chatWeeks.channelId })
      .from(chatWeeks)
      .where(and(eq(chatWeeks.guildId, guildId), eq(chatWeeks.week, week)))
      .orderBy(desc(chatWeeks.points), chatWeeks.userId);
  }

  /** Semanas que já acabaram (antes de `current`) e ainda não foram premiadas. */
  async unpaid(current: string): Promise<{ guildId: string; week: string }[]> {
    const rows = await this.db
      .selectDistinct({ guildId: chatWeeks.guildId, week: chatWeeks.week })
      .from(chatWeeks)
      .leftJoin(chatAwards, and(eq(chatAwards.guildId, chatWeeks.guildId), eq(chatAwards.week, chatWeeks.week)))
      .where(and(lt(chatWeeks.week, current), sql`${chatAwards.week} IS NULL`));
    return rows.sort((a, b) => (a.week === b.week ? (a.guildId < b.guildId ? -1 : 1) : a.week < b.week ? -1 : 1));
  }

  /** Marca a semana como premiada; false se outro já marcou (não paga duas vezes). */
  async markPaid(guildId: string, week: string, now = Date.now()): Promise<boolean> {
    const result = await this.db.insert(chatAwards).values({ guildId, week, awardedAt: new Date(now) }).onConflictDoNothing().returning({ week: chatAwards.week });
    return result.length > 0;
  }
}
