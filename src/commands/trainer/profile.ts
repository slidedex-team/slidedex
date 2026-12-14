import { ContainerBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { formatClock, gameTime } from "../../domain/clock.js";
import { adjustClockRow, GENDER_LABELS, trainerGender } from "../../modules/registration/flow.js";
import { COLORS, errorNotice, separator, text, v2 } from "../../modules/ui/v2.js";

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
      await message.reply(errorNotice(own ? `Você ainda não começou! Use \`${prefix}cadastro\`.` : `<@${user.id}> ainda não tem cadastro.`));
      return;
    }
    const member = message.guild.members.cache.get(user.id) ?? (await message.guild.members.fetch(user.id).catch(() => undefined));
    const name = member?.displayName ?? user.displayName;
    const gender = trainerGender(trainer.gender);
    const dex = (await container.pokemon.ownedSpecies(user.id)).size;
    const started = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" }).format(trainer.createdAt);
    const clock =
      trainer.clockOffset != null
        ? `🕒 Relógio do jogo: **${formatClock(gameTime(trainer.clockOffset))}**`
        : `🕒 Relógio ainda não acertado${own ? ` — termine o cadastro com \`${prefix}cadastro\`` : ""}.`;
    const card = new ContainerBuilder()
      .setAccentColor(COLORS.brand)
      .addTextDisplayComponents(text(`## Cartão de treinador`, `**${name}** · ${GENDER_LABELS[gender]}`, `ID Nº **${String(trainer.trainerId).padStart(5, "0")}**`))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(`💰 Dinheiro: **₽${trainer.money.toLocaleString("pt-BR")}**`, `📕 Pokédex: **${dex}**`, clock, `-# Começou a jornada em ${started}.`));
    if (own && trainer.clockOffset != null) card.addActionRowComponents(adjustClockRow(user.id, gender, trainer.clockOffset));
    await message.reply(v2(card));
  },
});
