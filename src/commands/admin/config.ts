import { ContainerBuilder } from "discord.js";
import { REGIONS, type RegionId } from "../../domain/games.js";
import { defineCommand } from "../../core/commands/types.js";
import { COLORS, errorNotice, notice, text, v2 } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "config",
  description: "Configura o bot no servidor (precisa de Gerenciar Servidor).",
  aliases: ["cfg"],
  usage: "[spawn add|remove|limpar|on|off] [regiao kanto|hoenn]",
  async execute({ message, args, prefix, container }) {
    if (!container.permissions.canManage(message)) {
      await message.reply(errorNotice("Você precisa da permissão **Gerenciar Servidor** (ou ser dono do bot) para isso."));
      return;
    }
    const [section, action] = args.map((arg) => arg.toLowerCase());
    const settings = await container.guildSettings.get(message.guildId);

    if (section === "regiao" || section === "região") {
      if (action !== "kanto" && action !== "hoenn") {
        await message.reply(errorNotice(`Uso: \`${prefix}config regiao kanto|hoenn\``));
        return;
      }
      await container.guildSettings.update(message.guildId, { region: action as RegionId });
      await message.reply(notice(`Região do servidor: **${REGIONS[action as RegionId].label}**. Os spawns e os iniciais vão seguir essa região.`, COLORS.success));
      return;
    }

    if (section === "spawn") {
      const channelId = message.mentions.channels.first()?.id ?? message.channelId;
      let channels = settings.spawnChannelIds;
      if (action === "add") channels = [...new Set([...channels, channelId])];
      else if (action === "remove") channels = channels.filter((id) => id !== channelId);
      else if (action === "limpar") channels = [];
      else if (action === "on" || action === "off") {
        await container.guildSettings.update(message.guildId, { spawnsEnabled: action === "on" });
        await message.reply(notice(`Spawns ${action === "on" ? "ligados" : "desligados"}.`, COLORS.success));
        return;
      } else {
        await message.reply(errorNotice(`Uso: \`${prefix}config spawn add|remove [#canal]\`, \`${prefix}config spawn limpar\` ou \`${prefix}config spawn on|off\``));
        return;
      }
      await container.guildSettings.update(message.guildId, { spawnChannelIds: channels });
      await message.reply(
        notice(channels.length ? `Canais de spawn: ${channels.map((id) => `<#${id}>`).join(", ")}` : "Sem canais fixos: os Pokémon aparecem no canal onde a conversa estiver.", COLORS.success),
      );
      return;
    }

    const card = new ContainerBuilder()
      .setAccentColor(COLORS.brand)
      .addTextDisplayComponents(
        text(
          "## Configuração do servidor",
          `**Região** ${REGIONS[settings.region].label}`,
          `**Spawns** ${settings.spawnsEnabled ? "ligados" : "desligados"}`,
          `**Canais de spawn** ${settings.spawnChannelIds.length ? settings.spawnChannelIds.map((id) => `<#${id}>`).join(", ") : "qualquer canal com conversa"}`,
          `-# \`${prefix}config regiao kanto|hoenn\` · \`${prefix}config spawn add|remove [#canal]\` · \`${prefix}config spawn on|off\``,
        ),
      );
    await message.reply(v2(card));
  },
});
