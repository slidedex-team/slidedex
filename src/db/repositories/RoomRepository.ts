import { and, eq, gt, lte } from "drizzle-orm";
import type { Database } from "../client.js";
import { rooms } from "../schema.js";

/** trade e minigame: salas; chat-wild e chat-rush: o selvagem esperando no canal e a Hora do Rush; config: ajustes do bot; union-chat: o bate-papo da Union Room; game-event: o evento que o dono do bot começou; game-event-aviso: os eventos já avisados; sighting e sighting-next: a aparição de cada servidor e quando vem a próxima; tournament: o torneio de cada servidor; tournament-win: os campeões. */
export type RoomKind = "trade" | "minigame" | "chat-wild" | "chat-rush" | "config" | "union-chat" | "game-event" | "game-event-aviso" | "sighting" | "sighting-next" | "tournament" | "tournament-win" | "tournament-final" | "mod-ban" | "mod-log" | "mod-place";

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

  async delete(kind: RoomKind, id: string): Promise<void> {
    await this.db.delete(rooms).where(and(eq(rooms.kind, kind), eq(rooms.id, id)));
  }

  /** Apaga as que já expiraram. */
  async prune(now = Date.now()): Promise<void> {
    await this.db.delete(rooms).where(lte(rooms.expiresAt, new Date(now)));
  }
}
