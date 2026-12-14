import { Events, type Message } from "discord.js";
import { spawnCard } from "../../modules/spawns/presentSpawn.js";
import { errorNotice } from "../../modules/ui/v2.js";
import type { SlideDexClient } from "../SlideDexClient.js";
import { defineEvent } from "./types.js";

export function tokenize(input: string): string[] {
  return [...input.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]!);
}

async function maybeSpawn(client: SlideDexClient, message: Message<true>) {
  const { spawns, guildSettings, logger } = client.container;
  const settings = await guildSettings.get(message.guildId);
  if (!settings.spawnsEnabled) return;
  if (!spawns.registerMessage(message.guildId)) return;

  const channelId = settings.spawnChannelIds.length
    ? settings.spawnChannelIds[Math.floor(Math.random() * settings.spawnChannelIds.length)]!
    : message.channelId;
  const channel = channelId === message.channelId ? message.channel : await message.guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isSendable()) return;

  const spawn = spawns.spawn(message.guildId, channel.id, settings.region);
  try {
    const sent = await channel.send(await spawnCard(client.container, spawn));
    spawn.messageId = sent.id;
  } catch (error) {
    logger.warn(`Não consegui enviar o spawn em ${channel.id}`, error);
  }
}

export default defineEvent({
  event: Events.MessageCreate,
  async execute(client, message) {
    if (message.author.bot || !message.inGuild()) return;
    const { prefix } = client.container.config.discord;

    if (!message.content.toLowerCase().startsWith(prefix.toLowerCase())) {
      await maybeSpawn(client, message);
      return;
    }

    const [name, ...args] = tokenize(message.content.slice(prefix.length).trim());
    if (!name) return;
    const command = client.commands.resolve(name);
    if (!command) return;

    try {
      await command.execute({ message, args, prefix, container: client.container });
    } catch (error) {
      client.container.logger.error(`Erro em ${prefix}${command.name}`, error);
      await message.reply(errorNotice("Algo deu errado ao executar esse comando.")).catch(() => undefined);
    }
  },
});
