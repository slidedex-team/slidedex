import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton } from "../../core/interactions/types.js";
import type { SummaryPage } from "../../modules/summary-render/index.js";
import { pokemonSummaryCard, SUMMARY_BUTTON } from "../../modules/pokemon/summary.js";
import { trainerGender } from "../../modules/registration/flow.js";
import { errorNotice } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "info",
  description: "Mostra o resumo de um Pokémon seu (o selecionado, \"ultimo\" ou pelo número).",
  aliases: ["i"],
  usage: "[número|ultimo]",
  async execute({ message, args, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    const arg = args[0]?.toLowerCase();
    const owned =
      arg === "ultimo" || arg === "último" || arg === "l"
        ? await container.pokemon.latest(trainer.userId)
        : arg
          ? await container.pokemon.findByIndex(trainer.userId, Number(arg))
          : trainer.selectedPokemonId
            ? await container.pokemon.findById(trainer.selectedPokemonId)
            : undefined;
    if (!owned || owned.ownerId !== trainer.userId) {
      await message.reply(errorNotice(arg ? `Você não tem um Pokémon #${arg}.` : "Você não tem nenhum Pokémon selecionado."));
      return;
    }
    await message.reply(
      await pokemonSummaryCard(container, owned, {
        viewerId: message.author.id,
        ownerName: message.author.username,
        ownerGender: trainerGender(trainer.gender),
        guildId: message.guildId,
      }),
    );
  },
});

export const summaryButton = defineButton({
  prefix: SUMMARY_BUTTON,
  async execute(interaction, [viewerId, pokemonId, page, cursor], container) {
    if (!interaction.isButton() || !viewerId) return;
    if (interaction.user.id !== viewerId) {
      await interaction.reply({ ...errorNotice("Esse resumo não é seu. Use `.info` para ver os seus Pokémon."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    const [trainer, owned] = await Promise.all([container.trainers.find(viewerId), container.pokemon.findById(Number(pokemonId))]);
    if (!trainer || !owned || owned.ownerId !== viewerId) {
      await interaction.reply({ ...errorNotice("Esse Pokémon não está mais com você."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferUpdate();
    const payload = await pokemonSummaryCard(container, owned, {
      viewerId,
      ownerName: interaction.user.username,
      ownerGender: trainerGender(trainer.gender),
      guildId: interaction.guildId,
      page: page as SummaryPage,
      moveCursor: Number(cursor) || 0,
    });
    await interaction.editReply({ ...payload, attachments: [] });
  },
});
