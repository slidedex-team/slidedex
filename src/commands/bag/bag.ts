import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton } from "../../core/interactions/types.js";
import { giveHeldItem, heldChangeNotice } from "../../modules/items/heldItems.js";
import { bagCard, isPocket } from "../../modules/trainers/presentBag.js";
import { partyCard } from "../../modules/trainers/presentParty.js";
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

/**
 * DAR da mochila: baggive:<userId>:<item> abre a tela da equipe perguntando a quem dar; baggive:<userId>:<item>:nav:<cursor>
 * move o cursor e baggive:<userId>:<item>:to[:<pokemonId>] (botão ou menu) entrega e volta para a mochila, como no jogo.
 */
export const bagGiveButton = defineButton({
  prefix: "baggive",
  async execute(interaction, [userId, item, step, arg], container) {
    if (interaction.user.id !== userId || !item) {
      await interaction.reply({ ...errorNotice("Essa mochila não é sua."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferUpdate();
    const choose = (cursor: number, notice?: string) => partyCard(container, userId, interaction.user.username, interaction.guildId, cursor, { give: { item }, ...(notice ? { notice } : {}) });
    if (step !== "to") {
      await interaction.editReply({ ...(await choose(step === "nav" ? Number(arg) || 0 : 0)), attachments: [] });
      return;
    }
    const pokemonId = interaction.isStringSelectMenu() ? interaction.values[0] : arg;
    const owned = await container.pokemon.findById(Number(pokemonId));
    const party = await container.game.party(userId);
    const slot = Math.max(0, party.findIndex((member) => member.id === owned?.id));
    if (!owned || owned.ownerId !== userId) {
      await interaction.editReply({ ...(await choose(0, "⚠️ Esse Pokémon não está mais com você.")), attachments: [] });
      return;
    }
    const change = await giveHeldItem(container, userId, owned, item);
    if (!change.ok) {
      await interaction.editReply({ ...(await choose(slot, "⚠️ " + change.reason)), attachments: [] });
      return;
    }
    const pocket = container.gameData.item(item)?.pocket;
    const payload = await bagCard(container, userId, interaction.user.username, interaction.guildId ?? "", isPocket(pocket) ? pocket : "items", 0, heldChangeNotice(container, owned, change));
    await interaction.editReply({ ...payload, attachments: [] });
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
