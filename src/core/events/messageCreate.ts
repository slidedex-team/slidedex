import { Events } from "discord.js";
import { errorNotice } from "../../modules/ui/v2.js";
import { chatMessage } from "../../modules/chat/engine.js";
import { defineEvent } from "./types.js";

export function tokenize(input: string): string[] {
  return [...input.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]!);
}

export default defineEvent({
  event: Events.MessageCreate,
  async execute(client, message) {
    if (message.author.bot || !message.inGuild()) return;
    const { prefix } = client.container.config.discord;

    if (!message.content.toLowerCase().startsWith(prefix.toLowerCase())) {
      // conversa comum: move o jogo (viagem, ovos, amizade, sequência, semana, Hora do Rush e o selvagem do chat)
      void chatMessage(client.container, message).catch((error: unknown) => client.container.logger.warn("Falha na conversa como motor", error));
      return;
    }

    const [name, ...args] = tokenize(message.content.slice(prefix.length).trim());
    if (!name) return;
    const command = client.commands.resolve(name);
    if (!command) return;
    void client.container.trainers.touch(message.author.id).catch(() => undefined);

    try {
      await command.execute({ message, args, prefix, container: client.container });
    } catch (error) {
      client.container.logger.error(`Erro em ${prefix}${command.name}`, error);
      await message.reply(errorNotice("Algo deu errado ao executar esse comando.")).catch(() => undefined);
    }
  },
});
