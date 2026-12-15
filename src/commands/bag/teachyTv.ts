import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { loadWorld } from "../../modules/campaign/world.js";
import { TEACHY_TV_CANCEL, teachyTvPrograms, type TeachyTvProgram } from "../../modules/items/teachyTv.js";
import { programFrame, programLength } from "../../modules/items/teachyTvShow.js";
import { renderTvScreen } from "../../modules/teachy-tv-render/index.js";
import { bagCard } from "../../modules/trainers/presentBag.js";
import { attachment, COLORS, errorNotice, gallery, text, v2, type V2Payload } from "../../modules/ui/v2.js";
import { scheduleSwap } from "../../modules/ui/stillSwaps.js";

export const TEACHY_TV = "teachy-tv";

/** Sem o TM Case (ou nenhuma TM ainda), a lista do jogo tem só 4 programas. */
async function hasTmCase(container: Container, userId: string): Promise<boolean> {
  const bag = await container.bag.get(userId);
  return Object.entries(bag).some(([name, quantity]) => quantity > 0 && (name === "tm-case" || /^(tm|hm)\d+$/.test(name)));
}

function button(userId: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string, disabled = false): ButtonBuilder {
  const built = new ButtonBuilder().setCustomId(customId("ttv", userId, ...args)).setLabel(label).setStyle(style).setDisabled(disabled);
  return emoji ? built.setEmoji(emoji) : built;
}

function row(...buttons: ButtonBuilder[]): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...buttons);
}

/** A lista de programas na tela da TV (o chiado escurecido atrás), com o cursor na opção escolhida. */
export async function teachyTvCard(container: Container, userId: string, cursor = 0): Promise<V2Payload> {
  const programs = teachyTvPrograms(await hasTmCase(container, userId));
  const items = [...programs.map((entry) => entry.label), TEACHY_TV_CANCEL];
  const at = Math.max(0, Math.min(items.length - 1, Math.trunc(cursor) || 0));
  const tv = container.emojis.item(TEACHY_TV, "📺");
  const image = attachment(await renderTvScreen(loadWorld(), { mode: "menu", items, cursor: at, noiseSeed: at + 1 }), "teachy-tv.png");
  const chosen = programs[at];
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(text("### " + tv + " Teachy TV", "Liga a TV e o **Poké Dude** aparece com o programa de dicas. Qual programa você quer ver?"))
    .addMediaGalleryComponents(gallery({ url: image.url, description: "Teachy TV" }))
    .addActionRowComponents(
      row(
        button(userId, "▲", ["menu", at - 1], ButtonStyle.Secondary, undefined, at === 0),
        button(userId, "▼", ["menu", at + 1], ButtonStyle.Secondary, undefined, at === items.length - 1),
        chosen ? button(userId, "Assistir", ["show", chosen.id, 0], ButtonStyle.Primary, "▶️") : button(userId, "Desligar", ["off"], ButtonStyle.Primary, "✖️"),
        ...(chosen ? [button(userId, "Desligar", ["off"], ButtonStyle.Secondary, "✖️")] : []),
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(customId("ttv", userId, "pick"))
          .setPlaceholder("Escolha um programa")
          .addOptions(programs.map((entry, index) => ({ label: entry.label, value: entry.id, default: index === at }))),
      ),
    );
  return v2(card, [image.file]);
}

interface ShowCard {
  payload: V2Payload;
  /** A mesma tela com a imagem parada, para trocar quando o GIF acabar. */
  still?: V2Payload;
  swapAfterMs?: number;
}

/** Uma tela do programa: as falas do Poké Dude na TV ou a batalha de exemplo; cada "Continuar" é um A. */
async function teachyTvShowCard(container: Container, userId: string, programs: TeachyTvProgram[], program: TeachyTvProgram, index: number): Promise<ShowCard> {
  const total = await programLength(container, program);
  const at = Math.max(0, Math.min(total - 1, index));
  const frame = (await programFrame(container, program, at))!;
  const tv = container.emojis.item(TEACHY_TV, "📺");
  const menuCursor = programs.indexOf(program);
  const last = at === total - 1;
  const build = (data: Buffer, name: string) => {
    const image = attachment(data, name);
    const card = new ContainerBuilder()
      .setAccentColor(COLORS.brand)
      .addTextDisplayComponents(text("### " + tv + " Teachy TV · " + program.label))
      .addMediaGalleryComponents(gallery({ url: image.url, description: program.label }))
      .addTextDisplayComponents(text("-# Tela " + (at + 1) + " de " + total))
      .addActionRowComponents(
        row(
          last ? button(userId, "Voltar à lista", ["menu", menuCursor], ButtonStyle.Primary, "📺") : button(userId, "Continuar", ["show", program.id, at + 1], ButtonStyle.Primary, "▶️"),
          ...(last ? [] : [button(userId, "Outro programa", ["menu", menuCursor])]),
          button(userId, "Desligar", ["off"], ButtonStyle.Secondary, "✖️"),
        ),
      );
    return v2(card, [image.file]);
  };
  if (!frame.gif) return { payload: build(frame.png, "teachy-tv.png") };
  return { payload: build(frame.gif, "teachy-tv.gif"), still: build(frame.png, "teachy-tv.png"), swapAfterMs: frame.swapAfterMs ?? 0 };
}

/** ttv:<userId>:menu:<cursor> | pick (lista de programas) | show:<programa>:<tela> | off (volta para a mochila, nos Itens-chave). */
export const teachyTvButton = defineButton({
  prefix: "ttv",
  async execute(interaction, [userId, action, first, second], container) {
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
    await interaction.deferUpdate();
    const programs = teachyTvPrograms(await hasTmCase(container, userId));
    const picked = action === "pick" && interaction.isStringSelectMenu() ? interaction.values[0] : action === "show" ? first : undefined;
    const program = programs.find((entry) => entry.id === picked);
    if (!program) {
      await interaction.editReply({ ...(await teachyTvCard(container, userId, Number(first) || 0)), attachments: [] });
      return;
    }
    const shown = await teachyTvShowCard(container, userId, programs, program, action === "show" ? Number(second) || 0 : 0);
    await interaction.editReply({ ...shown.payload, attachments: [] });
    const still = shown.still;
    if (still) scheduleSwap(() => interaction.editReply({ ...still, attachments: [] }).catch(() => undefined), shown.swapAfterMs ?? 0);
  },
});
