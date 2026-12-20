import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { argsOf } from "../../core/slash/options.js";
import { defineSlash } from "../../core/slash/types.js";
import { seenSpeciesChoices } from "../slashChoices.js";
import { defineButton } from "../../core/interactions/types.js";
import { dexLimit, hasPokedex, NO_POKEDEX, pokedexFlags } from "../../modules/pokedex/dex.js";
import { decodeView, DEX_PREFIX, dexCryPayload, dexSelection, pokedexCard, type DexView } from "../../modules/pokedex/present.js";
import { errorNotice, ephemeral } from "../../modules/ui/v2.js";
import { closestName } from "../../shared/text.js";

export const pokedexButton = defineButton({
  prefix: DEX_PREFIX,
  async execute(interaction, [userId, ...raw], container) {
    const args = raw.filter((arg) => !arg.startsWith("~"));
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Essa Pokédex não é sua. Abra a sua com `" + container.config.discord.prefix + "pokedex`.")));
      return;
    }
    if (args[0] === "noop") {
      await interaction.deferUpdate();
      return;
    }
    if (!(await hasPokedex(container, userId!))) {
      await interaction.reply(ephemeral(errorNotice(NO_POKEDEX)));
      return;
    }
    // o grito (START na página da espécie) vem num áudio só para quem clicou
    if (args[0] === "cry") {
      await interaction.reply({ ...(await dexCryPayload(container, userId!, Number(args[1]))), flags: MessageFlags.Ephemeral });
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
  aliases: ["dex"],
  usage: "[número ou nome do Pokémon]",
  slash: defineSlash({
    data: slashCommand("pokedex", "Abre a sua Pokédex, ou direto na página de uma espécie").addStringOption((option) =>
      option.setName("especie").setDescription("Número ou nome de um Pokémon que você já viu").setAutocomplete(true).setMaxLength(40),
    ),
    args: (options) => argsOf(options, "especie"),
    defer: true,
    autocomplete: (focus, { userId, container }) => seenSpeciesChoices(container, userId, focus.value),
  }),
  async execute({ message, args, prefix, container }) {
    if (!(await container.trainers.find(message.author.id))) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    if (!(await hasPokedex(container, message.author.id))) {
      await message.reply(errorNotice(NO_POKEDEX));
      return;
    }
    const query = args.join(" ").trim();
    let view: DexView = { screen: "menu", cursor: 1 };
    if (query) {
      const species = container.gameData.species(/^\d+$/.test(query) ? Number(query) : query.toLowerCase().replace(/\s+/g, "-").replace(/[.’']/g, ""));
      const flags = await pokedexFlags(container, message.author.id);
      if (!species || species.dex > dexLimit(flags)) {
        // o mais parecido entre os que a Pokédex mostra ("pikachy" vira Pikachu)
        const guess = /^\d+$/.test(query) ? undefined : closestName(query, container.gameData.allSpecies.filter((entry) => entry.dex <= dexLimit(flags)), (entry) => [entry.name, entry.displayName]);
        await message.reply(errorNotice(`Não achei o Pokémon "${query}" na Pokédex ${flags.national ? "Nacional" : "de Kanto"}.` + (guess ? ` Você quis dizer \`${prefix}dex ${guess.displayName.toLowerCase()}\`?` : /^\d+$/.test(query) ? ` Ela vai do 1 ao ${dexLimit(flags)}.` : "")));
        return;
      }
      if (!flags.seen.has(species.dex)) {
        await message.reply(errorNotice(`Você ainda não viu nenhum ${species.displayName}.`));
        return;
      }
      view = { screen: "entry", dex: species.dex, from: { screen: "list", order: "numerical", cursor: species.dex - 1 } };
    }
    await message.reply(await pokedexCard(container, message.author.id, message.author.username, view));
  },
});
