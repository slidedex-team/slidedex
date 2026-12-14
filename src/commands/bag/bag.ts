import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton } from "../../core/interactions/types.js";
import { bagCard, isPocket } from "../../modules/trainers/presentBag.js";
import { errorNotice } from "../../modules/ui/v2.js";

const POCKET_ALIASES: Record<string, string> = {
  itens: "items",
  items: "items",
  bolas: "poke-balls",
  balls: "poke-balls",
  pokebolas: "poke-balls",
  tm: "tm-hm",
  tms: "tm-hm",
  hm: "tm-hm",
  berries: "berries",
  berry: "berries",
  chave: "key-items",
  key: "key-items",
};

export const bagButton = defineButton({
  prefix: "bag",
  async execute(interaction, [userId, pocket, cursor], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply({ ...errorNotice("Essa mochila não é sua."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    if (!isPocket(pocket) || !interaction.guildId) return;
    const payload = await bagCard(container, userId, interaction.user.displayName, interaction.guildId, pocket, Number(cursor) || 0);
    await interaction.update({ ...payload, attachments: [] });
  },
});

export default defineCommand({
  name: "mochila",
  description: "Abre a sua mochila, separada em bolsos como no jogo.",
  aliases: ["bag", "itens", "inventario", "inventário"],
  usage: "[itens|bolas|tm|berries|chave]",
  async execute({ message, args, prefix, container }) {
    if (!(await container.trainers.find(message.author.id))) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}iniciar\`.`));
      return;
    }
    const pocket = POCKET_ALIASES[args[0]?.toLowerCase() ?? ""] ?? "items";
    await message.reply(await bagCard(container, message.author.id, message.member?.displayName ?? message.author.username, message.guildId, isPocket(pocket) ? pocket : "items"));
  },
});
