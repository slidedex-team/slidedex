import type { Pokeblock } from "../../../domain/battle/types.js";
import { pokeblockName } from "../../battle/battleText.js";
import type { CampaignState } from "../state.js";

/** pokeblock.c: o que o POKéBLOCK CASE guarda (gSaveBlock1Ptr->pokeblocks) e as contas de cada Pokéblock. */

export const POKEBLOCKS_COUNT = 40;
/** POKEBLOCK_MAX_FEEL */
const MAX_FEEL = 99;

/** FLAVOR_SPICY a FLAVOR_SOUR. */
export const FLAVORS = ["spicy", "dry", "sweet", "bitter", "sour"] as const;
export const FLAVOR_NAMES = ["Ardido", "Seco", "Doce", "Amargo", "Azedo"] as const;

/** GetHighestPokeblocksFlavorLevel */
export const pokeblockLevel = (pokeblock: Pokeblock): number => Math.max(...FLAVORS.map((flavor) => pokeblock[flavor]));

/** GetPokeblocksFeel */
export const pokeblockFeel = (pokeblock: Pokeblock): number => Math.min(MAX_FEEL, pokeblock.feel);

/** GetFirstFreePokeblockSlot: -1 com o estojo cheio. */
export function freePokeblockSlot(state: CampaignState): number {
  const used = state.pokeblocks?.length ?? 0;
  return used < POKEBLOCKS_COUNT ? used : -1;
}

/** AddPokeblock: falso com o estojo cheio. */
export function addPokeblock(state: CampaignState, pokeblock: Pokeblock): boolean {
  if (freePokeblockSlot(state) < 0) return false;
  (state.pokeblocks ??= []).push(pokeblock);
  return true;
}

/** SwapPokeblockMenuItems: tira de `from` e põe na frente do que está em `to` (o fim da lista: o tamanho dela). */
export function movePokeblock(state: CampaignState, from: number, to: number): number {
  const blocks = state.pokeblocks ?? [];
  if (from === to || from === to - 1 || !blocks[from]) return from;
  const [moved] = blocks.splice(from, 1);
  const place = to > from ? to - 1 : to;
  blocks.splice(place, 0, moved!);
  return place;
}

/** PrintMadePokeblockString */
export const madePokeblock = (pokeblock: Pokeblock): string => pokeblockName(pokeblock.color) + " pronto! O nível é " + pokeblockLevel(pokeblock) + " e a textura é " + pokeblockFeel(pokeblock) + ".";
