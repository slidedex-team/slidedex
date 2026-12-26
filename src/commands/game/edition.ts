import type { Client } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { gameOf, regionOf } from "../../db/saves.js";
import { EDITIONS, isEdition, type EditionId } from "../../domain/games.js";
import { settledIn } from "../../domain/pokemon/create.js";
import { SPECIES_DEOXYS } from "../../domain/pokemon/types.js";
import { withCampaignLock } from "../../modules/campaign/lock.js";
import { openSession, saveSession } from "../../modules/campaign/service.js";
import { EDITION_BUTTON, editionCard, type EditionTab, type EditionView } from "../../modules/edition/card.js";
import type { SiteRequest, SiteResult } from "../../modules/site/SiteRequests.js";
import { foldPage } from "../../modules/ui/picker.js";
import { COLORS, ephemeral, errorNotice, noticeCard } from "../../modules/ui/v2.js";
import { openGame } from "./play.js";

const isTab = (value: string | undefined): value is EditionTab => value === "so" || value === "faltam" || value === "premios" || value === "trocas";

/** Grava a versão do save ativo, uma vez só. */
export async function chooseEdition(container: Container, user: { id: string; username: string }, edition: EditionId, guildId: string | null = null): Promise<{ error: string } | { edition: EditionId }> {
  return withCampaignLock(user.id, async () => {
    if (EDITIONS[edition].region !== regionOf(user.id)) return { error: "Essa versão é de outra região. Abra o menu de novo com `" + container.config.discord.prefix + "versao`." };
    const session = await openSession(container, user.id, user.username, guildId);
    if ("error" in session) return session;
    if (session.state.edition) return { error: "Você já escolheu a sua versão: **Pokémon " + EDITIONS[session.state.edition].label + "**." };
    session.state.edition = edition;
    await saveSession(session);
    // o Deoxys de quem já jogava pega a forma do cartucho escolhido
    for (const owned of [...(await container.pokemon.party(user.id)), ...(await container.pokemon.boxed(user.id))])
      if (owned.data.species === SPECIES_DEOXYS) await container.pokemon.update(owned.id, settledIn(owned.data, container.gameData.species(SPECIES_DEOXYS)!, gameOf(user.id), edition));
    return { edition };
  });
}

/** A escolha feita no site: vale como a do menu, e o jogo do Discord já abre na versão nova. */
export async function siteEdition(client: Client, container: Container, request: SiteRequest): Promise<Omit<SiteResult, "id" | "userId">> {
  if (!isEdition(request.item)) return { erro: "Escolha uma das versões." };
  const user = await client.users.fetch(request.userId).catch(() => undefined);
  if (!user) return { erro: "O bot não conseguiu falar com o Discord agora. Tente de novo em instantes." };
  const result = await chooseEdition(container, { id: user.id, username: user.username }, request.item);
  return "error" in result ? { erro: result.error.replace(/[*`]/g, "") } : { aviso: "Você joga Pokémon " + EDITIONS[result.edition].label + "!" };
}

export default defineCommand({
  name: "versao",
  description: "Mostra as versões da sua região, o que muda em cada uma e a que você joga. Quem ainda não escolheu escolhe aqui.",
  aliases: ["versão", "versoes", "versões", "version"],
  async execute({ message, container }) {
    const userId = message.author.id;
    if ((await container.trainers.find(userId))?.clockOffset == null) {
      await message.reply(errorNotice("Você ainda não começou! Use `" + container.config.discord.prefix + "cadastro`."));
      return;
    }
    await message.reply(await editionCard(container, userId));
  },
});

export const editionButton = defineButton({
  prefix: EDITION_BUTTON,
  async execute(interaction, [userId, action, edition, tab], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Isso não é seu. Abra o seu com `" + container.config.discord.prefix + "versao`.")));
      return;
    }
    const show = async (view: EditionView) => {
      await interaction.deferUpdate();
      await interaction.editReply({ ...(await editionCard(container, userId, view)), attachments: [] });
    };
    if (action === "inicio" || !isEdition(edition)) return show({});
    const open = isTab(tab) ? tab : "so";
    if (action === "ver") return show({ edition, tab: open });
    if (action === "mon") {
      const picked = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
      const page = foldPage(picked);
      return show({ edition, tab: open, ...(page !== undefined ? { page } : picked ? { species: picked } : {}) });
    }
    if (action === "quero") return show({ edition, sure: true });
    if (action !== "sim") return;
    await interaction.deferUpdate();
    const result = await chooseEdition(container, interaction.user, edition, interaction.guildId);
    if ("error" in result) {
      await interaction.followUp(ephemeral(errorNotice(result.error)));
      return;
    }
    await interaction.editReply({ ...noticeCard("🎮 Você joga **Pokémon " + EDITIONS[result.edition].label + "**! O seu jogo está abrindo…", COLORS.success), attachments: [] });
    const channel = interaction.channel;
    const opened = await openGame(container, { client: interaction.client, userId, username: interaction.user.username, guild: interaction.guild, guildId: interaction.guildId, channel: channel as never });
    if ("error" in opened) await interaction.followUp(ephemeral(errorNotice(opened.error)));
    else if (opened.moved && opened.threadId) await interaction.followUp(ephemeral(errorNotice("🎮 Seu jogo está em <#" + opened.threadId + ">.")));
  },
});
