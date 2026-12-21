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

/** AddBagItem (item.c:233-249): o primeiro TM ou HM traz a TM Case e a primeira Berry traz a Berry Pouch, nos itens-chave. */
export const POCKET_CASES: Readonly<Record<string, string>> = { "tm-hm": "tm-case", berries: "berry-pouch" };

/** As caixas que faltam para o que já está na mochila (contas de antes da regra). */
export function missingPocketCases(gameData: GameData, bag: Readonly<Record<string, number>>): string[] {
  return Object.entries(POCKET_CASES)
    .filter(([pocket, item]) => !bag[item] && pocketSlotsUsed(gameData, bag, pocket) > 0)
    .map(([, item]) => item);
}

/**
 * AddBagItem: põe o item só se couber (senão nada entra e devolve false). Um TM ou uma Berry sem a caixa dela
 * precisa de um espaço nos itens-chave para a TM Case ou a Berry Pouch (BagPocketGetFirstEmptySlot, item.c:235).
 */
export async function addBagItem(container: Pick<Container, "gameData" | "bag">, userId: string, name: string, quantity: number): Promise<boolean> {
  const bag = await container.bag.get(userId);
  const item = container.gameData.item(name);
  if (!item || !canAddBagItem(container.gameData, bag, item.name, quantity)) return false;
  const pocketCase = POCKET_CASES[item.pocket];
  if (pocketCase && !bag[pocketCase]) await container.bag.add(userId, pocketCase, 1);
  await container.bag.add(userId, item.name, quantity);
  return true;
}

/** O teste do AddBagItem sem mexer na mochila: cabe o item e, se for o primeiro TM ou Berry, a caixa dele. */
export function canAddBagItem(gameData: GameData, bag: Readonly<Record<string, number>>, name: string, quantity: number): boolean {
  const item = gameData.item(name);
  if (!item || !bagHasSpace(gameData, bag, item.name, quantity)) return false;
  const pocketCase = POCKET_CASES[item.pocket];
  return !pocketCase || Boolean(bag[pocketCase]) || bagHasSpace(gameData, bag, pocketCase, 1);
}

/**
 * Prêmio do próprio bot (missões, chat, admin): entra na mochila se couber; senão, sendo do bolso de Itens, espera
 * para entrar no PC de itens na próxima gravação do jogo; os outros bolsos não têm para onde ir ("full").
 */
export async function giveBotItem(container: Pick<Container, "gameData" | "bag">, userId: string, name: string, quantity: number): Promise<"bag" | "pc" | "full"> {
  if (await addBagItem(container, userId, name, quantity)) return "bag";
  const item = container.gameData.item(name);
  if (item?.pocket !== "items") return "full";
  await container.bag.addPcInbox(userId, item.name, quantity);
  return "pc";
}

/** O aviso de onde o prêmio foi parar, quando não foi a mochila. */
export function botItemNote(where: "bag" | "pc" | "full"): string {
  return where === "pc" ? " (a mochila estava cheia: foi para o PC)" : where === "full" ? " (não coube na mochila e ficou de fora)" : "";
}

/** Contas antigas que já têm TM ou Berry ganham a caixa na próxima carga, mesmo com os itens-chave cheios (nada some). */
export async function grantPocketCases(container: Pick<Container, "gameData" | "bag">, userId: string): Promise<string[]> {
  const missing = missingPocketCases(container.gameData, await container.bag.get(userId));
  for (const item of missing) await container.bag.add(userId, item, 1);
  return missing;
}

/** BufferBagFullCantTakeItemMessage (party_menu.c:1647): o nome do bolso cheio é a mochila, o TM Case ou a Berry Pouch. */
export function bagFullCantTakeMessage(gameData: GameData, name: string): string {
  const pocket = gameData.item(name)?.pocket;
  const where = pocket === "tm-hm" ? "O TM Case está cheio" : pocket === "berries" ? "A Berry Pouch está cheia" : "A mochila está cheia";
  return where + ". O item do Pokémon não pôde ser retirado.";
}
