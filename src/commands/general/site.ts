import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { defineSlash } from "../../core/slash/types.js";
import { COLORS, text, v2 } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "site",
  description: "Manda o link do site do SlideDex: mapa com os jogadores, Pokédex, golpes, itens e como jogar.",
  aliases: ["website", "link"],
  slash: defineSlash({ data: slashCommand("site", "O link do site: mapa dos jogadores, Pokédex, viagens e como jogar") }),
  async execute({ message, container }) {
    const url = container.config.site.url.replace(/\/$/, "");
    const card = new ContainerBuilder()
      .setAccentColor(COLORS.brand)
      .addTextDisplayComponents(
        text(
          "### 🌐 Site do SlideDex",
          url,
          "No **mapa** você vê onde cada jogador está, o que cada pessoa fala e os Pokémon de cada rota. Também tem a **Pokédex**, os **golpes**, os **itens** e um guia de **como jogar**.",
          "-# Entre com o Discord no site para ver o seu treinador no mapa.",
        ),
      );
    const link = (label: string, path: string, emoji: string) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setEmoji(emoji).setURL(url + path);
    const buttons = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      link("Abrir o site", "/", "🌐"),
      link("Mapa", "/mapa", "🗺️"),
      link("Pokédex", "/pokedex", "📕"),
      link("Como jogar", "/comandos", "❓"),
    );
    await message.reply(v2([card, buttons]));
  },
});
