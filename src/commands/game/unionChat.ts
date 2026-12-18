import { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, type ModalSubmitInteraction } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import { CHAT_MESSAGE_LENGTH, CHAT_REGISTERED_TEXTS, chatMember, joinChat, leaveChat, postChat, type UnionChat } from "../../modules/unionRoomChat/chat.js";
import { chatCard, loadChat, persistChat, scheduleChatExpiry, UNION_CHAT_PREFIX, UNION_ROOM_MAP, withChatLock } from "../../modules/unionRoomChat/service.js";
import { errorNotice, ephemeral } from "../../modules/ui/v2.js";

/** O "teclado" do jogo vira um modal: uma linha de até 15 letras (MESSAGE_BUFFER_NCHAR). */
function writeModal(chatId: string): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId("message")
    .setLabel("Mensagem (até " + CHAT_MESSAGE_LENGTH + " letras)")
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(CHAT_MESSAGE_LENGTH)
    .setPlaceholder("OLÁ! Vamos trocar?".slice(0, CHAT_MESSAGE_LENGTH))
    .setRequired(true);
  return new ModalBuilder().setCustomId(customId(UNION_CHAT_PREFIX, chatId, "send")).setTitle("Bate-papo").addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

/** Só quem está na Union Room entra e escreve (os participantes do chat do jogo estão todos lá). */
async function inUnionRoom(container: Container, userId: string): Promise<boolean> {
  const campaign = await container.campaigns.get(userId).catch(() => undefined);
  return campaign?.state.map === UNION_ROOM_MAP;
}

type Reply = (message: string) => Promise<unknown>;

/** Entrar, sair ou mandar: muda a sala (undefined = não mudou; o aviso já foi só para quem clicou). */
async function act(container: Container, chat: UnionChat, userId: string, name: string, verb: string, value: string, reply: Reply): Promise<{ note?: string } | undefined> {
  const now = Date.now();
  const fail = async (message: string) => {
    await reply(message);
    return undefined;
  };
  if (verb === "leave") {
    const left = leaveChat(chat, userId, now);
    return "error" in left ? fail(left.error) : {};
  }
  if (!(await inUnionRoom(container, userId))) return fail("💬 Entre na Union Room (no 2º andar de um Centro Pokémon) para conversar.");
  if (verb === "join") {
    const joined = joinChat(chat, { userId, name }, now);
    return "error" in joined ? fail(joined.error) : {};
  }
  const posted = postChat(chat, userId, value, now);
  if ("error" in posted) return fail(posted.error);
  return posted.dropped ? { note: "✂️ O que não existe no teclado do jogo (ou passou de " + CHAT_MESSAGE_LENGTH + " letras) ficou de fora." } : {};
}

async function closedReply(interaction: ComponentInteraction | ModalSubmitInteraction): Promise<void> {
  await interaction.reply(ephemeral(errorNotice("Esse bate-papo já acabou."))).catch(() => undefined);
}

export const unionChatButton = defineButton({
  prefix: UNION_CHAT_PREFIX,
  async execute(interaction, [chatId, verb], container) {
    if (!chatId) return;
    const chat = await loadChat(container, chatId);
    if (!chat || chat.closed) return closedReply(interaction);
    const userId = interaction.user.id;
    if (verb === "write") {
      if (!chatMember(chat, userId)) return void (await interaction.reply(ephemeral(errorNotice("Entre no bate-papo para mandar mensagens."))));
      await interaction.showModal(writeModal(chat.id));
      return;
    }
    if (verb !== "join" && verb !== "leave" && verb !== "say") return;
    const value = verb === "say" && interaction.isStringSelectMenu() ? (CHAT_REGISTERED_TEXTS[Number(interaction.values[0])] ?? "") : "";
    await withChatLock(chat.id, async () => {
      const changed = await act(container, chat, userId, interaction.user.username, verb, value, (message) => interaction.reply(ephemeral(errorNotice(message))));
      if (!changed) return;
      persistChat(container, chat);
      scheduleChatExpiry(interaction.client, container, chat);
      await interaction.update({ ...(await chatCard(container, chat)), attachments: [] });
    });
  },
  async modal(interaction, [chatId], container) {
    if (!chatId) return;
    const chat = await loadChat(container, chatId);
    if (!chat || chat.closed) return closedReply(interaction);
    const message = interaction.fields.getTextInputValue("message");
    await withChatLock(chat.id, async () => {
      const changed = await act(container, chat, interaction.user.id, interaction.user.username, "send", message, (notice) => interaction.reply(ephemeral(errorNotice(notice))));
      if (!changed) return;
      persistChat(container, chat);
      scheduleChatExpiry(interaction.client, container, chat);
      const payload = { ...(await chatCard(container, chat)), attachments: [] };
      if (interaction.isFromMessage()) await interaction.update(payload);
      else {
        await interaction.deferUpdate().catch(() => undefined);
        const channel = interaction.channel;
        if (chat.messageId && channel?.isTextBased()) await channel.messages.edit(chat.messageId, payload).catch(() => undefined);
      }
      if (changed.note) await interaction.followUp(ephemeral(errorNotice(changed.note))).catch(() => undefined);
    });
  },
});
