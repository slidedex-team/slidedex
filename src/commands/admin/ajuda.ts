import { ContainerBuilder, PermissionFlagsBits, type PermissionsBitField } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { plainName } from "../../core/literalNames.js";
import { closestCommand, entryLines, findHelp, topicsFor, type AdminEntry, type AdminLevel, type AdminTopic } from "../../modules/ops/adminHelp.js";
import { row, selectMenu } from "../../modules/ui/picker.js";
import { linkButton } from "../../modules/ui/siteLink.js";
import { COLORS, ephemeral, errorNotice, separator, text, v2, type Payload, type V2Payload } from "../../modules/ui/v2.js";

const PREFIX = "admajuda";
const HOME = "inicio";
const MAX_FOUND = 8;

/** O que a pessoa pode usar do .adm (undefined: nada). */
export function staffLevel(container: Pick<Container, "permissions">, userId: string, permissions: Readonly<PermissionsBitField> | null | undefined): AdminLevel | undefined {
  if (container.permissions.isOwner(userId)) return "dono";
  if (permissions?.has?.(PermissionFlagsBits.ManageGuild)) return "servidor";
  return permissions?.has?.(PermissionFlagsBits.ModerateMembers) ? "moderacao" : undefined;
}

const names = (topic: AdminTopic, prefix: string) => [...new Set(topic.entries.map((entry) => (entry.alone ? prefix : "") + entry.words[0]!))].map((name) => "`" + name + "`").join(" ");
const heading = (topic: AdminTopic) => topic.emoji + " " + topic.title;

/** Os comandos de um cartão, com uma linha vazia entre eles. */
const listed = (entries: AdminEntry[], prefix: string) => text(entries.map((entry) => entryLines(entry, prefix).join("\n")).join("\n\n"));

/** A ajuda do .adm: o índice por assunto (topic undefined) ou um assunto com cada comando explicado. */
export function adminHelpCard(container: Container, userId: string, level: AdminLevel, topic?: AdminTopic, found?: { query: string; entries: AdminEntry[] }): V2Payload {
  const { prefix } = container.config.discord;
  const topics = topicsFor(level);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  if (found) {
    const more = found.entries.length - MAX_FOUND;
    card.addTextDisplayComponents(text("## 🔍 " + found.query)).addSeparatorComponents(separator()).addTextDisplayComponents(listed(found.entries.slice(0, MAX_FOUND), prefix));
    if (more > 0) card.addTextDisplayComponents(text("-# E mais " + more + ". Escreva mais uma palavra para achar o certo."));
  } else if (topic) {
    card.addTextDisplayComponents(text("## " + heading(topic), "-# " + topic.summary)).addSeparatorComponents(separator()).addTextDisplayComponents(listed(topic.entries, prefix));
  } else {
    card
      .addTextDisplayComponents(text("## 🛠️ Comandos do " + prefix + "adm", level === "dono" ? "Escolha um assunto no menu para ver como usar cada comando." : "O que você pode usar neste servidor. Os outros comandos são só dos donos do bot."))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(topics.map((entry) => "**" + heading(entry) + "**\n" + entry.summary + "\n" + names(entry, prefix)).join("\n\n")))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text("-# O jogador pode ser a menção ou o ID. <assim> é obrigatório e [assim] é opcional.", "-# Para procurar: `" + prefix + "adm ajuda trocas`."));
  }
  const current = topic?.id ?? (found ? undefined : HOME);
  card.addActionRowComponents(
    row(
      selectMenu(
        customId(PREFIX, userId, "ir"),
        "Escolha um assunto",
        [{ label: "Todos os assuntos", value: HOME, description: "O começo desta ajuda", emoji: { name: "🛠️" } }, ...topics.map((entry) => ({ label: entry.title, value: entry.id, description: entry.summary, emoji: { name: entry.emoji } }))],
        current,
      ),
    ),
  );
  if (level === "dono") card.addActionRowComponents(row(linkButton(container, { label: topic ? "Fazer pelo site" : "Abrir o painel no site", path: topic?.panel ?? "/admin" })));
  return v2(card);
}

/** A resposta do .adm ajuda: o assunto, os comandos achados ou o índice. */
export function adminHelp(container: Container, userId: string, level: AdminLevel, query = ""): Payload {
  if (!query) return adminHelpCard(container, userId, level);
  const found = findHelp(query, level);
  if (found) return "topic" in found ? adminHelpCard(container, userId, level, found.topic) : adminHelpCard(container, userId, level, undefined, { query: plainName(query.slice(0, 60), "Comandos"), entries: found.entries });
  return unknownCommand(container, level, query);
}

/** Um comando que não existe: o mais parecido, e onde ver todos. */
export function unknownCommand(container: Container, level: AdminLevel, typed: string): Payload {
  const { prefix } = container.config.discord;
  const alone = topicsFor(level).flatMap((topic) => topic.entries).find((entry) => entry.alone && entry.words.includes(typed.toLowerCase()));
  if (alone) return errorNotice(["Esse vai sem o adm:", ...entryLines(alone, prefix)].join("\n"));
  const guess = closestCommand(typed, level);
  return errorNotice("Não conheço **" + plainName(typed.slice(0, 40), "esse comando") + "**." + (guess ? " Você quis dizer `" + prefix + "adm " + guess + "`?" : "") + "\nTodos os comandos: `" + prefix + "adm`.");
}

/** O menu da ajuda: quem abriu troca a própria mensagem; outra pessoa da equipe recebe a dela, só para ela. */
export const adminHelpButton = defineButton({
  prefix: PREFIX,
  // vale também numa manutenção, como o .adm: quem confere é o staffLevel
  anyone: true,
  async execute(interaction, [userId], container) {
    const level = staffLevel(container, interaction.user.id, interaction.memberPermissions);
    if (!level) {
      await interaction.reply(ephemeral(errorNotice("Só os donos do bot e a moderação do servidor usam estes comandos.")));
      return;
    }
    const picked = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
    const card = adminHelpCard(container, interaction.user.id, level, topicsFor(level).find((topic) => topic.id === picked));
    if (interaction.user.id === userId) await interaction.update(card);
    else await interaction.reply(ephemeral(card));
  },
});
