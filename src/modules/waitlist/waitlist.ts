import { sql } from "drizzle-orm";
import type { Container } from "../../core/container.js";
import type { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { rooms as roomsTable } from "../../db/schema.js";
import type { AccessList } from "../access/access.js";
import { hadGift, sendGift, type GiftContent } from "../gifts/gifts.js";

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

/** Quantas pessoas entraram na waitlist (pelo site ou pelo botão). */
export const waitlistTotal = (rooms: RoomRepository): Promise<number> => rooms.count("gift", sql`${roomsTable.data} -> 'once' ->> ${ONCE} IS NOT NULL`);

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
