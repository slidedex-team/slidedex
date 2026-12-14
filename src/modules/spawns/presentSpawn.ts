import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import { spriteFor } from "../pokemon/presentPokemon.js";
import { COLORS, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import type { ActiveSpawn } from "./SpawnService.js";

export async function spawnCard(container: Container, spawn: ActiveSpawn): Promise<V2Payload> {
  const image = await spriteFor(container, spawn.pokemon, 4);
  const name = spawn.species.displayName;
  const card = new ContainerBuilder()
    .setAccentColor(spawn.pokemon.shiny ? COLORS.shiny : COLORS.brand)
    .addTextDisplayComponents(
      text(`## Um ${name} selvagem apareceu!${spawn.pokemon.shiny ? " ✨" : ""}`, `Nv. ${spawn.pokemon.level} · quem clicar primeiro em **Batalhar** enfrenta ele. Para capturar, enfraqueça e jogue uma Poké Ball pela Mochila.`),
    );
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: `${name} selvagem` }));
  card
    .addSeparatorComponents(separator())
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(customId("battle-start", spawn.channelId)).setLabel("Batalhar").setEmoji("⚔️").setStyle(ButtonStyle.Danger),
      ),
    );
  return v2(card, image ? [image.file] : []);
}

export function engagedCard(container: Container, spawn: ActiveSpawn, userId: string): V2Payload {
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.neutral)
    .addTextDisplayComponents(text(`### ${container.emojis.pokemon(spawn.species.dex)} ${spawn.species.displayName} selvagem`, `<@${userId}> está batalhando com ele!`));
  return v2(card);
}
