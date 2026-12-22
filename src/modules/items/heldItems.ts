import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import type { ItemData } from "../../domain/gamedata.js";
import { IN_BATTLE_MESSAGE, inBattle } from "../battle/BattleService.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { addBagItem, bagFullCantTakeMessage } from "./bagSpace.js";

/** Prefixo dos botões e menus do item segurado: held:<userId>:<pokemonId>:<ação>. */
export const HELD_PREFIX = "held";

/**
 * O que um Pokémon pode segurar: no FireRed o "DAR" só aparece nos bolsos de Itens, Poké Balls e Berries
 * (TMs, HMs e itens-chave não podem ser segurados).
 */
export function canHold(item: ItemData | undefined): boolean {
  return Boolean(item && ["items", "poke-balls", "berries", "mail"].includes(item.pocket));
}

export type HeldChange = { ok: true; given?: string; returned?: string } | { ok: false; reason: string };

/**
 * Dá um item da mochila ao Pokémon; o que ele segurava volta para a mochila (como "trocar os dois itens" no jogo).
 * Quem chama já está na vez do jogador (withCampaignLock) e leu o Pokémon nela.
 */
export async function giveHeldItem(container: Container, userId: string, owned: OwnedPokemon, itemName: string): Promise<HeldChange> {
  if (await inBattle(container, userId)) return { ok: false, reason: IN_BATTLE_MESSAGE };
  // SetPartyMonSelectionActions: o ovo não tem a opção ITEM
  if (owned.data.isEgg) return { ok: false, reason: "Um Ovo não pode segurar itens." };
  const item = container.gameData.item(itemName);
  if (!item || !canHold(item)) return { ok: false, reason: "Esse item não pode ser segurado por um Pokémon." };
  if (owned.data.heldItem === item.name) return { ok: false, reason: pokemonName(container, owned.data) + " já está segurando " + item.displayName + "." };
  // TryGiveItemOrMailToSelectedMon: com uma carta, ela sai antes; e a carta nova só entra escrita (mail.ts, giveMail)
  if (owned.data.heldItem?.endsWith("-mail")) return { ok: false, reason: "A carta precisa ser tirada antes de segurar um item." };
  if (item.pocket === "mail" || item.name.endsWith("-mail")) return { ok: false, reason: "Escreva a carta antes de dá-la a um Pokémon." };
  return atomic(container, async (): Promise<HeldChange> => {
    if (!(await container.bag.take(userId, item.name, 1))) return { ok: false, reason: "Você não tem " + item.displayName + "." };
    const returned = owned.data.heldItem ?? undefined;
    // Task_HandleSwitchItemsYesNoInput (party_menu.c:3496): sem espaço para o item antigo, o novo volta e nada troca
    if (returned && !(await addBagItem(container, userId, returned, 1))) {
      await container.bag.add(userId, item.name, 1);
      return { ok: false, reason: bagFullCantTakeMessage(container.gameData, returned) };
    }
    await container.pokemon.update(owned.id, { heldItem: item.name });
    return { ok: true, given: item.name, ...(returned ? { returned } : {}) };
  });
}

/** Tira o item do Pokémon e guarda na mochila (na vez do jogador, como o giveHeldItem). */
export async function takeHeldItem(container: Container, userId: string, owned: OwnedPokemon): Promise<HeldChange> {
  if (await inBattle(container, userId)) return { ok: false, reason: IN_BATTLE_MESSAGE };
  const held = owned.data.heldItem;
  if (!held) return { ok: false, reason: pokemonName(container, owned.data) + " não está segurando nada." };
  // CursorCB_TakeMail: a carta sai pela tela dela (mandar para o PC ou perder a mensagem)
  if (held.endsWith("-mail")) return { ok: false, reason: "Use o botão Carta para tirar a carta." };
  // TryTakeMonItem (party_menu.c:1640): sem espaço, o item fica com o Pokémon
  return atomic(container, async (): Promise<HeldChange> => {
    if (!(await addBagItem(container, userId, held, 1))) return { ok: false, reason: bagFullCantTakeMessage(container.gameData, held) };
    await container.pokemon.update(owned.id, { heldItem: null });
    return { ok: true, returned: held };
  });
}

/** Texto do que mudou (para o aviso no card). */
export function heldChangeNotice(container: Container, owned: OwnedPokemon, change: HeldChange & { ok: true }): string {
  const name = pokemonName(container, owned.data);
  const label = (itemName: string) => container.gameData.item(itemName)?.displayName ?? itemName;
  if (change.given && change.returned) return "✅ " + name + " agora segura **" + label(change.given) + "**. **" + label(change.returned) + "** voltou para a mochila.";
  if (change.given) return "✅ " + name + " agora segura **" + label(change.given) + "**.";
  return "✅ Você pegou **" + label(change.returned!) + "** de " + name + " e guardou na mochila.";
}
