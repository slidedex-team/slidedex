import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import type { ItemData } from "../../domain/gamedata.js";
import { IN_BATTLE_MESSAGE, inBattle } from "../battle/BattleService.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { COLORS, componentEmoji, separator, text, v2, type V2Payload } from "../ui/v2.js";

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

/** Dá um item da mochila ao Pokémon; o que ele segurava volta para a mochila (como "trocar os dois itens" no jogo). */
export async function giveHeldItem(container: Container, userId: string, owned: OwnedPokemon, itemName: string): Promise<HeldChange> {
  if (await inBattle(container, userId)) return { ok: false, reason: IN_BATTLE_MESSAGE };
  const item = container.gameData.item(itemName);
  if (!item || !canHold(item)) return { ok: false, reason: "Esse item não pode ser segurado por um Pokémon." };
  if (owned.data.heldItem === item.name) return { ok: false, reason: pokemonName(container, owned.data) + " já está segurando " + item.displayName + "." };
  if (!(await container.bag.take(userId, item.name, 1))) return { ok: false, reason: "Você não tem " + item.displayName + "." };
  const returned = owned.data.heldItem ?? undefined;
  if (returned) await container.bag.add(userId, returned, 1);
  await container.pokemon.update(owned.id, { ...owned.data, heldItem: item.name });
  return { ok: true, given: item.name, ...(returned ? { returned } : {}) };
}

/** Tira o item do Pokémon e guarda na mochila. */
export async function takeHeldItem(container: Container, userId: string, owned: OwnedPokemon): Promise<HeldChange> {
  if (await inBattle(container, userId)) return { ok: false, reason: IN_BATTLE_MESSAGE };
  const held = owned.data.heldItem;
  if (!held) return { ok: false, reason: pokemonName(container, owned.data) + " não está segurando nada." };
  await container.bag.add(userId, held, 1);
  await container.pokemon.update(owned.id, { ...owned.data, heldItem: null });
  return { ok: true, returned: held };
}

const row = (...components: (ButtonBuilder | StringSelectMenuBuilder)[]) => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);

/** O que o Pokémon segura, com o menu de dar um item da mochila e o botão de tirar. */
export async function heldItemCard(container: Container, userId: string, owned: OwnedPokemon, notice?: string): Promise<V2Payload> {
  const name = pokemonName(container, owned.data);
  const held = owned.data.heldItem ? container.gameData.item(owned.data.heldItem) : undefined;
  const itemLine = (itemName: string) => container.emojis.item(itemName, "🎒") + " **" + (container.gameData.item(itemName)?.displayName ?? itemName) + "**";
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(
      text(
        "### " + container.emojis.pokemon(owned.data.species) + " Item de " + name,
        owned.data.heldItem ? name + " está segurando " + itemLine(owned.data.heldItem) + "." : name + " não está segurando nada.",
        held ? "-# " + (container.text.itemDescription(held) ?? held.shortEffect ?? "") : null,
      ),
    );
  if (notice) card.addTextDisplayComponents(text(notice));
  const bag = await container.bag.get(userId);
  const holdable = Object.entries(bag)
    .filter(([itemName, quantity]) => quantity > 0 && canHold(container.gameData.item(itemName)) && itemName !== owned.data.heldItem)
    .map(([itemName, quantity]) => ({ item: container.gameData.item(itemName)!, quantity }))
    .sort((a, b) => a.item.id - b.item.id)
    .slice(0, 25);
  card.addSeparatorComponents(separator());
  if (holdable.length) {
    card.addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId(HELD_PREFIX, userId, owned.id, "give"))
          .setPlaceholder(owned.data.heldItem ? "Trocar por outro item da mochila…" : "Dar um item da mochila…")
          .addOptions(
            holdable.map(({ item, quantity }) => {
              const emoji = componentEmoji(container.emojis.item(item.name, ""));
              return { label: (item.displayName + " ×" + quantity).slice(0, 100), value: item.name, ...(item.shortEffect ? { description: item.shortEffect.slice(0, 100) } : {}), ...(emoji ? { emoji } : {}) };
            }),
          ),
      ),
    );
  } else card.addTextDisplayComponents(text("-# Você não tem nada na mochila que um Pokémon possa segurar."));
  const buttons = [new ButtonBuilder().setCustomId(customId(HELD_PREFIX, userId, owned.id, "party")).setLabel("Voltar à equipe").setStyle(ButtonStyle.Secondary)];
  if (owned.data.heldItem) buttons.unshift(new ButtonBuilder().setCustomId(customId(HELD_PREFIX, userId, owned.id, "take")).setLabel("Tirar o item").setStyle(ButtonStyle.Danger));
  card.addActionRowComponents(row(...buttons));
  return v2(card, []);
}

/** Texto do que mudou (para o aviso no card). */
export function heldChangeNotice(container: Container, owned: OwnedPokemon, change: HeldChange & { ok: true }): string {
  const name = pokemonName(container, owned.data);
  const label = (itemName: string) => container.gameData.item(itemName)?.displayName ?? itemName;
  if (change.given && change.returned) return "✅ " + name + " agora segura **" + label(change.given) + "**. **" + label(change.returned) + "** voltou para a mochila.";
  if (change.given) return "✅ " + name + " agora segura **" + label(change.given) + "**.";
  return "✅ Você pegou **" + label(change.returned!) + "** de " + name + " e guardou na mochila.";
}
