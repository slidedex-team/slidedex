import { sql } from "drizzle-orm";
import type { Container } from "../../core/container.js";
import type { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { rooms as roomsTable, type AccessRow } from "../../db/schema.js";
import type { AccessList } from "../access/access.js";
import { hadGift, sendGift, undoGift, type GiftContent } from "../gifts/gifts.js";

/** O lançamento (10 de janeiro de 2027, 0h de Brasília): até lá, quem entra na waitlist ganha o presente. */
export const LAUNCH_AT = Date.UTC(2027, 0, 10, 3);

/** O presente de quem está na waitlist: espera no PC do jogo até a pessoa retirar. */
export const WAITLIST_GIFT: GiftContent = {
  title: "Presente da waitlist",
  money: 3200,
  items: [
    { name: "poke-ball", quantity: 5 },
    { name: "rare-candy", quantity: 1 },
  ],
};

const ONCE = "waitlist";

export const giveWaitlistGift = (rooms: RoomRepository, userId: string): Promise<boolean> => sendGift(rooms, userId, WAITLIST_GIFT, ONCE);

const joined = sql`${roomsTable.data} -> 'once' ->> ${ONCE} IS NOT NULL`;

/** Quantas pessoas entraram na waitlist (pelo site ou pelo botão). */
export const waitlistTotal = (rooms: RoomRepository): Promise<number> => rooms.count("gift", joined);

/** Alguém da waitlist: quando entrou e a linha na lista de acesso (esperando, liberado, recusado ou sem acesso). */
export interface WaitlistEntry {
  userId: string;
  at: number;
  row?: AccessRow;
}

/** Todo mundo da waitlist, por ordem de entrada: quem conta no anúncio e quem tem número de inscrição. */
export async function waitlistEntries(container: Pick<Container, "access" | "rooms">): Promise<WaitlistEntry[]> {
  const [rows, gifts] = await Promise.all([container.access?.list() ?? [], container.rooms?.entries<{ once: Record<string, number> }>("gift", joined) ?? []]);
  const byId = new Map(rows.map((row) => [row.userId, row]));
  const at = new Map(gifts.map(({ id, data }) => [id, data.once[ONCE]!]));
  for (const row of rows) if (row.number !== null) at.set(row.userId, row.requestedAt?.getTime() ?? at.get(row.userId) ?? 0);
  return [...at].map(([userId, since]) => ({ userId, at: since, ...(byId.has(userId) ? { row: byId.get(userId)! } : {}) })).sort((a, b) => a.at - b.at || a.userId.localeCompare(b.userId));
}

export const waitlistPeople = async (container: Pick<Container, "access">, rooms: RoomRepository): Promise<string[]> => (await waitlistEntries({ ...(container.access ? { access: container.access } : {}), rooms })).map((entry) => entry.userId);

/** Tira essas pessoas da waitlist: a inscrição, o número e o presente. Quem está liberado no teste continua liberado. Devolve quem saiu e quem não estava nela. */
export async function leaveWaitlist(container: Pick<Container, "access">, rooms: RoomRepository, userIds: string[]): Promise<{ left: string[]; missing: string[] }> {
  const inside = new Set(await waitlistPeople(container, rooms));
  const left = userIds.filter((id) => inside.has(id));
  // o número sai antes do presente: ao ligar, quem tem número ganha o presente de novo
  if (left.length) await container.access?.leave(left);
  for (const id of left) await undoGift(rooms, id, WAITLIST_GIFT.title, ONCE);
  return { left, missing: userIds.filter((id) => !inside.has(id)) };
}

/** O jogo da pessoa foi apagado: o presente da waitlist que ela já tinha retirado volta a esperar no PC. */
export async function returnWaitlistGift(rooms: RoomRepository, userId: string): Promise<void> {
  if (await undoGift(rooms, userId, WAITLIST_GIFT.title, ONCE)) await giveWaitlistGift(rooms, userId);
}

/** Quem se inscreveu antes de existir o presente também ganha. */
export async function giftEarlierEntries(rooms: RoomRepository, access: AccessList): Promise<void> {
  for (const row of await access.list()) if (row.number !== null) await giveWaitlistGift(rooms, row.userId);
}

export type JoinResult = { kind: "joined" | "already"; number?: number } | { kind: "closed" };

/** Entra pelo Discord na mesma waitlist do site. Quem já está liberado no teste não vai para a fila, mas ganha o presente. */
export async function joinWaitlist(container: Pick<Container, "access" | "onWaitlist">, rooms: RoomRepository, user: { id: string; username: string }, now = Date.now()): Promise<JoinResult> {
  const { access } = container;
  if (now >= LAUNCH_AT && !(await hadGift(rooms, user.id, ONCE))) return { kind: "closed" };
  let number: number | undefined;
  if (access && now < LAUNCH_AT) {
    if (await access.allowed(user.id)) number = (await access.get(user.id))?.number ?? undefined;
    else {
      const { row, created } = await access.join(user.id, user.username, "", now);
      number = row.number ?? undefined;
      if (created) container.onWaitlist?.({ userId: user.id, number: row.number ?? 0, reason: "" });
    }
  }
  return { kind: (await giveWaitlistGift(rooms, user.id)) ? "joined" : "already", ...(number ? { number } : {}) };
}
