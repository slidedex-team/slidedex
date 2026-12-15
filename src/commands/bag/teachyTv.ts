import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { teachyTvPrograms, TEACHY_TV_PROGRAMS } from "../../modules/items/teachyTv.js";
import { bagCard } from "../../modules/trainers/presentBag.js";
import { COLORS, errorNotice, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";

export const TEACHY_TV = "teachy-tv";

/** Sem o TM Case (ou nenhuma TM ainda), a lista do jogo tem só 4 programas. */
async function hasTmCase(container: Container, userId: string): Promise<boolean> {
  const bag = await container.bag.get(userId);
  return Object.entries(bag).some(([name, quantity]) => quantity > 0 && (name === "tm-case" || /^(tm|hm)\d+$/.test(name)));
}

/** A lista de programas da Teachy TV, ou uma página do programa escolhido (o Poké Dude falando). */
export async function teachyTvCard(container: Container, userId: string, programId?: string, page = 0): Promise<V2Payload> {
  const programs = teachyTvPrograms(await hasTmCase(container, userId));
  const tv = container.emojis.item(TEACHY_TV, "📺");
  const program = programs.find((entry) => entry.id === programId);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];
  if (!program) {
    card.addTextDisplayComponents(text("### " + tv + " Teachy TV", "Liga a TV e o **Poké Dude** aparece com o programa de dicas. Qual programa você quer ver?"));
    rows.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(customId("ttv", userId, "pick"))
          .setPlaceholder("Escolha um programa")
          .addOptions(programs.map((entry) => ({ label: entry.label, value: entry.id }))),
      ),
    );
  } else {
    const last = program.pages.length - 1;
    const current = Math.max(0, Math.min(last, page));
    const lines = program.pages[current]!;
    card.addTextDisplayComponents(text("### " + tv + " Teachy TV · " + program.label, "-# Parte " + (current + 1) + " de " + program.pages.length));
    card.addSeparatorComponents(separator());
    card.addTextDisplayComponents(text(lines.map((line) => (line.startsWith("🎬") ? "**" + line + "**" : line)).join("\n\n")));
    const nav = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder().setCustomId(customId("ttv", userId, "show", program.id, current - 1)).setLabel("◀").setStyle(ButtonStyle.Secondary).setDisabled(current === 0),
      current < last
        ? new ButtonBuilder().setCustomId(customId("ttv", userId, "show", program.id, current + 1)).setLabel("Continuar").setEmoji("▶️").setStyle(ButtonStyle.Primary)
        : new ButtonBuilder().setCustomId(customId("ttv", userId, "menu")).setLabel("Outro programa").setEmoji("📺").setStyle(ButtonStyle.Primary),
    );
    rows.push(nav);
  }
  rows.push(
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      ...(program && program.pages.length - 1 > page ? [new ButtonBuilder().setCustomId(customId("ttv", userId, "menu")).setLabel("Outro programa").setStyle(ButtonStyle.Secondary)] : []),
      new ButtonBuilder().setCustomId(customId("ttv", userId, "off")).setLabel("Desligar").setEmoji("✖️").setStyle(ButtonStyle.Secondary),
    ),
  );
  for (const row of rows) card.addActionRowComponents(row);
  return v2(card);
}

/** ttv:<userId>:menu | pick (menu) | show:<programa>:<página> | off (volta para a mochila, nos Itens-chave). */
export const teachyTvButton = defineButton({
  prefix: "ttv",
  async execute(interaction, [userId, action, programId, page], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply({ ...errorNotice("Essa Teachy TV não é sua."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    if (!(await container.bag.get(userId))[TEACHY_TV]) {
      await interaction.update({ ...errorNotice("Você não tem mais a Teachy TV."), attachments: [] });
      return;
    }
    if (action === "off") {
      await interaction.update({ ...(await bagCard(container, userId, interaction.user.username, interaction.guildId ?? "", "key-items")), attachments: [] });
      return;
    }
    const chosen = action === "pick" && interaction.isStringSelectMenu() ? interaction.values[0] : action === "show" ? programId : undefined;
    const valid = TEACHY_TV_PROGRAMS.some((entry) => entry.id === chosen) ? chosen : undefined;
    await interaction.update({ ...(await teachyTvCard(container, userId!, valid, Number(page) || 0)), attachments: [] });
  },
});
