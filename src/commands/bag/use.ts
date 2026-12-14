import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import { decideEvolution, decideMove, isFieldUsable, partyPicker, useItemFromBag } from "../../modules/items/itemFlow.js";
import { errorNotice } from "../../modules/ui/v2.js";

async function ownerOnly(interaction: ComponentInteraction, userId: string | undefined): Promise<boolean> {
  if (interaction.user.id === userId) return true;
  await interaction.reply({ ...errorNotice("Isso não é seu."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
  return false;
}

export const bagSelectMenu = defineButton({
  prefix: "bagsel",
  async execute(interaction, [userId], container) {
    if (!(await ownerOnly(interaction, userId)) || !interaction.isStringSelectMenu()) return;
    const [item] = interaction.values;
    if (!item) return;
    await interaction.reply({ ...(await partyPicker(container, userId!, item, 0, interaction.guildId)), flags: MessageFlags.IsComponentsV2 });
  },
});

// o resultado não tem imagem: attachments vazio tira a tela de Pokémon da mensagem
export const useButton = defineButton({
  prefix: "use",
  async execute(interaction, [userId, item, slot, moveIndex], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    await interaction.update({ ...(await useItemFromBag(container, userId!, item!, Number(slot), moveIndex === undefined ? undefined : Number(moveIndex))), attachments: [] });
  },
});

/** ▲▼ na tela de Pokémon do item: move o cursor. */
export const useCursorButton = defineButton({
  prefix: "usecur",
  async execute(interaction, [userId, item, cursor], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    await interaction.deferUpdate();
    await interaction.editReply({ ...(await partyPicker(container, userId!, item!, Number(cursor), interaction.guildId)), attachments: [] });
  },
});

export const useSelectMenu = defineButton({
  prefix: "usesel",
  async execute(interaction, [userId, item], container) {
    if (!(await ownerOnly(interaction, userId)) || !interaction.isStringSelectMenu()) return;
    const [slot] = interaction.values;
    if (slot === undefined) return;
    await interaction.update({ ...(await useItemFromBag(container, userId!, item!, Number(slot))), attachments: [] });
  },
});

export const learnButton = defineButton({
  prefix: "learn",
  async execute(interaction, [userId, pokemonId, slot], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    await interaction.update(await decideMove(container, userId!, Number(pokemonId), Number(slot)));
  },
});

export const evolveButton = defineButton({
  prefix: "evo",
  async execute(interaction, [userId, pokemonId, answer], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    await interaction.update(await decideEvolution(container, userId!, Number(pokemonId), answer === "yes"));
  },
});

export default defineCommand({
  name: "usar",
  description: "Usa um item da mochila num Pokémon da equipe (fora da batalha).",
  aliases: ["use"],
  usage: "<item> [posição na equipe 1-6]",
  async execute({ message, args, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    const last = Number(args.at(-1));
    const hasSlot = args.length > 1 && Number.isInteger(last) && last >= 1 && last <= 6;
    const query = (hasSlot ? args.slice(0, -1) : args).join(" ");
    const item = query ? container.gameData.item(query) : undefined;
    if (!item) {
      await message.reply(errorNotice(`Uso: \`${prefix}usar <item> [posição]\`. Veja seus itens na \`${prefix}mochila\`.`));
      return;
    }
    const bag = await container.bag.get(trainer.userId);
    if (!bag[item.name]) {
      await message.reply(errorNotice(`Você não tem **${item.displayName}**.`));
      return;
    }
    const party = await container.game.party(trainer.userId);
    if (!party.some((owned) => isFieldUsable(item.name, owned.data.versionGroup))) {
      await message.reply(errorNotice(`O Professor Oak avisa: não é hora de usar **${item.displayName}**!`));
      return;
    }
    await message.reply(hasSlot ? await useItemFromBag(container, trainer.userId, item.name, last - 1) : await partyPicker(container, trainer.userId, item.name, 0, message.guildId));
  },
});
