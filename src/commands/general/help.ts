import { ContainerBuilder } from "discord.js";
import { defineCommand, type Command } from "../../core/commands/types.js";
import { COLORS, errorNotice, separator, text, v2 } from "../../modules/ui/v2.js";

export interface CommandSection {
  title: string;
  commands: Command[];
}

export function createHelpCommand(getSections: () => CommandSection[]): Command {
  return defineCommand({
    name: "ajuda",
    description: "Lista os comandos, ou explica um: `ajuda <comando>`.",
    aliases: ["help", "comandos"],
    usage: "[comando]",
    async execute({ message, args, prefix }) {
      const sections = getSections();
      const query = args[0]?.toLowerCase().replace(prefix, "");
      if (query) {
        const command = sections.flatMap((section) => section.commands).find((c) => c.name === query || c.aliases?.includes(query));
        if (!command) {
          await message.reply(errorNotice(`Não conheço o comando **${query}**. Veja \`${prefix}ajuda\`.`));
          return;
        }
        const card = new ContainerBuilder()
          .setAccentColor(COLORS.brand)
          .addTextDisplayComponents(
            text(
              `## \`${prefix}${command.name}${command.usage ? ` ${command.usage}` : ""}\``,
              command.description,
              command.aliases?.length ? `-# Atalhos: ${command.aliases.map((alias) => `\`${prefix}${alias}\``).join(", ")}` : null,
            ),
          );
        await message.reply(v2(card));
        return;
      }
      const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("## SlideDex • Comandos"));
      for (const section of sections) {
        const lines = section.commands.map((command) => `\`${prefix}${command.name}\` · ${command.description}`);
        card.addSeparatorComponents(separator()).addTextDisplayComponents(text(`### ${section.title}`, ...lines));
      }
      card.addSeparatorComponents(separator()).addTextDisplayComponents(text(`-# Use \`${prefix}ajuda <comando>\` para ver como usar e os atalhos.`));
      await message.reply(v2(card));
    },
  });
}
