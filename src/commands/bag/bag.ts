import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton } from "../../core/interactions/types.js";
import { giveHeldItem, heldChangeNotice, heldItemCard } from "../../modules/items/heldItems.js";
import { bagCard, giveItemPicker, isPocket } from "../../modules/trainers/presentBag.js";
import { errorNotice, notice } from "../../modules/ui/v2.js";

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
    const payload = await bagCard(container, userId, interaction.user.username, interaction.guildId, pocket, Number(cursor) || 0);
    await interaction.update({ ...payload, attachments: [] });
  },
});

/** Fechar mochila (a linha CANCELAR do jogo): a mensagem vira só um aviso. */
export const bagCloseButton = defineButton({
  prefix: "bagclose",
  async execute(interaction, [userId]) {
    if (interaction.user.id !== userId) {
      await interaction.reply({ ...errorNotice("Essa mochila não é sua."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    await interaction.update({ ...notice("🎒 Mochila fechada."), attachments: [] });
  },
});

/** DAR: baggive:<userId>:<item> abre a escolha do Pokémon; baggive:<userId>:<item>:to (menu) entrega. */
export const bagGiveButton = defineButton({
  prefix: "baggive",
  async execute(interaction, [userId, item, step], container) {
    if (interaction.user.id !== userId || !item) {
      await interaction.reply({ ...errorNotice("Essa mochila não é sua."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferUpdate();
    if (step !== "to" || !interaction.isStringSelectMenu()) {
      await interaction.editReply({ ...(await giveItemPicker(container, userId, item)), attachments: [] });
      return;
    }
    const owned = await container.pokemon.findById(Number(interaction.values[0]));
    if (!owned || owned.ownerId !== userId) {
      await interaction.editReply({ ...(await giveItemPicker(container, userId, item)), attachments: [] });
      return;
    }
    const change = await giveHeldItem(container, userId, owned, item);
    const fresh = (await container.pokemon.findById(owned.id)) ?? owned;
    await interaction.editReply({ ...(await heldItemCard(container, userId, fresh, change.ok ? heldChangeNotice(container, owned, change) : "⚠️ " + change.reason)), attachments: [] });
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
    await message.reply(await bagCard(container, message.author.id, message.author.username, message.guildId, isPocket(pocket) ? pocket : "items"));
  },
});
