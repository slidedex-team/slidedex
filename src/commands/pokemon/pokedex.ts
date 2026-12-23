import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { argsOf } from "../../core/slash/options.js";
import { defineSlash } from "../../core/slash/types.js";
import { seenSpeciesChoices } from "../slashChoices.js";
import { defineButton } from "../../core/interactions/types.js";
import { gameOf } from "../../db/saves.js";
import { incrementGameStat } from "../../modules/campaign/gameStats.js";
import { hasPokedex, inDex, noPokedex, pokedexFlags, shownNumber } from "../../modules/pokedex/dex.js";
import { decodeEmeraldView, emeraldDexCard, emeraldDexSelection, emeraldFilter } from "../../modules/pokedex/presentEmerald.js";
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
      await interaction.reply(ephemeral(errorNotice(noPokedex(userId!))));
      return;
    }
    // o grito (START na página da espécie) vem num áudio só para quem clicou
    if (args[0] === "cry") {
      await interaction.reply({ ...(await dexCryPayload(container, userId!, Number(args[1]))), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferUpdate();
    // o tipo do select também leva dois-pontos ("mon:3:1")
    const picked = args[0] === "s" && interaction.isStringSelectMenu() ? { kind: args.slice(1).join(":"), value: interaction.values[0] ?? "" } : undefined;
    if (gameOf(userId!) === "emerald") {
      const flags = await pokedexFlags(container, userId!);
      await interaction.editReply(await emeraldDexCard(container, userId!, interaction.user.username, picked ? emeraldDexSelection(picked.kind, picked.value, flags) : decodeEmeraldView(args, flags)));
      return;
    }
    const view: DexView = picked ? await dexSelection(container, userId!, picked.kind, picked.value) : decodeView(args);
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
      await message.reply(errorNotice(noPokedex(message.author.id)));
      return;
    }
    // só o Storyteller de Mauville conta as consultas
    if (gameOf(message.author.id) === "emerald") await incrementGameStat(container, [message.author.id], "SLIDEDEX_STAT_CHECKED_POKEDEX");
    const query = args.join(" ").trim();
    const game = gameOf(message.author.id);
    let found: number | undefined;
    if (query) {
      const flags = await pokedexFlags(container, message.author.id);
      const shown = container.gameData.allSpecies.filter((entry) => inDex(flags, entry, game));
      const byNumber = /^\d+$/.test(query);
      const species = byNumber ? shown.find((entry) => shownNumber(flags, entry, game) === Number(query)) : container.gameData.species(query.toLowerCase().replace(/\s+/g, "-").replace(/[.’']/g, ""));
      if (!species || !inDex(flags, species, game)) {
        // o mais parecido entre os que a Pokédex mostra ("pikachy" vira Pikachu)
        const guess = byNumber ? undefined : closestName(query, shown, (entry) => [entry.name, entry.displayName]);
        await message.reply(errorNotice(`Não achei o Pokémon "${query}" na Pokédex ${flags.national ? "Nacional" : game === "emerald" ? "de Hoenn" : "de Kanto"}.` + (guess ? ` Você quis dizer \`${prefix}dex ${guess.displayName.toLowerCase()}\`?` : byNumber ? ` Ela vai do 1 ao ${shown.length}.` : "")));
        return;
      }
      if (!flags.seen.has(species.dex)) {
        await message.reply(errorNotice(`Você ainda não viu nenhum ${species.displayName}.`));
        return;
      }
      found = species.dex;
    }
    if (game === "emerald") {
      const filter = emeraldFilter(await pokedexFlags(container, message.author.id));
      await message.reply(await emeraldDexCard(container, message.author.id, message.author.username, found ? { screen: "entry", dex: found, filter } : { screen: "list", filter, cursor: 0 }));
      return;
    }
    const view: DexView = found ? { screen: "entry", dex: found, from: { screen: "list", order: "numerical", cursor: found - 1 } } : { screen: "menu", cursor: 1 };
    await message.reply(await pokedexCard(container, message.author.id, message.author.username, view));
  },
});
