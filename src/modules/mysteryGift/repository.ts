import { and, asc, count, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { mysteryGiftClaims, mysteryGifts, type MysteryGiftRow } from "../../db/schema.js";
import { isReceivable, type MysteryGift, type MysteryGiftKind, type MysteryGiftReward, type MysteryGiftStatus } from "./types.js";

function toGift(row: MysteryGiftRow): MysteryGift {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    title: row.title,
    subtitle: row.subtitle,
    body: row.body,
    background: row.background,
    reward: row.reward ?? null,
    validDays: row.validDays,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    publishedAt: row.publishedAt,
  };
}

export interface GiftDraft {
  kind: MysteryGiftKind;
  title: string;
  subtitle?: string;
  body?: string;
  background?: number;
  validDays?: number | null;
  createdBy: string;
}

export interface GiftPatch {
  title?: string;
  subtitle?: string;
  body?: string;
  background?: number;
  reward?: MysteryGiftReward | null;
  validDays?: number | null;
  status?: MysteryGiftStatus;
  publishedAt?: Date | null;
}

/** As distribuições do Mystery Gift e o que cada jogador recebeu (o cartão/notícia e o prêmio do entregador). */
export class MysteryGiftRepository {
  constructor(private readonly db: Database) {}

  async create(draft: GiftDraft, now = Date.now()): Promise<MysteryGift> {
    const [row] = await this.db
      .insert(mysteryGifts)
      .values({ kind: draft.kind, title: draft.title, subtitle: draft.subtitle ?? "", body: draft.body ?? "", background: draft.background ?? 0, validDays: draft.validDays ?? null, createdBy: draft.createdBy, createdAt: new Date(now) })
      .returning();
    return toGift(row!);
  }

  async find(id: number): Promise<MysteryGift | undefined> {
    const row = await this.db.query.mysteryGifts.findFirst({ where: eq(mysteryGifts.id, id) });
    return row && toGift(row);
  }

  async update(id: number, patch: GiftPatch): Promise<MysteryGift | undefined> {
    const [row] = await this.db.update(mysteryGifts).set(patch).where(eq(mysteryGifts.id, id)).returning();
    return row && toGift(row);
  }

  async remove(id: number): Promise<void> {
    await this.db.delete(mysteryGifts).where(and(eq(mysteryGifts.id, id), eq(mysteryGifts.status, "draft")));
  }

  /** As mais recentes primeiro (rascunhos, ativas e encerradas). */
  async list(limit = 25): Promise<MysteryGift[]> {
    const rows = await this.db.query.mysteryGifts.findMany({ orderBy: desc(mysteryGifts.id), limit });
    return rows.map(toGift);
  }

  /** As que dá para receber agora, da mais antiga para a mais nova. */
  async receivable(kind: MysteryGiftKind, now = Date.now()): Promise<MysteryGift[]> {
    const rows = await this.db.query.mysteryGifts.findMany({ where: and(eq(mysteryGifts.kind, kind), eq(mysteryGifts.status, "active")), orderBy: asc(mysteryGifts.publishedAt) });
    return rows.map(toGift).filter((gift) => isReceivable(gift, now));
  }

  /** Quais destas o jogador já recebeu. */
  async received(userId: string, giftIds: number[]): Promise<Set<number>> {
    if (!giftIds.length) return new Set();
    const rows = await this.db.select({ giftId: mysteryGiftClaims.giftId }).from(mysteryGiftClaims).where(and(eq(mysteryGiftClaims.userId, userId), inArray(mysteryGiftClaims.giftId, giftIds)));
    return new Set(rows.map((row) => row.giftId));
  }

  /** Recebeu o cartão/notícia (uma linha por jogador; receber de novo um cartão jogado fora não apaga a entrega). */
  async receive(userId: string, giftId: number, now = Date.now()): Promise<void> {
    await this.db.insert(mysteryGiftClaims).values({ giftId, userId, receivedAt: new Date(now) }).onConflictDoNothing();
  }

  async delivered(userId: string, giftId: number): Promise<boolean> {
    const row = await this.db.query.mysteryGiftClaims.findFirst({ where: and(eq(mysteryGiftClaims.userId, userId), eq(mysteryGiftClaims.giftId, giftId)) });
    return Boolean(row?.deliveredAt);
  }

  /** O entregador deu o prêmio: true só na primeira vez (a segunda chamada não entrega de novo). */
  async markDelivered(userId: string, giftId: number, now = Date.now()): Promise<boolean> {
    await this.receive(userId, giftId, now);
    const rows = await this.db
      .update(mysteryGiftClaims)
      .set({ deliveredAt: new Date(now) })
      .where(and(eq(mysteryGiftClaims.userId, userId), eq(mysteryGiftClaims.giftId, giftId), isNull(mysteryGiftClaims.deliveredAt)))
      .returning();
    return rows.length > 0;
  }

  async stats(giftId: number): Promise<{ received: number; delivered: number }> {
    const [received] = await this.db.select({ total: count() }).from(mysteryGiftClaims).where(eq(mysteryGiftClaims.giftId, giftId));
    const [delivered] = await this.db.select({ total: count() }).from(mysteryGiftClaims).where(and(eq(mysteryGiftClaims.giftId, giftId), isNotNull(mysteryGiftClaims.deliveredAt)));
    return { received: received?.total ?? 0, delivered: delivered?.total ?? 0 };
  }
}
