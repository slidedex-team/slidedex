import { PermissionFlagsBits, type Guild, type GuildMember } from "discord.js";
import type { Container } from "../../core/container.js";
import { defineButton } from "../../core/interactions/types.js";
import { tournamentCard, tournamentIn, tournamentInfo } from "../../modules/tournament/service.js";
import { HUB_PREFIX, INFO_PREFIX, hubOf, withTabs, type HubTab } from "../../modules/ui/hub.js";
import { COLORS, ephemeral, errorNotice, noticeCard, v2, type V2Payload } from "../../modules/ui/v2.js";
import { achievementsCard } from "./achievements.js";
import { chatCard, chatInfo } from "./chat.js";
import { audienceOf, eventsCard, eventsInfo } from "./events.js";
import { guideCard } from "./guide.js";
import { missionsCard, missionsInfo } from "./missions.js";
import { profileCard } from "./profile.js";
import { rankingCard } from "./ranking.js";
import { seasonCard, seasonInfo } from "./season.js";

/** O cartão de uma aba, para quem clicou (com as abas embaixo); undefined quando a aba não serve aqui. */
async function tabCard(container: Container, tab: HubTab, userId: string, guild: Guild | null, member: GuildMember | null, username: string): Promise<V2Payload | string> {
  const owner = container.permissions.isOwner(userId);
  switch (tab) {
    case "ranking":
      return guild ? rankingCard(container, guild, userId) : "O ranking é por servidor.";
    case "temporada":
      return guild ? seasonCard(container, guild, userId) : "A temporada é por servidor.";
    case "torneio": {
      const admin = owner || Boolean(member?.permissions?.has?.(PermissionFlagsBits.ManageGuild));
      return v2(tournamentCard(container, tournamentIn(guild?.id ?? ""), userId, admin));
    }
    case "eventos":
      return eventsCard(container, owner, Date.now(), guild?.id, await audienceOf(container, userId));
    case "conversa":
      return guild ? chatCard(container, guild.id, userId) : "A conversa é por servidor.";
    case "perfil": {
      const trainer = await container.trainers.find(userId);
      return trainer ? profileCard(container, trainer, username, guild?.id ?? null, "front", userId) : "Você ainda não começou! Use `" + container.config.discord.prefix + "cadastro`.";
    }
    case "agora":
      return guideCard(container, guild, userId);
    case "missoes":
      return missionsCard(container, userId);
    case "conquistas":
      return achievementsCard(container, userId);
  }
}

/** hub:<userId>:<aba>: troca a aba na mesma mensagem; quem não abriu ganha a mesma aba só para ele, com os dados dele. */
export const hubButton = defineButton({
  prefix: HUB_PREFIX,
  async execute(interaction, [userId, tab], container) {
    if (!tab || !hubOf(tab)) {
      await interaction.deferUpdate();
      return;
    }
    const viewer = interaction.user.id;
    const needsTrainer = tab !== "eventos" && tab !== "torneio" && tab !== "ranking";
    if (needsTrainer && !(await container.trainers.find(viewer))) {
      await interaction.reply(ephemeral(errorNotice("Você ainda não começou! Use `" + container.config.discord.prefix + "cadastro`.")));
      return;
    }
    const own = viewer === userId;
    if (own) await interaction.deferUpdate();
    else await interaction.deferReply({ flags: 64 });
    const member = interaction.member && "permissions" in interaction.member && typeof interaction.member.permissions !== "string" ? (interaction.member as GuildMember) : null;
    const card = await tabCard(container, tab as HubTab, viewer, interaction.guild, member, interaction.user.username);
    const payload = typeof card === "string" ? noticeCard(card, COLORS.error) : withTabs(card, viewer, tab as HubTab);
    await interaction.editReply({ ...payload, attachments: [] });
  },
});

/** O texto do Como funciona de cada tela. */
function infoLines(container: Container, topic: string): string[] | undefined {
  switch (topic) {
    case "temporada":
      return seasonInfo();
    case "eventos":
      return eventsInfo();
    case "conversa":
      return chatInfo(container);
    case "missoes":
      return missionsInfo();
    case "torneio":
      return tournamentInfo(container);
  }
  return undefined;
}

/** info:<tela>: o Como funciona, só para quem clicou. */
export const infoButton = defineButton({
  prefix: INFO_PREFIX,
  async execute(interaction, [topic], container) {
    const lines = infoLines(container, topic ?? "");
    await interaction.reply(ephemeral(lines ? noticeCard(lines.join("\n"), COLORS.neutral) : errorNotice("Essa explicação não existe mais.")));
  },
});
