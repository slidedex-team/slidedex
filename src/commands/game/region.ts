import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { inRegion, regionOf } from "../../db/saves.js";
import { editionOf, EDITIONS, REGIONS, type RegionId } from "../../domain/games.js";
import { mapLabel } from "../../modules/campaign/world.js";
import { canPlay, switchRegion } from "../../modules/region/switch.js";
import { registrationStep } from "../../modules/registration/flow.js";
import { COLORS, ephemeral, errorCard, errorNotice, noticeCard, text, v2, type V2Payload } from "../../modules/ui/v2.js";

const isRegion = (value: string): value is RegionId => Object.hasOwn(REGIONS, value);
const EMOJI: Record<RegionId, string> = { kanto: "🔴", hoenn: "🟢" };

/** Os dois saves lado a lado: onde a pessoa parou em cada região e o botão de ir para a outra. */
async function regionCard(container: Container, userId: string): Promise<V2Payload> {
  const active = regionOf(userId);
  const lines = await Promise.all((Object.keys(REGIONS) as RegionId[]).map(async (region) => {
    const row = await inRegion(region, () => container.campaigns.get(userId)).catch(() => undefined);
    const place = row ? "Pokémon " + EDITIONS[editionOf(row.state)].label + " · " + mapLabel(row.state.map) : "Você ainda não começou aqui.";
    return EMOJI[region] + " **" + REGIONS[region].label + "**" + (region === active ? " · você está aqui" : "") + "\n-# " + place;
  }));
  return v2(
    new ContainerBuilder()
      .setAccentColor(COLORS.brand)
      .addTextDisplayComponents(text("## 🗺️ Sua região", ...lines, "Cada região é um save separado, com equipe, mochila, dinheiro e insígnias próprios. Você troca quando quiser e continua de onde parou."))
      .addActionRowComponents(
        new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
          ...(Object.keys(REGIONS) as RegionId[]).map((region) =>
            new ButtonBuilder().setCustomId(customId("regiao", userId, region)).setLabel(region === active ? "Jogando em " + REGIONS[region].label : "Ir para " + REGIONS[region].label).setStyle(region === active ? ButtonStyle.Secondary : ButtonStyle.Success).setDisabled(region === active),
          ),
        ),
      ),
  );
}

async function goTo(container: Container, userId: string, name: string, region: RegionId): Promise<V2Payload> {
  const result = await switchRegion(container, userId, region);
  if ("error" in result) return errorCard(result.error);
  if (!result.started) return registrationStep(container, userId, name);
  return noticeCard("🗺️ Agora você está em **" + REGIONS[result.region].label + "**. Use `" + container.config.discord.prefix + "jogar` para continuar de onde parou.", COLORS.success);
}

export default defineCommand({
  name: "regiao",
  description: "Mostra em que região você está jogando e troca de uma para a outra. Cada região tem o seu próprio save.",
  aliases: ["região", "region"],
  usage: "[kanto|hoenn]",
  async execute({ message, args, container }) {
    const userId = message.author.id;
    // com Hoenn trancada só há Kanto, e o comando não responde (quem já está lá ainda volta)
    if (regionOf(userId) === "kanto" && !(await canPlay(container, userId, "hoenn"))) return;
    const wanted = args[0]?.trim().toLowerCase() ?? "";
    await message.reply(isRegion(wanted) ? await goTo(container, userId, message.author.username, wanted) : await regionCard(container, userId));
  },
});

export const regionButton = defineButton({
  prefix: "regiao",
  async execute(interaction, [userId, region], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Isso não é seu. Use o comando você mesmo.")));
      return;
    }
    if (!isRegion(region ?? "")) return;
    await interaction.deferUpdate();
    await interaction.editReply({ ...(await goTo(container, userId, interaction.user.username, region as RegionId)), attachments: [] });
  },
});
