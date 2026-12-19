import { Events } from "discord.js";
import { errorNotice } from "../../modules/ui/v2.js";
import { chatMessage } from "../../modules/chat/engine.js";
import { pointTo } from "../../modules/playerThreads/threads.js";
import { commandGate } from "../commands/gate.js";
import { tokenize } from "../slash/options.js";
import { offerSlashTip } from "../slash/tip.js";
import { SLASH_ENABLED } from "../slash/register.js";
import { commandKey } from "../../modules/usage/tracker.js";
import { defineEvent } from "./types.js";

export { tokenize };

export default defineEvent({
  event: Events.MessageCreate,
  async execute(client, message) {
    if (message.author.bot || !message.inGuild()) return;
    const { prefix } = client.container.config.discord;

    if (!message.content.toLowerCase().startsWith(prefix.toLowerCase())) {
      // conversa comum: move o jogo (viagem, ovos, amizade, sequência, semana, Hora do Rush e o selvagem do chat)
      client.container.usage?.record("chat:mensagem");
      void chatMessage(client.container, message).catch((error: unknown) => client.container.logger.warn("Falha na conversa como motor", error));
      return;
    }

    const [name, ...args] = tokenize(message.content.slice(prefix.length).trim());
    if (!name) return;
    const command = client.commands.resolve(name);
    if (!command) return;
    // o limite de ritmo e o canal de jogo: a resposta é discreta (a reação, ou um aviso que some em alguns segundos)
    const gate = await commandGate(client.container, { userId: message.author.id, command: command.name, guildId: message.guildId, channel: message.channel });
    if (!gate.ok) {
      if (gate.kind === "rate") {
        if (gate.warn) void message.react("⏳").catch(() => undefined);
      } else await pointTo(message, gate.text);
      return;
    }
    void client.container.trainers.touch(message.author.id).catch(() => undefined);
    client.container.usage?.record(commandKey(command.name), message.author.id);

    if (SLASH_ENABLED) offerSlashTip(message, command);
    try {
      await command.execute({ message, args, prefix, container: client.container });
    } catch (error) {
      client.container.logger.error(`Erro em ${prefix}${command.name}`, error);
      await message.reply(errorNotice("Algo deu errado ao executar esse comando.")).catch(() => undefined);
    }
  },
});
