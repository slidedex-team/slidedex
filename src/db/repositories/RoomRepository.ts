import { and, eq, gt, inArray, lte, sql, type SQL } from "drizzle-orm";
import type { Database } from "../client.js";
import { rooms } from "../schema.js";

/** trade e minigame: salas; chat-rush: a Hora do Rush; config: ajustes do bot; union-chat: o bate-papo da Union Room; game-event: o evento que o dono do bot começou; game-event-aviso: os eventos já avisados; sighting e sighting-next: a aparição de cada servidor e quando vem a próxima; raid e raid-exp: a raid de cada servidor e a EXP que cada um ainda não recebeu; tournament: o torneio de cada servidor; tournament-win: os campeões; oak-limit: as perguntas de cada pessoa, servidor e do bot todo ao .oak (os limites); clock: qual instância do bot segura os relógios que pagam e anunciam; gift: os presentes de cada pessoa que esperam no PC; pokemon-tirado: os que o dono do bot tirou de alguém e ainda pode devolver; adm-log: o que os donos fizeram pelo .adm e pelo painel do site. */
export type RoomKind = "trade" | "minigame" | "chat-rush" | "config" | "union-chat" | "game-event" | "game-event-aviso" | "sighting" | "sighting-next" | "raid" | "raid-exp" | "tournament" | "tournament-win" | "tournament-final" | "mod-ban" | "mod-log" | "mod-place" | "oak-limit" | "clock" | "gift" | "pokemon-tirado" | "adm-log";

/** Estado de trocas e salas de minijogo no banco, para não sumirem quando o bot reinicia. */
export class RoomRepository {
  constructor(private readonly db: Database) {}

  async save(kind: RoomKind, id: string, data: unknown, expiresAt: number): Promise<void> {
    const at = new Date(expiresAt);
    await this.db.insert(rooms).values({ kind, id, data, expiresAt: at }).onConflictDoUpdate({ target: [rooms.kind, rooms.id], set: { data, expiresAt: at } });
  }

  async get<T>(kind: RoomKind, id: string, now = Date.now()): Promise<T | undefined> {
    const row = await this.db.query.rooms.findFirst({ where: and(eq(rooms.kind, kind), eq(rooms.id, id), gt(rooms.expiresAt, new Date(now))) });
    return row?.data as T | undefined;
  }

  /** As salas ainda válidas de um tipo. */
  async list<T>(kind: RoomKind, now = Date.now()): Promise<T[]> {
    const rows = await this.db.query.rooms.findMany({ where: and(eq(rooms.kind, kind), gt(rooms.expiresAt, new Date(now))) });
    return rows.map((row) => row.data as T);
  }

  /** Quantas salas válidas de um tipo passam na condição sobre o data (sem trazer as linhas). */
  async count(kind: RoomKind, condition: SQL, now = Date.now()): Promise<number> {
    const [row] = await this.db.select({ total: sql<number | string>`COUNT(*)` }).from(rooms).where(and(eq(rooms.kind, kind), gt(rooms.expiresAt, new Date(now)), condition));
    return Number(row?.total ?? 0);
  }

  /** As salas válidas de um tipo que passam na condição sobre o data, com o id de cada uma. */
  async entries<T>(kind: RoomKind, condition: SQL, now = Date.now()): Promise<{ id: string; data: T }[]> {
    const found = await this.db.select({ id: rooms.id, data: rooms.data }).from(rooms).where(and(eq(rooms.kind, kind), gt(rooms.expiresAt, new Date(now)), condition));
    return found.map((row) => ({ id: row.id, data: row.data as T }));
  }

  async delete(kind: RoomKind, id: string): Promise<void> {
    await this.db.delete(rooms).where(and(eq(rooms.kind, kind), eq(rooms.id, id)));
  }

  /**
   * Lê e grava salas de um tipo numa transação só, com as linhas travadas (FOR UPDATE, pela chave): outra instância do
   * bot espera esta terminar e lê o valor novo. As que faltam (ou já expiraram) chegam como undefined; o change diz o que
   * gravar e o que devolver.
   */
  async update<T, R>(kind: RoomKind, ids: string[], change: (current: Map<string, T | undefined>) => { result: R; save: { id: string; data: T; expiresAt: number }[] }, now = Date.now()): Promise<R> {
    const sorted = [...new Set(ids)].sort();
    return this.db.transaction(async (tx) => {
      // a linha precisa existir para ser travada: as novas nascem vencidas e só valem se forem gravadas
      await tx.insert(rooms).values(sorted.map((id) => ({ kind, id, data: {}, expiresAt: new Date(now) }))).onConflictDoNothing();
      const rows = await tx.select().from(rooms).where(and(eq(rooms.kind, kind), inArray(rooms.id, sorted))).orderBy(rooms.id).for("update");
      const current = new Map<string, T | undefined>(sorted.map((id) => [id, undefined]));
      for (const row of rows) if (row.expiresAt.getTime() > now) current.set(row.id, row.data as T);
      const { result, save } = change(current);
      if (save.length)
        await tx
          .insert(rooms)
          .values(save.map((entry) => ({ kind, id: entry.id, data: entry.data, expiresAt: new Date(entry.expiresAt) })))
          .onConflictDoUpdate({ target: [rooms.kind, rooms.id], set: { data: sql`excluded.data`, expiresAt: sql`excluded.expires_at` } });
      return result;
    });
  }

  /** Apaga as que já expiraram. */
  async prune(now = Date.now()): Promise<void> {
    await this.db.delete(rooms).where(lte(rooms.expiresAt, new Date(now)));
  }
}
