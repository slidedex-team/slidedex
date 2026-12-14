import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, type MessageActionRowComponentBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import type { Container } from "../../core/container.js";
import type { TrainerRow } from "../../db/schema.js";
import { formatClock, gameTime } from "../../domain/clock.js";
import { DEFAULT_REGION, REGIONS } from "../../domain/games.js";
import { battleRenderVersionGroup } from "../../modules/battle-render/index.js";
import { adjustClockRow, GENDER_LABELS, trainerGender } from "../../modules/registration/flow.js";
import { hasAllHoennMons, hasAllKantoMons, renderTrainerCard, trainerCardStars } from "../../modules/trainer-card-render/index.js";
import { attachment, COLORS, errorNotice, gallery, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";

type Side = "front" | "back";

async function profileCard(container: Container, trainer: TrainerRow, name: string, guildId: string | null, side: Side, viewerId: string): Promise<V2Payload> {
  const own = viewerId === trainer.userId;
  const gender = trainerGender(trainer.gender);
  const settings = guildId ? await container.guildSettings.get(guildId) : undefined;
  const versionGroup = battleRenderVersionGroup(REGIONS[settings?.region ?? DEFAULT_REGION].spritePriority[0]);
  const caught = await container.pokemon.ownedSpecies(trainer.userId);
  const regional = new Set<number>();
  for (const species of caught) {
    const dex = container.gameData.species(species)?.pokedex.hoenn;
    if (dex) regional.add(dex);
  }
  const stars =
    versionGroup === "firered-leafgreen"
      ? trainerCardStars({ versionGroup, hallOfFame: false, pokedexComplete: hasAllKantoMons(caught), nationalDexComplete: false })
      : trainerCardStars({ versionGroup, hallOfFame: false, pokedexComplete: hasAllHoennMons(regional) });
  // Tempo de jogo: o bot não mede sessões, então conta desde o cadastro (limite do jogo: 999:59).
  const minutes = Math.min(999 * 60 + 59, Math.max(0, Math.floor((Date.now() - trainer.createdAt.getTime()) / 60_000)));
  const png = await renderTrainerCard(
    {
      versionGroup,
      side,
      gender,
      name,
      trainerId: trainer.trainerId,
      money: trainer.money,
      pokedex: caught.size,
      playTime: { hours: Math.floor(minutes / 60), minutes: minutes % 60 },
      stars,
      badges: Array<boolean>(8).fill(false),
    },
    { scale: 3 },
  ).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o cartão de treinador", error);
    return undefined;
  });
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const files = [];
  if (png) {
    const image = attachment(png, "cartao.png");
    files.push(image.file);
    card.addMediaGalleryComponents(gallery({ url: image.url, description: "Cartão de treinador de " + name }));
  } else {
    card.addTextDisplayComponents(
      text(
        "## Cartão de treinador",
        "**" + name + "** · " + GENDER_LABELS[gender] + " · ID Nº **" + String(trainer.trainerId).padStart(5, "0") + "**",
        "💰 Dinheiro: **₽" + trainer.money.toLocaleString("pt-BR") + "**",
        "📕 Pokédex: **" + caught.size + "**",
      ),
    );
  }
  const clock =
    trainer.clockOffset != null ? "🕒 Relógio do jogo: **" + formatClock(gameTime(trainer.clockOffset)) + "**" : "🕒 Relógio ainda não acertado.";
  const started = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" }).format(trainer.createdAt);
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text("-# " + clock + " · começou a jornada em " + started + "."));
  const flip = new ButtonBuilder()
    .setCustomId(customId("tcard", trainer.userId, side === "front" ? "back" : "front"))
    .setLabel(side === "front" ? "Ver o verso" : "Ver a frente")
    .setEmoji("🔄")
    .setStyle(ButtonStyle.Secondary);
  card.addActionRowComponents(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(flip));
  if (own && trainer.clockOffset != null) card.addActionRowComponents(adjustClockRow(trainer.userId, gender, trainer.clockOffset));
  return v2(card, files);
}

export const trainerCardButton = defineButton({
  prefix: "tcard",
  async execute(interaction, [userId, side], container) {
    if (!interaction.isButton() || !userId) return;
    const trainer = await container.trainers.find(userId);
    if (!trainer) {
      await interaction.reply({ ...errorNotice("Esse treinador não existe mais."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    const user = await interaction.client.users.fetch(userId).catch(() => undefined);
    const name = user?.username ?? "?";
    const payload = await profileCard(container, trainer, name, interaction.guildId, side === "back" ? "back" : "front", interaction.user.id);
    await interaction.update({ ...payload, attachments: [] });
  },
});

export default defineCommand({
  name: "perfil",
  description: "Mostra o seu cartão de treinador (ou o de outra pessoa).",
  aliases: ["treinador", "trainer", "card"],
  usage: "[@usuário]",
  async execute({ message, prefix, container }) {
    const user = message.mentions.users.first() ?? message.author;
    const own = user.id === message.author.id;
    const trainer = await container.trainers.find(user.id);
    if (!trainer) {
      await message.reply(errorNotice(own ? "Você ainda não começou! Use \`" + prefix + "cadastro\`." : "<@" + user.id + "> ainda não tem cadastro."));
      return;
    }
    const name = user.username;
    await message.reply(await profileCard(container, trainer, name, message.guildId, "front", message.author.id));
  },
});
