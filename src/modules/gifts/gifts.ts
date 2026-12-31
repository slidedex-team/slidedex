import type { Container } from "../../core/container.js";
import type { RoomRepository } from "../../db/repositories/RoomRepository.js";

/** O que vem num presente: dinheiro e itens. */
export interface GiftContent {
  /** De onde ele veio, como aparece no PC ("Presente da waitlist"). */
  title: string;
  money?: number;
  items: readonly { name: string; quantity: number }[];
}

export interface Gift extends GiftContent {
  id: number;
}

/** Os presentes de uma pessoa: os que esperam no PC e os que só podem chegar uma vez (o motivo e quando chegou). */
interface GiftBox {
  waiting: Gift[];
  next: number;
  once?: Record<string, number>;
}

const FOREVER = 100 * 365 * 86_400_000;
/** O presente é da pessoa: o ID do Discord, sem a região do save (123.hoenn). */
const personOf = (userId: string) => userId.split(".")[0]!;

/** Os presentes que esperam no PC, do mais antigo para o mais novo. */
export async function giftsOf(rooms: RoomRepository | undefined, userId: string): Promise<Gift[]> {
  return (await rooms?.get<GiftBox>("gift", personOf(userId)))?.waiting ?? [];
}

/** Se a pessoa já recebeu este presente de uma vez só (mesmo que já tenha retirado). */
export async function hadGift(rooms: RoomRepository, userId: string, once: string): Promise<boolean> {
  return Boolean((await rooms.get<GiftBox>("gift", personOf(userId)))?.once?.[once]);
}

/** Põe um presente no PC, mesmo de quem ainda não começou o jogo. Com once, só na primeira vez (false: já tinha recebido). */
export async function sendGift(rooms: RoomRepository, userId: string, content: GiftContent, once?: string, now = Date.now()): Promise<boolean> {
  const id = personOf(userId);
  return rooms.update<GiftBox, boolean>("gift", [id], (current) => {
    const box = current.get(id) ?? { waiting: [], next: 1 };
    if (once && box.once?.[once]) return { result: false, save: [] };
    const data: GiftBox = { ...box, waiting: [...box.waiting, { ...content, id: box.next }], next: box.next + 1, ...(once ? { once: { ...box.once, [once]: now } } : {}) };
    return { result: true, save: [{ id, data, expiresAt: now + FOREVER }] };
  });
}

/** Desfaz um presente de uma vez só: some do PC se ainda esperava, e a pessoa pode receber de novo. false: ela não tinha. */
export async function undoGift(rooms: RoomRepository, userId: string, title: string, once: string): Promise<boolean> {
  const id = personOf(userId);
  return rooms.update<GiftBox, boolean>("gift", [id], (current) => {
    const box = current.get(id);
    if (!box?.once?.[once]) return { result: false, save: [] };
    const { [once]: _gone, ...others } = box.once;
    return { result: true, save: [{ id, data: { ...box, waiting: box.waiting.filter((gift) => gift.title !== title), once: others }, expiresAt: Date.now() + FOREVER }] };
  });
}

/** Tira um presente do PC (undefined: ele não está mais lá). */
export async function takeGift(rooms: RoomRepository, userId: string, giftId: number): Promise<Gift | undefined> {
  const id = personOf(userId);
  return rooms.update<GiftBox, Gift | undefined>("gift", [id], (current) => {
    const box = current.get(id);
    const gift = box?.waiting.find((entry) => entry.id === giftId);
    if (!box || !gift) return { result: undefined, save: [] };
    return { result: gift, save: [{ id, data: { ...box, waiting: box.waiting.filter((entry) => entry !== gift) }, expiresAt: Date.now() + FOREVER }] };
  });
}

/** O que vem no presente, uma parte por linha ("₽3.200 em pokécoins", "5× Poké Ball"), com o emoji de cada uma. */
export function giftLines(container: Pick<Container, "gameData" | "emojis">, gift: GiftContent): string[] {
  return [
    ...(gift.money ? ["💰 **₽" + gift.money.toLocaleString("pt-BR") + "** em pokécoins"] : []),
    ...gift.items.map(({ name, quantity }) => (container.emojis.item(name, "") + " **" + quantity + "× " + (container.gameData.item(name)?.displayName ?? name) + "**").trim()),
  ];
}
