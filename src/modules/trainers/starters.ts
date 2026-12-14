import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, type ButtonInteraction } from "discord.js";
import { REGIONS, type RegionId } from "../../domain/games.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { otIdOf, type TrainerProfile } from "../../db/repositories/TrainerRepository.js";
import { pokemonSummaryCard } from "../pokemon/summary.js";
import { TYPE_LABELS } from "../presentation/labels.js";
import { COLORS, componentEmoji, errorNotice, separator, text, v2, type V2Payload } from "../ui/v2.js";

export const STARTERS: Record<RegionId, number[]> = {
  kanto: [1, 4, 7],
  hoenn: [252, 255, 258],
};

export function starterCard(container: Container, userId: string, region: RegionId, profile: TrainerProfile): V2Payload {
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(
      text(
        `## Bem-vindo(a) a ${REGIONS[region].label}!`,
        "Escolha o seu primeiro Pokémon. Ele começa no nível 5 e vai ser o seu Pokémon selecionado.",
      ),
    )
    .addSeparatorComponents(separator());
  const row = new ActionRowBuilder<ButtonBuilder>();
  for (const dex of STARTERS[region]) {
    const species = container.gameData.species(dex)!;
    card.addTextDisplayComponents(
      text(
        `${container.emojis.pokemon(dex)} **${species.displayName}** · ${species.types.map((type) => `${container.emojis.type(type)} ${TYPE_LABELS[type]}`).join(" ")}`,
        `-# ${container.text.speciesFlavor(species, region) ?? ""}`,
      ),
    );
    row.addComponents(
      new ButtonBuilder().setCustomId(customId("starter", userId, region, dex, profile.gender, profile.clockOffset)).setLabel(species.displayName).setStyle(ButtonStyle.Primary).setEmoji(componentEmoji(container.emojis.pokemon(dex, "❔"))!),
    );
  }
  card.addSeparatorComponents(separator()).addActionRowComponents(row);
  return v2(card);
}

export const starterButton = defineButton({
  prefix: "starter",
  async execute(interaction: ButtonInteraction, [userId, region, dexText, genderText, offsetText], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply({ ...errorNotice("Essa escolha não é sua. Use o comando de início para escolher o seu."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    if (await container.trainers.find(userId)) {
      await interaction.reply({ ...errorNotice("Você já escolheu o seu inicial!"), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    const regionId = (region === "hoenn" ? "hoenn" : "kanto") as RegionId;
    const dex = Number(dexText);
    if (!STARTERS[regionId].includes(dex)) return;

    await interaction.deferUpdate();
    const [trainerId = 0, secretId = 0] = [cryptoRng.next32() & 0xffff, cryptoRng.next32() & 0xffff];
    const profile: TrainerProfile = { gender: genderText === "female" ? "female" : "male", clockOffset: Number.isInteger(Number(offsetText)) ? Number(offsetText) : 0 };
    const trainer = await container.game.register(userId, { trainerId, secretId }, profile);
    const pokemon = createPokemon(container.gameData, {
      species: dex,
      level: 5,
      versionGroup: REGIONS[regionId].spritePriority[0],
      otId: otIdOf(trainer),
      shiny: "roll",
      ball: "poke-ball",
      metLocation: REGIONS[regionId].label,
      heldItem: null,
    });
    const { owned } = await container.game.addPokemon(userId, pokemon, interaction.guildId);
    await container.trainers.select(userId, owned.id);

    const card = await pokemonSummaryCard(container, owned, {
      viewerId: userId,
      ownerName: interaction.user.username,
      ownerGender: profile.gender,
      guildId: interaction.guildId,
    });
    await interaction.editReply(card);
    await interaction.followUp(v2(new ContainerBuilder().setAccentColor(COLORS.success).addTextDisplayComponents(text(`🎉 <@${userId}> escolheu **${container.gameData.species(dex)!.displayName}**! A jornada começa agora.`, `-# Você recebeu 5× Poké Ball e 2× Potion. Quando um Pokémon selvagem aparecer, clique em **Batalhar**.`)))).catch(() => undefined);
  },
});
