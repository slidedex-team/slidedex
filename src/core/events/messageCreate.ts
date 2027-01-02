import { Events } from "discord.js";
import { errorNotice, notice } from "../../modules/ui/v2.js";
import { closestName } from "../../shared/text.js";
import { accessBlock } from "../../modules/access/access.js";
import { pauseBlock } from "../../modules/ops/pause.js";
import { chatCounts } from "../../modules/campaign/chatBoost.js";
import { chatMessage } from "../../modules/chat/engine.js";
import { pointTo } from "../../modules/playerThreads/threads.js";
import { commandGate } from "../commands/gate.js";
import { tokenize } from "../slash/options.js";
import { canModerate } from "../../modules/moderation/commands.js";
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
      // conversa comum: move o jogo (viagem, ovos, amizade, sequência, semana e Hora do Rush)
      if (!chatCounts(client.container.config, message.guildId, message.channel)) return;
      if ((await accessBlock(client.container, message.author.id)) || (await pauseBlock(client.container, "tudo", message.author.id))) return;
      client.container.usage?.record("chat:mensagem");
      void chatMessage(client.container, message).catch((error: unknown) => client.container.logger.warn("Falha na conversa como motor", error));
      return;
    }

    const [name, ...args] = tokenize(message.content.slice(prefix.length).trim());
    if (!name) return;
    const command = client.commands.resolve(name);
    const { quiet } = client.container;
    if (quiet && !(await quiet.listens(message.channelId))) {
      // fora do canal de jogo o bot não responde: só os comandos dos donos e da moderação valem ali
      const owner = client.container.permissions.isOwner(message.author.id);
      const staff = command?.name === "adm" ? canModerate(client.container, message) : owner && (command?.name === "teaser" || command?.name === "evento");
      if (!staff) return;
      quiet.answer(message.id);
    }
    if (!command) {
      // um comando digitado errado (.equipr, .mohila): o bot mostra o mais parecido em vez de ficar quieto
      const guess = /^[\p{L}]+$/u.test(name) ? closestName(name, client.commands.all(), (entry) => [entry.name, ...(entry.aliases ?? [])]) : undefined;
      const ownerOnly = guess && ["adm", "evento", "teaser"].includes(guess.name) && !client.container.permissions.isOwner(message.author.id);
      // fora do canal de jogo ou no limite de ritmo, fica quieto (como o comando certo ficaria)
      if (guess && !ownerOnly && (await commandGate(client.container, { userId: message.author.id, command: guess.name, guildId: message.guildId, channel: message.channel })).ok)
        await message.reply(notice("Não conheço `" + prefix + name + "`. Você quis dizer `" + prefix + guess.name + (args.length ? " " + args.join(" ") : "") + "`?")).catch(() => undefined);
      return;
    }
    // fora do canal de jogo, um aviso que some em alguns segundos; no limite de ritmo, silêncio
    const gate = await commandGate(client.container, { userId: message.author.id, command: command.name, guildId: message.guildId, channel: message.channel });
    if (!gate.ok) {
      if (gate.kind !== "rate") await pointTo(message, gate.text);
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
