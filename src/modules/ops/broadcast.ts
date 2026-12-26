import { ContainerBuilder, MessageFlags, type Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { COLORS, text } from "../ui/v2.js";

/** O último recado do dono (.adm anunciar): o texto e onde ele saiu, para corrigir ou apagar. */
export interface Broadcast {
  text: string;
  at: number;
  messages: { channelId: string; messageId: string }[];
}

const ID = "recado";
const KEEP_MS = 30 * 86_400_000;
export const BROADCAST_MAX = 3_000;

const payload = (body: string) => ({
  components: [new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("### 📢 Aviso do SlideDex", body))],
  flags: MessageFlags.IsComponentsV2 as const,
  allowedMentions: { parse: [] as [] },
});

/** O último recado, se ainda dá para corrigir ou apagar. */
export const lastBroadcast = async (container: Container): Promise<Broadcast | undefined> => container.rooms?.get<Broadcast>("config", ID);

/** Os canais de avisos que recebem o recado, e quantos servidores ficam sem (não escolheram um canal). */
export async function broadcastTargets(client: Client, container: Container): Promise<{ channels: string[]; without: number }> {
  const settings = (await container.guildSettings.withAnnouncements()).filter((entry) => entry.announceChannelId && client.guilds.cache.has(entry.guildId));
  return { channels: settings.map((entry) => entry.announceChannelId!), without: client.guilds.cache.size - settings.length };
}

export async function sendBroadcast(client: Client, container: Container, body: string, now = Date.now()): Promise<{ sent: number; failed: number }> {
  const { channels } = await broadcastTargets(client, container);
  const broadcast: Broadcast = { text: body, at: now, messages: [] };
  for (const channelId of channels) {
    const channel = await client.channels.fetch(channelId).catch(() => null);
    const sent = channel?.isSendable() ? await channel.send(payload(body)).catch(() => undefined) : undefined;
    if (sent) broadcast.messages.push({ channelId, messageId: sent.id });
  }
  if (broadcast.messages.length) await container.rooms?.save("config", ID, broadcast, now + KEEP_MS);
  return { sent: broadcast.messages.length, failed: channels.length - broadcast.messages.length };
}

/** Corrige (com o texto novo) ou apaga (sem texto) o último recado em todos os canais. undefined: não há recado. */
export async function changeBroadcast(client: Client, container: Container, body: string | undefined): Promise<{ done: number; failed: number } | undefined> {
  const last = await container.rooms?.get<Broadcast>("config", ID);
  if (!last) return undefined;
  const left: Broadcast["messages"] = [];
  for (const entry of last.messages) {
    const channel = await client.channels.fetch(entry.channelId).catch(() => null);
    const ok = channel?.isTextBased() ? await (body === undefined ? channel.messages.delete(entry.messageId) : channel.messages.edit(entry.messageId, payload(body))).then(() => true, () => false) : false;
    if (!ok) left.push(entry);
  }
  if (body !== undefined) await container.rooms!.save("config", ID, { ...last, text: body }, last.at + KEEP_MS);
  else if (left.length) await container.rooms!.save("config", ID, { ...last, messages: left }, last.at + KEEP_MS);
  else await container.rooms!.delete("config", ID);
  return { done: last.messages.length - left.length, failed: left.length };
}
