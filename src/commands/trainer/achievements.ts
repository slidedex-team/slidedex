import { ActionRowBuilder, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { defineSlash } from "../../core/slash/types.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { ACHIEVEMENTS, achievement, achievementEmoji, achievementProgress } from "../../modules/missions/rules.js";
import { achievementStats, checkAchievements } from "../../modules/missions/service.js";
import { COLORS, componentEmoji, ephemeral, errorNotice, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";
import { withTabs } from "../../modules/ui/hub.js";
import { clip } from "../../shared/text.js";

const NONE = "none";
/** O máximo de opções de um menu do Discord: passou disso, os títulos continuam num segundo menu. */
export const TITLE_OPTIONS = 25;

/** As conquistas do jogador (as trancadas aparecem com o que falta) e o menu para escolher o título do cartão. */
export async function achievementsCard(container: Container, userId: string): Promise<V2Payload> {
  await checkAchievements(container, userId);
  const unlocked = new Map(((await container.missions?.achievements(userId)) ?? []).map((entry) => [entry.id, entry.at]));
  const title = achievement((await container.trainers.find(userId))?.title);
  const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });
  // as que já tem (com a data) e as que faltam, com quanto já foi feito das que contam ("6/25")
  const stats = await achievementStats(container, userId);
  const done = ACHIEVEMENTS.filter((entry) => unlocked.has(entry.id)).map((entry) => achievementEmoji(container.emojis, entry) + " **" + entry.title + "** · " + entry.description + " _(" + date.format(unlocked.get(entry.id)!) + ")_");
  const missing = ACHIEVEMENTS.filter((entry) => !unlocked.has(entry.id)).map((entry) => {
    const { value, goal } = achievementProgress(entry, stats);
    return "🔒 " + entry.title + " · " + entry.description + (goal > 1 ? " **" + value + "/" + goal + "**" : "");
  });
  const lines = [...(done.length ? ["### Conquistadas", ...done] : []), ...(missing.length ? ["### Faltam", ...missing] : [])];
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.shiny)
    .addTextDisplayComponents(
      text(
        "## 🏅 Conquistas · " + unlocked.size + "/" + ACHIEVEMENTS.length,
        title ? "Título no cartão: " + achievementEmoji(container.emojis, title) + " **" + title.title + "**" : "Escolha uma conquista abaixo para virar o seu título no Cartão de Treinador.",
      ),
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(...lines));
  const owned = ACHIEVEMENTS.filter((entry) => unlocked.has(entry.id));
  if (owned.length) {
    const options = [
      { label: "Sem título", value: NONE, default: !title },
      ...owned.map((entry) => ({ label: entry.title, value: entry.id, description: clip(entry.description), emoji: componentEmoji(achievementEmoji(container.emojis, entry))!, default: entry.id === title?.id })),
    ];
    for (let start = 0, page = 0; start < options.length; start += TITLE_OPTIONS, page++) {
      card.addActionRowComponents(
        new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(customId("ach", userId, "title", page))
            .setPlaceholder(page ? "Mais títulos…" : "Escolher o título do cartão…")
            .addOptions(options.slice(start, start + TITLE_OPTIONS)),
        ),
      );
    }
  }
  return v2(card);
}

export const achievementsButton = defineButton({
  prefix: "ach",
  async execute(interaction, [userId], container) {
    if (interaction.user.id !== userId || !interaction.isStringSelectMenu()) {
      await interaction.reply(ephemeral(errorNotice("Essas conquistas não são suas. Use `" + container.config.discord.prefix + "conquistas` para ver as suas.")));
      return;
    }
    const value = interaction.values[0];
    const unlocked = new Set(((await container.missions?.achievements(userId)) ?? []).map((entry) => entry.id));
    if (value !== NONE && !unlocked.has(value ?? "")) {
      await interaction.reply(ephemeral(errorNotice("Essa conquista ainda está trancada.")));
      return;
    }
    await container.trainers.setTitle(userId, value === NONE ? null : (value ?? null));
    await interaction.update(withTabs(await achievementsCard(container, userId), userId, "conquistas"));
  },
});

export default defineCommand({
  name: "conquistas",
  description: "Mostra as suas conquistas e deixa escolher uma como título no Cartão de Treinador.",
  aliases: ["conquista", "titulo", "título", "titulos", "títulos", "achievements"],
  slash: defineSlash({ data: slashCommand("conquistas", "Suas conquistas e o título do Cartão de Treinador"), defer: true }),
  async execute({ message, prefix, container }) {
    if (!(await container.trainers.find(message.author.id))) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    await message.reply(withTabs(await achievementsCard(container, message.author.id), message.author.id, "conquistas"));
  },
});
