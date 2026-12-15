import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton } from "../../core/interactions/types.js";
import { pokedexFlags } from "../../modules/pokedex/dex.js";
import { decodeView, DEX_PREFIX, dexSelection, pokedexCard, type DexView } from "../../modules/pokedex/present.js";
import { errorNotice } from "../../modules/ui/v2.js";

export const pokedexButton = defineButton({
  prefix: DEX_PREFIX,
  async execute(interaction, [userId, ...raw], container) {
    const args = raw.filter((arg) => !arg.startsWith("~"));
    if (interaction.user.id !== userId) {
      await interaction.reply({ ...errorNotice("Essa Pokédex não é sua. Abra a sua com `" + container.config.discord.prefix + "pokedex`."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    if (args[0] === "noop") {
      await interaction.deferUpdate();
      return;
    }
    await interaction.deferUpdate();
    const view: DexView = args[0] === "s" && interaction.isStringSelectMenu() ? await dexSelection(container, userId!, args[1] ?? "", interaction.values[0] ?? "") : decodeView(args);
    await interaction.editReply(await pokedexCard(container, userId!, interaction.user.username, view));
  },
});

export default defineCommand({
  name: "pokedex",
  description: "Abre a sua Pokédex: vistos, capturados, listas, habitats e a página de cada Pokémon.",
  aliases: ["dex", "pokemon", "p", "pokemons", "lista"],
  usage: "[número ou nome do Pokémon]",
  async execute({ message, args, prefix, container }) {
    if (!(await container.trainers.find(message.author.id))) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    const query = args.join(" ").trim();
    let view: DexView = { screen: "menu", cursor: 1 };
    if (query) {
      const species = container.gameData.species(/^\d+$/.test(query) ? Number(query) : query.toLowerCase().replace(/\s+/g, "-").replace(/[.’']/g, ""));
      if (!species || species.dex > 151) {
        await message.reply(errorNotice(`Não achei o Pokémon "${query}" na Pokédex de Kanto.`));
        return;
      }
      if (!(await pokedexFlags(container, message.author.id)).seen.has(species.dex)) {
        await message.reply(errorNotice(`Você ainda não viu nenhum ${species.displayName}.`));
        return;
      }
      view = { screen: "entry", dex: species.dex, from: { screen: "list", order: "numerical", cursor: species.dex - 1 } };
    }
    await message.reply(await pokedexCard(container, message.author.id, message.author.username, view));
  },
});
