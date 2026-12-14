import { ContainerBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { emojiUrl } from "../../modules/emojis/EmojiRegistry.js";
import { POCKET_LABELS } from "../../modules/presentation/labels.js";
import { COLORS, errorNotice, section, separator, text, v2 } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "item",
  description: "Mostra os dados de um item da Gen 3.",
  aliases: ["it"],
  usage: "<item>",
  async execute({ message, args, prefix, container }) {
    const query = args.join(" ");
    if (!query) {
      await message.reply(errorNotice(`Uso: \`${prefix}item <item>\``));
      return;
    }
    const item = container.gameData.item(query);
    if (!item) {
      const suggestions = container.gameData.suggestItems(query).map((i) => `\`${i.name}\``);
      await message.reply(errorNotice(`Não encontrei o item **${query}**.${suggestions.length ? ` Você quis dizer: ${suggestions.join(", ")}?` : ""}`));
      return;
    }
    const description = container.text.itemDescription(item);
    const emoji = container.emojis.item(item.name);
    const header = [text(`## ${emoji} ${item.displayName}`.replace("##  ", "## ")), text(description ? `> ${description}` : "-# Sem descrição.")];
    const thumbnail = emoji ? emojiUrl(emoji) : undefined;

    const card = new ContainerBuilder().setAccentColor(COLORS.brand);
    if (thumbnail) card.addSectionComponents(section(header, thumbnail, item.displayName));
    else card.addTextDisplayComponents(...header);
    card
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(
          `**Preço** ${item.price ? `₽${item.price}` : "—"} · **Bolso** ${POCKET_LABELS[item.pocket] ?? item.pocket}`,
          item.holdEffect ? `**Efeito ao segurar** \`${item.holdEffect}\`${item.holdEffectParam ? ` (${item.holdEffectParam})` : ""}` : null,
        ),
      )
      .addTextDisplayComponents(text(`-# Item #${item.id} (índice da Gen 3)`));
    await message.reply(v2(card));
  },
});
