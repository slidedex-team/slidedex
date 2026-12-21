import { ContainerBuilder, MessageFlags, TextDisplayBuilder, type Client, type Message, type SendableChannels } from "discord.js";
import type { Container } from "../../core/container.js";
import type { CampaignState } from "../campaign/state.js";
import { notifyMode } from "./modes.js";
import { buildScreen, saveSession, type Session } from "../campaign/service.js";
import { COLORS, text } from "../ui/v2.js";
import { playerThread } from "./threads.js";

export { NOTIFY_MODES, notifyMode, type NotifyMode } from "./modes.js";

/** O texto que fica na tela antiga quando o bot não consegue apagar ela. */
export const REOPENED = "🔁 Esta tela foi aberta de novo em outra mensagem.";

/**
 * Uma tela só por jogador: a tela anterior (a mensagem guardada no save) é apagada; se não der, vira um aviso sem
 * botões. keep é a mensagem nova (não apaga se for a mesma).
 */
export async function retireScreen(client: Client, previous: { channelId: string | null; messageId: string | null } | undefined, keep?: string): Promise<"deleted" | "edited" | "none"> {
  if (!previous?.channelId || !previous.messageId || previous.messageId === keep) return "none";
  const channel = await client.channels.fetch(previous.channelId).catch(() => null);
  if (!channel?.isTextBased()) return "none";
  if (await channel.messages.delete(previous.messageId).then(() => true, () => false)) return "deleted";
  const card = new ContainerBuilder().setAccentColor(COLORS.neutral).addTextDisplayComponents(text(REOPENED));
  const edited = await channel.messages.edit(previous.messageId, { components: [card], flags: MessageFlags.IsComponentsV2, attachments: [] }).then(() => true, () => false);
  return edited ? "edited" : "none";
}

const plain = (line: string) => line.replace(/<a?:\w+:\d+>\s?/g, "").trim();

async function directMessage(client: Client, userId: string, content: string): Promise<boolean> {
  const user = await client.users.fetch(userId).catch(() => undefined);
  if (!user) return false;
  return user.send({ content: content.slice(0, 2000), allowedMentions: { parse: [] } }).then(() => true, () => false);
}

/** A tela guardada no save, se ela ainda é a última mensagem do canal (dá para atualizar no lugar sem ela sumir lá em cima). */
async function lastScreen(channel: SendableChannels, previous: { channelId: string | null; messageId: string | null } | undefined): Promise<Message | undefined> {
  if (!previous?.messageId || previous.channelId !== channel.id || !("messages" in channel)) return undefined;
  try {
    const latest = (await channel.messages.fetch({ limit: 1 })).first();
    return latest?.id === previous.messageId ? latest : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A tela do jogo com a linha do que houve, no tópico do jogador no servidor (ou no canal de antes, se o servidor não
 * tem como abrir tópico). Um aviso do jogo (ping: a chegada, a parada da viagem, o cabo ligado) sai numa mensagem nova
 * marcando o jogador, para o Discord notificar, e a tela anterior some (uma tela só). Com DM, a tela muda no lugar e o
 * aviso vai na DM com o link; desligado, muda no lugar sem marcar. Sem ping (o próprio jogador pediu, pelo site), a tela
 * é atualizada no lugar se ainda é a última mensagem ali.
 */
export async function deliverScreen(client: Client, session: Session, where: { guildId: string | null; channelId?: string | null }, stopped: { line: string; notice?: string }, ping = true): Promise<boolean> {
  const { container, userId } = session;
  const mode = notifyMode(session.state);
  const previous = await container.campaigns.get(userId).catch(() => undefined);
  const thread = await playerThread(client, container, where.guildId, userId);
  const channel = thread ?? (where.channelId ? await client.channels.fetch(where.channelId).catch(() => null) : null);
  if (!channel?.isSendable()) {
    await saveSession(session);
    return false;
  }
  const screen = await buildScreen(session, stopped.notice ? { notice: stopped.notice } : {});
  const current = await lastScreen(channel, previous);
  const mention = ping && mode === "thread";
  const head = new TextDisplayBuilder().setContent((mention ? "<@" + userId + "> " : "") + stopped.line);
  const payload = { components: [head, ...screen.components], files: screen.files, flags: screen.flags, allowedMentions: { users: mention ? [userId] : [] } };
  if (current && !mention) {
    const edited = await current.edit({ ...payload, attachments: [] }).then(
      () => true,
      () => false,
    );
    if (edited) {
      await saveSession(session, { channelId: current.channelId, messageId: current.id });
      if (ping && mode === "dm") await directMessage(client, userId, plain(stopped.line) + "\n" + current.url);
      return true;
    }
  }
  const sent = await channel.send(payload).catch((error: unknown) => {
    container.logger?.warn("Não consegui mandar a tela do jogo de " + userId, error);
    return undefined;
  });
  await saveSession(session, sent ? { channelId: sent.channelId, messageId: sent.id } : undefined);
  if (!sent) return false;
  await retireScreen(client, previous, sent.id);
  if (ping && mode === "dm") await directMessage(client, userId, plain(stopped.line) + "\n" + sent.url);
  return true;
}

/**
 * Um aviso curto (o lembrete da viagem parada): no tópico marcando o jogador, na DM ou nenhum, como ele escolheu nas
 * Opções do jogo.
 */
export async function notifyPlayer(client: Client, container: Container, state: Pick<CampaignState, "options">, where: { guildId: string | null; channelId?: string | null }, userId: string, line: string, accent: number = COLORS.warning): Promise<boolean> {
  const mode = notifyMode(state);
  if (mode === "off") return false;
  const thread = await playerThread(client, container, where.guildId, userId);
  if (mode === "dm") return directMessage(client, userId, plain(line) + (thread ? "\n" + thread.url : ""));
  const channel = thread ?? (where.channelId ? await client.channels.fetch(where.channelId).catch(() => null) : null);
  if (!channel?.isSendable()) return false;
  const card = new ContainerBuilder().setAccentColor(accent).addTextDisplayComponents(text("<@" + userId + "> " + line));
  return channel.send({ components: [card], flags: MessageFlags.IsComponentsV2, allowedMentions: { users: [userId] } }).then(() => true, () => false);
}
