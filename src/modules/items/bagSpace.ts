import type { Container } from "../../core/container.js";
import type { GameData } from "../gamedata/GameData.js";
import { BAG_ITEM_LIMIT } from "../shop/catalog.js";

/** Espaços (tipos de item) de cada bolso da mochila: pokefirered include/constants/global.h:36-40 e SetBagPocketsPointers (item.c:61). */
export const BAG_POCKET_SLOTS: Readonly<Record<string, number>> = { items: 42, "key-items": 30, "poke-balls": 13, "tm-hm": 58, berries: 43 };

/** Quantos tipos de item ocupam o bolso. */
export function pocketSlotsUsed(gameData: GameData, bag: Readonly<Record<string, number>>, pocket: string): number {
  return Object.entries(bag).filter(([name, quantity]) => quantity > 0 && gameData.item(name)?.pocket === pocket).length;
}

/**
 * CheckBagHasSpace / AddBagItem (pokefirered item.c:167/201): um item que já está na mochila só cabe se a pilha não
 * passar de 999; um tipo novo precisa de um espaço livre no bolso. Uma mochila salva antes do limite, com mais tipos
 * do que o bolso comporta, não perde nada: só não recebe tipo novo até sobrar espaço.
 */
export function bagHasSpace(gameData: GameData, bag: Readonly<Record<string, number>>, name: string, quantity: number): boolean {
  const item = gameData.item(name);
  if (!item) return false;
  const have = bag[item.name] ?? 0;
  if (have > 0) return have + quantity <= BAG_ITEM_LIMIT;
  if (quantity > BAG_ITEM_LIMIT) return false;
  return pocketSlotsUsed(gameData, bag, item.pocket) < (BAG_POCKET_SLOTS[item.pocket] ?? Infinity);
}

/** AddBagItem: põe o item só se couber (senão nada entra e devolve false). */
export async function addBagItem(container: Pick<Container, "gameData" | "bag">, userId: string, name: string, quantity: number): Promise<boolean> {
  if (!bagHasSpace(container.gameData, await container.bag.get(userId), name, quantity)) return false;
  await container.bag.add(userId, container.gameData.item(name)!.name, quantity);
  return true;
}

/** BufferBagFullCantTakeItemMessage (party_menu.c:1647): o nome do bolso cheio é a mochila, o TM Case ou a Berry Pouch. */
export function bagFullCantTakeMessage(gameData: GameData, name: string): string {
  const pocket = gameData.item(name)?.pocket;
  const where = pocket === "tm-hm" ? "O TM Case está cheio" : pocket === "berries" ? "A Berry Pouch está cheia" : "A mochila está cheia";
  return where + ". O item do Pokémon não pôde ser retirado.";
}
