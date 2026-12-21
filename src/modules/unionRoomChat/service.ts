import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type Client, type MessageActionRowComponentBuilder } from "discord.js";
import { randomUUID } from "node:crypto";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import { attachment, COLORS, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { chatScreenName, renderUnionChat } from "../union-chat-render/index.js";
import { CHAT_IDLE_MS, CHAT_MAX_MEMBERS, CHAT_MESSAGE_LENGTH, CHAT_REGISTERED_TEXTS, chatLineText, chatMember, createChat, expireChat, joinChat, type UnionChat } from "./chat.js";

/** O prefixo dos botões da sala no canal (src/commands/game/unionChat.ts). */
export const UNION_CHAT_PREFIX = "uchat";
export const UNION_ROOM_MAP = "MAP_UNION_ROOM";
/** A cor de cada multiplayerId na tela (CHAT_COLORS) como bolinha no texto do Discord. */
export const SLOT_DOTS = ["⚫", "🟢", "🔵", "🔴", "🟠"];

// As salas abertas: em memória (quem está, as linhas) e no banco (container.rooms, "union-chat"), para os botões
// continuarem valendo se o bot reiniciar. Fecham sozinhas depois de CHAT_IDLE_MS sem mensagens.
const chats = new Map<string, UnionChat>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const locks = new Map<string, Promise<unknown>>();

/** Uma coisa de cada vez por sala: duas mensagens ao mesmo tempo não se atropelam na edição da mensagem. */
export function withChatLock<T>(id: string, work: () => Promise<T>): Promise<T> {
  const previous = locks.get(id) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(work);
  locks.set(id, next);
  void next.finally(() => {
    if (locks.get(id) === next) locks.delete(id);
  }).catch(() => undefined);
  return next;
}

export async function loadChat(container: Container, id: string): Promise<UnionChat | undefined> {
  const cached = chats.get(id);
  if (cached) return cached;
  const stored = await container.rooms?.get<UnionChat>("union-chat", id).catch(() => undefined);
  if (!stored) return undefined;
  chats.set(id, stored);
  return stored;
}

export function persistChat(container: Container, chat: UnionChat): void {
  if (chat.closed) {
    chats.delete(chat.id);
    const timer = timers.get(chat.id);
    if (timer) clearTimeout(timer);
    timers.delete(chat.id);
    void container.rooms?.delete("union-chat", chat.id).catch(() => undefined);
    return;
  }
  chats.set(chat.id, chat);
  void container.rooms?.save("union-chat", chat.id, chat, chat.updatedAt + CHAT_IDLE_MS).catch((error: unknown) => container.logger?.warn("Não consegui guardar o bate-papo", error));
}

/** As salas abertas do servidor (as da memória valem mais que as do banco). */
export async function guildChats(container: Container, guildId: string, now = Date.now()): Promise<UnionChat[]> {
  const stored = (await container.rooms?.list<UnionChat>("union-chat", now).catch(() => [])) ?? [];
  const all = new Map<string, UnionChat>(stored.map((chat) => [chat.id, chat]));
  for (const chat of chats.values()) all.set(chat.id, chat);
  return [...all.values()].filter((chat) => chat.guildId === guildId && !chat.closed && now - chat.updatedAt < CHAT_IDLE_MS);
}

export function chatLink(chat: UnionChat): string {
  return chat.messageId ? "https://discord.com/channels/" + chat.guildId + "/" + chat.channelId + "/" + chat.messageId : "<#" + chat.channelId + ">";
}

/** A sala no canal: a tela do jogo com as últimas linhas, quem está e os botões (escrever, entrar, sair, frases prontas). */
export async function chatCard(container: Container, chat: UnionChat, footer?: string): Promise<V2Payload> {
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("### 💬 Bate-papo da Union Room"));
  const files = [];
  const png = await renderUnionChat({ lines: chat.lines.map((line) => ({ text: chatLineText(line, chatScreenName), color: line.slot })) }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o bate-papo", error);
    return undefined;
  });
  if (png) {
    const image = attachment(png, "bate-papo.png");
    files.push(image.file);
    card.addMediaGalleryComponents(gallery({ url: image.url, description: "Bate-papo da Union Room" }));
  }
  const members = [...chat.members].sort((a, b) => a.slot - b.slot).map((member) => SLOT_DOTS[member.slot] + " " + (member.userId === chat.leaderId ? "**" + member.name + "** (líder)" : member.name));
  if (chat.closed) {
    card.addTextDisplayComponents(text(chat.closed.reason === "leader" ? "🚪 O líder, **" + chat.closed.name + "**, saiu e o bate-papo acabou." : "💤 O bate-papo acabou depois de " + CHAT_IDLE_MS / 60_000 + " minutos sem mensagens."));
    return v2(card, files);
  }
  card.addTextDisplayComponents(text(members.join(" · ") + " (" + chat.members.length + "/" + CHAT_MAX_MEMBERS + ")"));
  if (footer) card.addTextDisplayComponents(text(footer));
  card.addSeparatorComponents(separator());
  card.addTextDisplayComponents(text("-# Mensagens de até " + CHAT_MESSAGE_LENGTH + " letras com o teclado do jogo. Quem está na Union Room pode entrar. Fecha sozinho depois de " + CHAT_IDLE_MS / 60_000 + " minutos sem conversa."));
  const button = (label: string, verb: string, style: ButtonStyle, emoji: string) => new ButtonBuilder().setCustomId(customId(UNION_CHAT_PREFIX, chat.id, verb)).setLabel(label).setStyle(style).setEmoji(emoji);
  card.addActionRowComponents(
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      button("Escrever", "write", ButtonStyle.Primary, "✏️"),
      button("Entrar", "join", ButtonStyle.Success, "🙋").setDisabled(chat.members.length >= CHAT_MAX_MEMBERS),
      button("Sair", "leave", ButtonStyle.Secondary, "🚪"),
    ),
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(customId(UNION_CHAT_PREFIX, chat.id, "say"))
        .setPlaceholder("Mandar uma frase pronta…")
        .addOptions(CHAT_REGISTERED_TEXTS.map((phrase, index) => ({ label: phrase, value: String(index) }))),
    ),
  );
  return v2(card, files);
}

/** Edita a mensagem da sala no canal (quem mexeu não foi um botão dela: o menu da Union Room ou o relógio). */
export async function refreshChatMessage(client: Client, container: Container, chat: UnionChat, footer?: string): Promise<void> {
  if (!chat.messageId) return;
  const channel = client.channels.cache.get(chat.channelId) ?? (await client.channels.fetch(chat.channelId).catch(() => null));
  if (!channel?.isTextBased()) return;
  await channel.messages.edit(chat.messageId, { ...(await chatCard(container, chat, footer)), attachments: [] }).catch((error: unknown) => container.logger?.warn("Falha ao atualizar o bate-papo", error));
}

/** O relógio da sala: depois de CHAT_IDLE_MS sem mensagens ela fecha e a mensagem perde os botões. */
export function scheduleChatExpiry(client: Client, container: Container, chat: UnionChat): void {
  const old = timers.get(chat.id);
  if (old) clearTimeout(old);
  if (chat.closed) return;
  const timer = setTimeout(
    () =>
      void withChatLock(chat.id, async () => {
        timers.delete(chat.id);
        const current = chats.get(chat.id);
        if (!current || !expireChat(current, Date.now())) return;
        persistChat(container, current);
        await refreshChatMessage(client, container, current);
      }).catch((error: unknown) => container.logger?.warn("Falha ao fechar o bate-papo", error)),
    Math.max(1_000, chat.updatedAt + CHAT_IDLE_MS - Date.now() + 500),
  );
  timer.unref?.();
  timers.set(chat.id, timer);
}

/**
 * Depois de reiniciar: o relógio de cada sala volta. A que passou do tempo com o bot desligado (até um dia atrás) fecha
 * na hora e a mensagem dela perde os botões.
 */
export async function resumeUnionChats(client: Client, container: Container, now = Date.now()): Promise<number> {
  const saved = (await container.rooms?.list<UnionChat>("union-chat", now - 86_400_000).catch(() => [])) ?? [];
  let resumed = 0;
  for (const stored of saved) {
    if (stored.closed || timers.has(stored.id)) continue;
    const chat = chats.get(stored.id) ?? stored;
    chats.set(chat.id, chat);
    scheduleChatExpiry(client, container, chat);
    resumed++;
  }
  return resumed;
}

export type UnionChatStart =
  | { error: string }
  /** Entrou numa sala que já estava aberta (a mensagem dela foi atualizada). */
  | { joined: UnionChat }
  /** Sala nova: a mensagem vai para o canal (sendNew) e depois guarda o id. */
  | { created: UnionChat; payload: V2Payload; mention?: string };

/**
 * O "Bate-papo" do menu da Union Room. Com outro treinador escolhido: se ele está num bate-papo, entra nele; senão
 * abre um novo chamando ele (o jogo: CHAT no menu de convidar, ACTIVITY_CHAT). Sem ninguém escolhido: entra no
 * bate-papo aberto do servidor que tem vaga, ou abre um.
 */
export async function startUnionChat(
  client: Client,
  container: Container,
  input: { guildId: string; channelId: string; user: { userId: string; name: string }; other?: { userId: string; name: string } },
  now = Date.now(),
): Promise<UnionChatStart> {
  const open = await guildChats(container, input.guildId, now);
  const mine = open.find((chat) => chatMember(chat, input.user.userId));
  if (mine) return { error: "Você já está num bate-papo: " + chatLink(mine) };
  const target = input.other ? open.find((chat) => chatMember(chat, input.other!.userId)) : open.find((chat) => chat.members.length < CHAT_MAX_MEMBERS);
  if (target) {
    return withChatLock(target.id, async () => {
      const chat = (await loadChat(container, target.id)) ?? target;
      const joined = joinChat(chat, input.user, now);
      if ("error" in joined) return { error: joined.error };
      persistChat(container, chat);
      scheduleChatExpiry(client, container, chat);
      await refreshChatMessage(client, container, chat);
      return { joined: chat };
    });
  }
  const chat = createChat({ id: randomUUID().slice(0, 8), guildId: input.guildId, channelId: input.channelId, leader: input.user, now });
  const mention = input.other ? "📣 <@" + input.other.userId + ">, **" + input.user.name + "** chamou você para o bate-papo. Entre pela Union Room ou aqui." : undefined;
  return { created: chat, payload: await chatCard(container, chat, mention), ...(input.other ? { mention: input.other.userId } : {}) };
}

/** A mensagem da sala nova chegou ao canal: guarda o id e liga o relógio. */
export function chatOpened(client: Client, container: Container, chat: UnionChat, messageId: string): void {
  chat.messageId = messageId;
  persistChat(container, chat);
  scheduleChatExpiry(client, container, chat);
}

/** Só para os testes: esquece as salas e os relógios. */
export function resetUnionChats(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  chats.clear();
  locks.clear();
}
