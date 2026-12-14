import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton } from "../../core/interactions/types.js";
import { pokemonListCard } from "../../modules/pokemon/presentPokemon.js";
import { errorNotice } from "../../modules/ui/v2.js";

export const pokemonListButton = defineButton({
  prefix: "plist",
  async execute(interaction, [userId, pageText], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply({ ...errorNotice("Essa lista não é sua."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    await interaction.update(await pokemonListCard(container, userId!, interaction.user.displayName, Math.max(0, Number(pageText))));
  },
});

export default defineCommand({
  name: "pokemon",
  description: "Lista os seus Pokémon.",
  aliases: ["p", "lista", "pokemons"],
  usage: "[página]",
  async execute({ message, args, prefix, container }) {
    if (!(await container.trainers.find(message.author.id))) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    const page = Math.max(0, (Number(args[0]) || 1) - 1);
    await message.reply(await pokemonListCard(container, message.author.id, message.author.displayName, page));
  },
});
