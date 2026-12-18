import type { ModalSubmitInteraction } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { withCampaignLock } from "../../modules/campaign/service.js";
import { heldChangeNotice } from "../../modules/items/heldItems.js";
import { giveMail, isMail, MAIL_TEXT, mailWordsFromLines, MAIL_LINE_WORDS, takeMail } from "../../modules/mail/mail.js";
import { heldMailCard, MAIL_PREFIX, mailModal, paperCard, type HeldMailStep } from "../../modules/mail/present.js";
import { trainerGender } from "../../modules/registration/flow.js";
import { bagCard, isPocket } from "../../modules/trainers/presentBag.js";
import { partyCard } from "../../modules/trainers/presentParty.js";
import { ephemeral, errorNotice } from "../../modules/ui/v2.js";

async function genderOf(container: Container, userId: string): Promise<"male" | "female"> {
  return trainerGender((await container.trainers.find(userId))?.gender);
}

async function partyWith(container: Container, interaction: ComponentInteraction | ModalSubmitInteraction, userId: string, pokemonId: number, notice: string) {
  const party = await container.game.party(userId);
  return partyCard(container, userId, interaction.user.username, interaction.guildId, Math.max(0, party.findIndex((owned) => owned.id === pokemonId)), { notice });
}

async function mine(container: Container, userId: string, pokemonId: string | undefined): Promise<OwnedPokemon | undefined> {
  const owned = await container.pokemon.findById(Number(pokemonId));
  return owned && owned.ownerId === userId ? owned : undefined;
}

/**
 * Cartas fora do jogo (a mochila e a tela de equipe): mail:<userId>:write:<pokemonId>:<item>:<bag|party> abre a janela
 * do Easy Chat e, confirmada, dá a carta; read mostra a carta que o Pokémon segura, take[:lose] pergunta como tirar,
 * topc manda para a caixa de correio do PC, tobag devolve o papel sem a mensagem e paper mostra o papel da mochila.
 */
export const mailButton = defineButton({
  prefix: MAIL_PREFIX,
  async execute(interaction, [userId, action, pokemonId, item, from], container) {
    if (interaction.user.id !== userId || !userId) {
      await interaction.reply(ephemeral(errorNotice("Essa carta não é sua.")));
      return;
    }
    if (action === "write") {
      const paper = container.gameData.item(item ?? "");
      if (!paper || !isMail(item)) return;
      await interaction.showModal(mailModal(customId(MAIL_PREFIX, userId, "write", pokemonId ?? "", item!, from === "party" ? "party" : "bag"), paper.displayName));
      return;
    }
    await interaction.deferUpdate();
    if (action === "paper") {
      if (!isMail(pokemonId)) return;
      await interaction.editReply({ ...(await paperCard(container, userId, pokemonId!, await genderOf(container, userId))), attachments: [] });
      return;
    }
    const owned = await mine(container, userId, pokemonId);
    if (!owned) {
      await interaction.editReply({ ...(await partyCard(container, userId, interaction.user.username, interaction.guildId, 0, { notice: "⚠️ Esse Pokémon não está mais com você." })), attachments: [] });
      return;
    }
    const gender = await genderOf(container, userId);
    if (action === "topc" || action === "tobag") {
      const done = await withCampaignLock(userId, async () => {
        const row = await container.campaigns.get(userId);
        if (!row) return { ok: false as const, reason: MAIL_TEXT.noCampaign };
        const result = await takeMail(container, row.state, owned, action === "topc" ? "pc" : "bag");
        if (result.ok) await container.campaigns.save(userId, row.state);
        return result;
      });
      if (!done.ok) {
        const row = await container.campaigns.get(userId);
        await interaction.editReply({ ...(await heldMailCard(container, owned, row?.state, gender, "read", "⚠️ " + done.reason)), attachments: [] });
        return;
      }
      await interaction.editReply({ ...(await partyWith(container, interaction, userId, owned.id, "✉️ " + done.message)), attachments: [] });
      return;
    }
    const step: HeldMailStep = action === "take" ? (item === "lose" ? "lose" : "take") : "read";
    if (!isMail(owned.data.heldItem)) {
      await interaction.editReply({ ...(await partyWith(container, interaction, userId, owned.id, "⚠️ Esse Pokémon não está segurando uma carta.")), attachments: [] });
      return;
    }
    const row = await container.campaigns.get(userId);
    await interaction.editReply({ ...(await heldMailCard(container, owned, row?.state, gender, step)), attachments: [] });
  },
  async modal(interaction, [userId, action, pokemonId, item, from], container) {
    if (interaction.user.id !== userId || !userId || action !== "write" || !isMail(item)) return;
    await interaction.deferUpdate();
    const words = mailWordsFromLines(MAIL_LINE_WORDS.map((_, index) => interaction.fields.getTextInputValue("l" + index)));
    const pocket = container.gameData.item(item!)?.pocket;
    const back = async (notice: string) =>
      from === "party"
        ? partyWith(container, interaction, userId, Number(pokemonId), notice)
        : bagCard(container, userId, interaction.user.username, interaction.guildId ?? "", isPocket(pocket) ? pocket : "items", item!, notice);
    const owned = await mine(container, userId, pokemonId);
    if (!owned) {
      await interaction.editReply({ ...(await back("⚠️ Esse Pokémon não está mais com você.")), attachments: [] });
      return;
    }
    const change = await withCampaignLock(userId, async () => {
      const row = await container.campaigns.get(userId);
      if (!row) return { ok: false as const, reason: MAIL_TEXT.noCampaign };
      const result = await giveMail(container, row.state, owned, item!, words, interaction.user.username);
      if (result.ok) await container.campaigns.save(userId, row.state);
      return result;
    });
    await interaction.editReply({ ...(await back(change.ok ? heldChangeNotice(container, owned, change) : "⚠️ " + change.reason)), attachments: [] });
  },
});
