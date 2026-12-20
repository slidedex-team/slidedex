import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type Guild, type MessageActionRowComponentBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { argsOf } from "../../core/slash/options.js";
import { defineSlash } from "../../core/slash/types.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import type { Container } from "../../core/container.js";
import { loadWorld } from "../../modules/campaign/world.js";
import { weekKey } from "../../modules/chat/rules.js";
import { seasonKey } from "../../modules/season/rules.js";
import { RANKING_CATEGORIES, rankEntries, rankingCategory, rankingEmoji, type RankingEntry } from "../../modules/ranking/ranking.js";
import { RANKING_LIST_ROWS, renderRanking, type RankingRow } from "../../modules/ranking-render/index.js";
import { attachment, COLORS, componentEmoji, ephemeral, errorNotice, gallery, text, v2, type V2Payload } from "../../modules/ui/v2.js";
import { withTabs } from "../../modules/ui/hub.js";
import { clip } from "../../shared/text.js";

const PODIUM = 3;
const MEMBER_TTL_MS = 10 * 60_000;
const memberCache = new Map<string, { at: number; checked: Set<string>; names: Map<string, string> }>();

/** Quem destes treinadores está no servidor, pelo nome de usuário do Discord (o fetch por id não precisa do intent de membros). */
export async function guildNames(guild: Guild, userIds: string[]): Promise<Map<string, string>> {
  const cached = memberCache.get(guild.id);
  const known = cached && Date.now() - cached.at < MEMBER_TTL_MS ? cached : { at: Date.now(), checked: new Set<string>(), names: new Map<string, string>() };
  memberCache.set(guild.id, known);
  const missing = userIds.filter((id) => !known.checked.has(id));
  for (let i = 0; i < missing.length; i += 100) {
    const batch = missing.slice(i, i + 100);
    const members = await guild.members.fetch({ user: batch }).catch(() => undefined);
    for (const id of batch) {
      const member = members?.get(id) ?? guild.members.cache.get(id);
      if (!members && !member) continue;
      known.checked.add(id);
      if (member) known.names.set(id, member.user.username);
    }
  }
  return known.names;
}

function row(entry: RankingEntry, names: Map<string, string>, value: (entry: RankingEntry) => string, short: (entry: RankingEntry) => string, userId: string): RankingRow {
  return { position: entry.position, name: names.get(entry.stats.userId) ?? "???", female: entry.stats.female, ...(entry.stats.look ? { look: entry.stats.look } : {}), value: value(entry), short: short(entry), you: entry.stats.userId === userId };
}

function button(userId: string, label: string, args: (string | number)[], disabled = false, style = ButtonStyle.Secondary): ButtonBuilder {
  return new ButtonBuilder().setCustomId(customId("rk", userId, ...args)).setLabel(label).setStyle(style).setDisabled(disabled);
}

/** O ranking de uma categoria neste servidor; sem página, abre na página de quem pediu. */
export async function rankingCard(container: Container, guild: Guild, userId: string, categoryId?: string, page?: number): Promise<V2Payload> {
  const category = rankingCategory(categoryId);
  const week = await container.chat?.week(guild.id, weekKey(Date.now()));
  const points = new Map((week ?? []).map((entry) => [entry.userId, entry.points]));
  const season = new Map(((await container.seasons?.season(seasonKey(Date.now()))) ?? []).map((entry) => [entry.userId, entry.points]));
  const stats = (await container.trainers.rankingStats()).map((entry) => ({ ...entry, chatWeek: points.get(entry.userId) ?? 0, season: season.get(entry.userId) ?? 0 }));
  const names = await guildNames(guild, stats.map((entry) => entry.userId));
  const ranked = rankEntries(category, stats.filter((entry) => names.has(entry.userId)));
  const rest = ranked.slice(PODIUM);
  const pages = Math.max(1, Math.ceil(rest.length / RANKING_LIST_ROWS));
  const mine = ranked.findIndex((entry) => entry.stats.userId === userId);
  const start = page ?? (mine >= PODIUM ? Math.floor((mine - PODIUM) / RANKING_LIST_ROWS) : 0);
  const current = Math.max(0, Math.min(pages - 1, Math.trunc(start) || 0));
  const value = (entry: RankingEntry) => category.value(entry.stats);
  const short = (entry: RankingEntry) => category.short(entry.stats);
  const you = mine >= 0 ? "Você está em " + ranked[mine]!.position + "º lugar com " + value(ranked[mine]!) : "Você ainda não aparece neste ranking.";

  const image = attachment(
    await renderRanking(loadWorld(), {
      title: category.label,
      page: current,
      pages,
      podium: [0, 1, 2].map((index) => (ranked[index] ? row(ranked[index]!, names, value, short, userId) : undefined)),
      rows: rest.slice(current * RANKING_LIST_ROWS, (current + 1) * RANKING_LIST_ROWS).map((entry) => row(entry, names, value, short, userId)),
      you,
    }),
    "ranking.png",
  );
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(
      text("### " + rankingEmoji(container.emojis, category.icon) + " Ranking do servidor · " + category.label, "-# " + category.description + " " + (ranked.length === 1 ? "1 treinador" : ranked.length + " treinadores") + " neste ranking."),
    )
    .addMediaGalleryComponents(gallery({ url: image.url, description: "Ranking: " + category.label }))
    .addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(customId("rk", userId, "pick"))
          .setPlaceholder("Escolha uma categoria")
          .addOptions(RANKING_CATEGORIES.map((entry) => ({ label: entry.label, value: entry.id, description: clip(entry.description), emoji: componentEmoji(rankingEmoji(container.emojis, entry.icon)), default: entry.id === category.id }))),
      ),
    );
  // a categoria no select e as páginas da lista em dois botões (sem ▲▼)
  if (pages > 1)
    card.addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        button(userId, "◀ Página anterior", ["p", category.id, current - 1], current === 0),
        button(userId, "Próxima página ▶", ["p", category.id, current + 1], current >= pages - 1),
      ),
    );
  return v2(card, [image.file]);
}

function findCategory(query: string): string | undefined {
  const normalize = (value: string) => value.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const wanted = normalize(query);
  if (!wanted) return undefined;
  return RANKING_CATEGORIES.find((category) => normalize(category.id) === wanted || normalize(category.label) === wanted || normalize(category.label).startsWith(wanted))?.id;
}

export default defineCommand({
  name: "ranking",
  description: "Mostra o ranking dos treinadores deste servidor: Pokédex, insígnias, Hall of Fame, shinies, dinheiro, tempo de jogo, minijogos e batalhas link.",
  aliases: ["rank", "top"],
  usage: "[categoria]",
  slash: defineSlash({
    data: slashCommand("ranking", "O ranking dos treinadores deste servidor").addStringOption((option) =>
      option
        .setName("categoria")
        .setDescription("A categoria que abre primeiro")
        .addChoices(...RANKING_CATEGORIES.map((category) => ({ name: category.label, value: category.id }))),
    ),
    args: (options) => argsOf(options, "categoria"),
    defer: true,
  }),
  async execute({ message, args, container }) {
    if (!message.guild) {
      await message.reply(errorNotice("O ranking é por servidor: use o comando dentro de um servidor."));
      return;
    }
    const query = args.join(" ");
    const category = findCategory(query);
    if (query && !category) {
      await message.reply(errorNotice("Não conheço essa categoria. Use uma destas: " + RANKING_CATEGORIES.map((entry) => "`" + entry.label + "`").join(", ") + "."));
      return;
    }
    await message.reply(withTabs(await rankingCard(container, message.guild, message.author.id, category), message.author.id, "ranking"));
  },
});

/** rk:<userId>:p:<categoria>:<página> | pick (select de categoria) | c:<categoria> (mensagens antigas). */
export const rankingButton = defineButton({
  prefix: "rk",
  async execute(interaction, [userId, action, first, second], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Esse ranking foi aberto por outra pessoa. Use `.ranking` para abrir o seu.")));
      return;
    }
    if (!interaction.guild) return;
    await interaction.deferUpdate();
    const category = action === "pick" && interaction.isStringSelectMenu() ? interaction.values[0] : first;
    const page = action === "p" ? Number(second) || 0 : undefined;
    await interaction.editReply({ ...withTabs(await rankingCard(container, interaction.guild, userId, category, page), userId, "ranking"), attachments: [] });
  },
});
