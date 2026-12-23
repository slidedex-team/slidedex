import type { CampaignState } from "../state.js";
import { frontierState } from "./frontier.js";
import { pyramidState } from "./pyramid.js";

/** A Battle Bag da Battle Pyramid (item.c, as funções *PyramidBag*): dez espaços de até 99, uma por nível, e a mochila de verdade fica com a atendente. */

export type PyramidBag = ({ item: string; quantity: number } | null)[];

const SLOTS = 10;
const STACK = 99;

export const newPyramidBag = (): PyramidBag => Array<null>(SLOTS).fill(null);

export const pyramidBag = (state: CampaignState): PyramidBag => pyramidState(state).bags[frontierState(state).lvl]!;

/** O que a bolsa tem, somando os espaços do mesmo item. */
export function pyramidBagItems(state: CampaignState): Record<string, number> {
  const items: Record<string, number> = {};
  for (const slot of pyramidBag(state)) if (slot) items[slot.item] = (items[slot.item] ?? 0) + slot.quantity;
  return items;
}

/** CheckPyramidBagHasSpace */
export const hasPyramidSpace = (state: CampaignState, item: string, quantity: number): boolean => stored(pyramidBag(state), item, quantity) !== undefined;

/** A bolsa com o item dentro, primeiro nos espaços que já têm dele, ou undefined se não coube tudo. */
function stored(bag: PyramidBag, item: string, quantity: number): PyramidBag | undefined {
  const slots = bag.map((slot) => (slot ? { ...slot } : null));
  let left = quantity;
  for (const slot of slots) {
    if (!left) break;
    if (slot?.item !== item) continue;
    const put = Math.min(left, STACK - slot.quantity);
    slot.quantity += put;
    left -= put;
  }
  for (let index = 0; index < slots.length && left; index++) {
    if (slots[index]) continue;
    const put = Math.min(left, STACK);
    slots[index] = { item, quantity: put };
    left -= put;
  }
  return left ? undefined : slots;
}

/** AddPyramidBagItem: tudo ou nada. */
export function addPyramidItem(state: CampaignState, item: string, quantity: number): boolean {
  const slots = stored(pyramidBag(state), item, quantity);
  if (slots) pyramidState(state).bags[frontierState(state).lvl] = slots;
  return slots !== undefined;
}

/** RemovePyramidBagItem: primeiro o espaço que o jogador escolheu, se ele basta. */
export function removePyramidItem(state: CampaignState, item: string, quantity: number, chosen = 0): boolean {
  const slots = pyramidBag(state).map((slot) => (slot ? { ...slot } : null));
  const first = slots[chosen];
  const order = first?.item === item && first.quantity >= quantity ? [chosen] : slots.keys();
  let left = quantity;
  for (const index of order) {
    const slot = slots[index];
    if (!left) break;
    if (slot?.item !== item) continue;
    const taken = Math.min(left, slot.quantity);
    slot.quantity -= taken;
    left -= taken;
    if (!slot.quantity) slots[index] = null;
  }
  if (left) return false;
  pyramidState(state).bags[frontierState(state).lvl] = slots;
  return true;
}

/** CB2_PyramidBagMenuFromStartMenu */
export function openPyramidBag(state: CampaignState): void {
  compactPyramidBag(state);
  state.script = { stack: [], pause: { kind: "frontier", screen: "bag", cursor: 0 } };
}

/** UpdatePyramidBagList (CompactItems): os espaços vazios vão para o fim. */
export function compactPyramidBag(state: CampaignState): void {
  const slots = pyramidBag(state).filter((slot) => slot !== null);
  pyramidState(state).bags[frontierState(state).lvl] = [...slots, ...newPyramidBag().slice(slots.length)];
}

/** MovePyramidBagItemSlotInList: o item passa para antes do que está em to; devolve onde ele ficou. */
export function movePyramidItem(state: CampaignState, from: number, to: number): number {
  const slots = [...pyramidBag(state)];
  const [moved] = slots.splice(from, 1);
  const at = to > from ? to - 1 : to;
  slots.splice(at, 0, moved!);
  pyramidState(state).bags[frontierState(state).lvl] = slots;
  return at;
}

/** InitPyramidBagItems: a bolsa nova vem com uma Hyper Potion e um Ether. */
export function resetPyramidBag(state: CampaignState): void {
  pyramidState(state).bags[frontierState(state).lvl] = newPyramidBag();
  addPyramidItem(state, "hyper-potion", 1);
  addPyramidItem(state, "ether", 1);
}

/** TryStoreHeldItemsInPyramidBag: os itens que a equipe segura vão todos para a bolsa, ou nenhum vai. */
export function storeHeldItems(state: CampaignState): boolean {
  const pyramid = pyramidState(state);
  const { lvl, team } = frontierState(state);
  const before = pyramid.bags[lvl]!;
  const held = (team ?? []).flatMap((mon) => mon.heldItem ?? []);
  if (!held.every((item) => addPyramidItem(state, item, 1))) {
    pyramid.bags[lvl] = before;
    return false;
  }
  for (const mon of team ?? []) mon.heldItem = null;
  return true;
}
