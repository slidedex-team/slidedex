import { MessageFlags, type Client, type Guild } from "discord.js";
import type { CommandContext } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import { askStopLearning, decideEvolution, decideMove, isFieldUsable, machineMove, partyPicker, POKE_FLUTE, resumeMoveFlow, SACRED_ASH, useItemFromBag, usePokeFluteOnField } from "../../modules/items/itemFlow.js";
import { regionOf } from "../../db/saves.js";
import { closestName } from "../../shared/text.js";
import { errorNotice, notice, noticeCard, type Payload, type V2Payload, ephemeral } from "../../modules/ui/v2.js";
import { TEACHY_TV, teachyTvCard } from "./teachyTv.js";
import { FAME_CHECKER_ITEM, fameCheckerCard } from "./fameChecker.js";
import { TOWN_MAP_ITEM, townMapCard } from "../../modules/region-map-render/townMap.js";
import { notTheTimeText } from "../../modules/campaign/itemAdvice.js";
import { FIELD_BAG_ITEMS, GLASS_FLUTES, REPELS, useFieldItemFromBag, useGlassFlute, useRepel, type FieldItemScreen } from "../../modules/campaign/service.js";
import { bumpEvolutionCard, evolutionReplay, replayIdOf, scheduleEvolutionStill } from "../../modules/evolution/evolutionClip.js";

async function ownerOnly(interaction: ComponentInteraction, userId: string | undefined): Promise<boolean> {
  if (interaction.user.id === userId) return true;
  await interaction.reply(ephemeral(errorNotice("Isso não é seu.")));
  return false;
}

/**
 * Responde a um botão do fluxo do item: o card pode trazer o GIF da evolução (demora para desenhar), então a resposta
 * é adiada, e quando o GIF acaba a mensagem vira a imagem parada com o botão de rever.
 */
async function respond(interaction: ComponentInteraction, work: () => Promise<V2Payload>): Promise<void> {
  await interaction.deferUpdate();
  const payload = await work();
  await interaction.editReply({ ...payload, attachments: [] });
  const replayId = replayIdOf(payload);
  if (replayId) scheduleEvolutionStill(replayId, payload, (still) => interaction.editReply(still));
}

export const bagSelectMenu = defineButton({
  prefix: "bagsel",
  async execute(interaction, [userId], container) {
    if (!(await ownerOnly(interaction, userId)) || !interaction.isStringSelectMenu()) return;
    const [item] = interaction.values;
    if (!item) return;
    await interaction.reply({ ...(await partyPicker(container, userId!, item, 0, interaction.guildId)), flags: MessageFlags.IsComponentsV2 });
  },
});

// o resultado não tem imagem: attachments vazio tira a tela de Pokémon da mensagem
export const useButton = defineButton({
  prefix: "use",
  async execute(interaction, [userId, item, slot, moveIndex], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    await respond(interaction, () => useItemFromBag(container, userId!, item!, Number(slot), moveIndex === undefined ? undefined : Number(moveIndex)));
  },
});

/** O select da tela de Pokémon do item (e os ▲▼ das mensagens antigas): move o cursor. */
export const useCursorButton = defineButton({
  prefix: "usecur",
  async execute(interaction, [userId, item, cursor], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    await interaction.deferUpdate();
    const at = interaction.isStringSelectMenu() ? Number(interaction.values[0]) : Number(cursor);
    await interaction.editReply({ ...(await partyPicker(container, userId!, item!, at || 0, interaction.guildId)), attachments: [] });
  },
});

/** O CANCELAR da tela de Pokémon do item: a mensagem vira um aviso e o item fica na mochila. */
export const useCancelButton = defineButton({
  prefix: "usex",
  async execute(interaction, [userId, item], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    const data = container.gameData.item(item ?? "");
    await interaction.update({ ...noticeCard("↩️ " + container.emojis.item(item ?? "", "🎒") + " **" + (data?.displayName ?? item) + "** continua na mochila."), attachments: [] });
  },
});

export const useSelectMenu = defineButton({
  prefix: "usesel",
  async execute(interaction, [userId, item], container) {
    if (!(await ownerOnly(interaction, userId)) || !interaction.isStringSelectMenu()) return;
    const [slot] = interaction.values;
    if (slot === undefined) return;
    await respond(interaction, () => useItemFromBag(container, userId!, item!, Number(slot)));
  },
});

export const learnButton = defineButton({
  prefix: "learn",
  async execute(interaction, [userId, pokemonId, slot], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    const id = Number(pokemonId);
    // "Não aprender" pergunta antes ("stop"); o "Não" da pergunta volta para a escolha ("back")
    if (slot === "stop") await respond(interaction, () => askStopLearning(container, userId!, id));
    else if (slot === "back") await respond(interaction, () => resumeMoveFlow(container, userId!, id));
    else await respond(interaction, () => decideMove(container, userId!, id, Number(slot)));
  },
});

/** O golpe da evolução por troca: a escolha abre só para quem recebeu o Pokémon (rememberMoveFlow). */
export const learnOpenButton = defineButton({
  prefix: "learnopen",
  async execute(interaction, [userId, pokemonId], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    await interaction.reply({ ...(await resumeMoveFlow(container, userId!, Number(pokemonId))), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
  },
});

export const evolveButton = defineButton({
  prefix: "evo",
  async execute(interaction, [userId, pokemonId, answer], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    await respond(interaction, () => decideEvolution(container, userId!, Number(pokemonId), answer === "yes"));
  },
});

/** ▶️ Rever a evolução: o card volta para o GIF e, no fim, para a imagem parada de novo. */
export const evolutionReplayButton = defineButton({
  prefix: "evorep",
  async execute(interaction, [replayId]) {
    const replay = evolutionReplay(replayId!);
    if (replay && !replay.users.includes(interaction.user.id)) {
      await interaction.reply(ephemeral(errorNotice("Essa evolução não é sua.")));
      return;
    }
    if (!replay) {
      await interaction.reply(ephemeral(errorNotice("Essa animação não está mais disponível.")));
      return;
    }
    replay.version = bumpEvolutionCard(replay.key);
    await interaction.update({ ...replay.animated, attachments: [] });
    scheduleEvolutionStill(replayId!, replay.animated, (still) => interaction.editReply(still));
  },
});

/**
 * Usar um item (o botão Usar da mochila e o `.mochila usar`): a Teachy TV e o Fame Checker abrem a tela
 * deles, o Repel vale na hora (texto) e o resto pergunta em qual Pokémon (ou usa direto, com a posição).
 */
/** A tela do jogo redesenhada depois do Escape Rope ou do Itemfinder usados pela mochila. */
async function redrawGame(client: Client, container: Container, screen: FieldItemScreen): Promise<void> {
  const channel = client.channels.cache.get(screen.channelId) ?? (await client.channels.fetch(screen.channelId).catch(() => null));
  if (!channel?.isTextBased()) return;
  const edit = (payload: V2Payload) => channel.messages.edit(screen.messageId, { ...payload, attachments: [] }).catch((error: unknown) => container.logger?.warn("Falha ao atualizar a tela do jogo", error));
  await edit(screen.payload);
  const still = screen.still;
  if (still) setTimeout(() => void edit(still.payload), still.delayMs);
}

export async function useItem(container: Container, userId: string, ownerName: string, guildId: string | null, itemName: string, slot?: number, discord?: { client: Client; guild: Guild | null }): Promise<Payload> {
  const item = container.gameData.item(itemName);
  if (!item) return errorNotice("Não conheço esse item. Confira o nome na mochila.");
  const bag = await container.bag.get(userId);
  if (!bag[item.name]) return errorNotice(`Você não tem **${item.displayName}**.`);
  if (item.name === TEACHY_TV) return teachyTvCard(container, userId);
  if (item.name === FAME_CHECKER_ITEM) return fameCheckerCard(container, userId, ownerName);
  if (item.name === TOWN_MAP_ITEM) return townMapCard(container, userId);
  if (REPELS.has(item.name)) return notice(await useRepel(container, userId, item.name));
  if (item.name === POKE_FLUTE) return notice(await usePokeFluteOnField(container, userId));
  if (GLASS_FLUTES.has(item.name)) return notice(await useGlassFlute(container, userId, item.name));
  if (item.name === SACRED_ASH) return useItemFromBag(container, userId, item.name, 0);
  const planting = item.pocket === "berries" && regionOf(userId) === "hoenn";
  if (planting || FIELD_BAG_ITEMS.has(item.name)) {
    const used = await useFieldItemFromBag(container, userId, ownerName, guildId, discord?.guild ?? null, item.name);
    if (used.screen && discord) await redrawGame(discord.client, container, used.screen);
    // sem terra fofa na frente, a Berry se usa num Pokémon (GetItemFieldFunc)
    if (!used.refused || !planting) return notice(used.notice);
  }
  const party = await container.game.party(userId);
  if (!machineMove(container, item.name) && !party.some((owned) => isFieldUsable(item.name, owned.data.versionGroup))) return errorNotice(notTheTimeText(userId, item.displayName));
  return slot === undefined ? partyPicker(container, userId, item.name, 0, guildId) : useItemFromBag(container, userId, item.name, slot);
}

/** `.mochila usar <item> [posição na equipe]` (também `.bolsa usar`, `.bag use`). */
export async function useCommand({ message, args, prefix, container }: CommandContext): Promise<void> {
  const trainer = await container.trainers.find(message.author.id);
  if (!trainer) {
    await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
    return;
  }
  const last = Number(args.at(-1));
  const hasSlot = args.length > 1 && /^\d+$/.test(args.at(-1)!);
  const query = (hasSlot ? args.slice(0, -1) : args).join(" ");
  if (!query) {
    await message.reply(errorNotice(`Use \`${prefix}mochila usar <item> [posição na equipe]\`, por exemplo \`${prefix}mochila usar potion 1\`. Veja seus itens na \`${prefix}mochila\`.`));
    return;
  }
  const item = container.gameData.item(query);
  if (!item) {
    // o mais parecido entre os itens da mochila ("potoin" vira Potion)
    const bag = await container.bag.get(trainer.userId);
    const owned = Object.keys(bag).filter((name) => bag[name]! > 0).flatMap((name) => container.gameData.item(name) ?? []);
    const guess = closestName(query, owned, (entry) => [entry.name, entry.displayName]);
    const slotText = hasSlot ? " " + last : "";
    await message.reply(errorNotice(`Não achei o item "${query}" na sua mochila.` + (guess ? ` Você quis dizer \`${prefix}mochila usar ${guess.name}${slotText}\`?` : ` Veja seus itens na \`${prefix}mochila\`.`)));
    return;
  }
  const size = hasSlot ? (await container.game.party(trainer.userId)).length : 0;
  if (hasSlot && (last < 1 || last > size)) {
    await message.reply(errorNotice(size ? `Só tem ${size} Pokémon na equipe. Use uma posição de 1 a ${size}.` : "Sua equipe está vazia."));
    return;
  }
  const payload = await useItem(container, trainer.userId, message.author.username, message.guildId, item.name, hasSlot ? last - 1 : undefined, { client: message.client, guild: message.guild });
  const sent = await message.reply(payload);
  const replayId = "flags" in payload ? replayIdOf(payload) : undefined;
  if (replayId && "flags" in payload) scheduleEvolutionStill(replayId, payload, (still) => sent.edit(still));
}
