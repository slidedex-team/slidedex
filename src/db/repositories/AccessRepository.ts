import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../client.js";
import { accessList, type AccessRow } from "../schema.js";
import { RoomRepository } from "./RoomRepository.js";

const INVITE = "convite";
const DOORS = "portas";
const HOENN_DOORS = "portas-hoenn";
const FOREVER = 100 * 365 * 86_400_000;

/** A lista de quem pode usar o SlideDex no teste fechado e a waitlist. */
export class AccessRepository {
  private readonly rooms: RoomRepository;

  constructor(private readonly db: Database) {
    this.rooms = new RoomRepository(db);
  }

  /** O convite do servidor do Discord que o site mostra para quem foi liberado e ainda não joga. */
  async invite(): Promise<string | undefined> {
    return (await this.rooms.get<{ link: string }>("config", INVITE))?.link;
  }

  async setInvite(link: string | undefined): Promise<void> {
    if (link) await this.rooms.save("config", INVITE, { link }, Date.now() + FOREVER);
    else await this.rooms.delete("config", INVITE);
  }

  /** As portas abertas para todo mundo (.adm portas abrir). */
  async doorsOpen(): Promise<boolean> {
    return Boolean(await this.rooms.get("config", DOORS));
  }

  async setDoors(open: boolean, by: string, at: number): Promise<void> {
    if (open) await this.rooms.save("config", DOORS, { by, at }, at + FOREVER);
    else await this.rooms.delete("config", DOORS);
  }

  /** Hoenn liberada para quem joga (.adm hoenn abrir). */
  async hoennOpen(): Promise<boolean> {
    return Boolean(await this.rooms.get("config", HOENN_DOORS));
  }

  async setHoenn(open: boolean, by: string, at: number): Promise<void> {
    if (open) await this.rooms.save("config", HOENN_DOORS, { by, at }, at + FOREVER);
    else await this.rooms.delete("config", HOENN_DOORS);
  }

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

  /** Tira da waitlist: quem só esperava (ou foi recusado) sai da tabela; quem já teve o acesso decidido fica, sem o número. */
  async leave(userIds: string[]): Promise<void> {
    if (!userIds.length) return;
    const mine = inArray(accessList.userId, userIds);
    await this.db.transaction(async (tx) => {
      await tx.delete(accessList).where(and(mine, inArray(accessList.status, ["waiting", "refused"])));
      await tx.update(accessList).set({ number: null, reason: "", requestedAt: null }).where(mine);
    });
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
