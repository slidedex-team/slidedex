import { ButtonBuilder, ButtonStyle, ContainerBuilder } from "discord.js";
import { defineCommand, type Command } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { plainName } from "../../core/literalNames.js";
import { argsOf, matchChoices } from "../../core/slash/options.js";
import { defineSlash } from "../../core/slash/types.js";
import { customId, defineButton, type ButtonHandler } from "../../core/interactions/types.js";
import { row, selectMenu } from "../../modules/ui/picker.js";
import { COLORS, errorNotice, ephemeral, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";

export interface CommandSection {
  title: string;
  /** O emoji do grupo no índice, no select e no título da página. */
  emoji?: string;
  /** Uma linha sobre o que tem no grupo (no índice e embaixo do título). */
  summary?: string;
  commands: Command[];
}

const HELP_PREFIX = "cmds";

/** O que fica dentro do .jogar (sem comando próprio): os menus e os lugares do jogo. */
export const IN_GAME = [
  "🧵 **Tópico de jogo:** o jogo abre no seu tópico \"Jogo de <seu username>\", com a tela, as batalhas, a loja, o PC e os avisos.",
  "🧭 **Viagem:** começa no mapa do site (botão **Viajar pelo site**); as paradas e a chegada avisam no seu tópico.",
  "🔔 **Avisos:** nas ⚙️ Opções, no tópico, por mensagem direta ou desligados.",
  "📋 **Menu:** Pokémon, Mochila, Pokédex, cartão, ⚙️ Opções (estilo e cena de batalha) e ❓ Ajuda do jogo, que abre no assunto da tela em que você está.",
  "🎁 **Mystery Gift:** depois da Pokédex, os Wonder Cards e as Wonder News do servidor. O prêmio sai com o entregador no 2º andar do Centro Pokémon.",
  "🏥 **2º andar do Centro Pokémon:** Trade Center (troca), Colosseum (batalha Simples, Dupla ou Multi) e Union Room, com bate-papo e o cartão dos outros jogadores.",
  "👥 **Outro jogador perto no mapa:** fale com ele para batalhar, trocar ou ver o cartão ali mesmo.",
  "✉️ **Cartas:** dê uma carta a um Pokémon para escrever uma mensagem. As tiradas vão para a caixa de correio do PC.",
  "🗺️ **Town Map:** use o item na mochila para ver o mapa da região.",
];

/** A página do que dá para fazer dentro do .jogar (não é um grupo de comandos). */
const IN_GAME_PAGE: CommandSection = { title: "Dentro do jogo", emoji: "🗺️", summary: "Menus, lugares e o que dá para fazer com outros jogadores.", commands: [] };

/** As páginas da ajuda: o índice, um grupo por página, o que tem dentro do jogo e, para o dono, os comandos dele. */
function helpPages(sections: CommandSection[], extra: CommandSection[]): (CommandSection | null)[] {
  return [null, ...sections, IN_GAME_PAGE, ...extra];
}

function sectionLabel(section: CommandSection): string {
  return (section.emoji ? section.emoji + " " : "") + section.title;
}

function usageOf(command: Command, prefix: string): string {
  return "`" + prefix + command.name + (command.usage ? " " + command.usage : "") + "`";
}

/** Um comando por extenso: como usar, o que faz e os atalhos. */
export function commandCard(command: Command, prefix: string): V2Payload {
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(
      text(
        "## " + usageOf(command, prefix),
        command.description,
        command.aliases?.length ? "-# Atalhos: " + command.aliases.map((alias) => "`" + prefix + alias + "`").join(", ") : null,
      ),
    );
  return v2(card);
}

/**
 * A ajuda em páginas: o índice com os grupos, uma página por grupo com os comandos, o que dá para fazer dentro do
 * .jogar e, para o dono do bot, os comandos dele. Embaixo, o select para pular de página, o select para abrir um
 * comando e os botões de página.
 */
export function helpCard(sections: CommandSection[], prefix: string, userId: string, extra: CommandSection[] = [], page = 0): V2Payload {
  const pages = helpPages(sections, extra);
  const current = Math.min(Math.max(0, Math.trunc(page) || 0), pages.length - 1);
  const section = pages[current];
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  if (!section) {
    card.addTextDisplayComponents(
      text(
        "## 📖 Ajuda do SlideDex",
        "O SlideDex é o Pokémon FireRed e LeafGreen jogado aqui no Discord.",
        "**Para começar:** `" + prefix + "cadastro` cria o seu treinador e `" + prefix + "jogar` abre o jogo no seu tópico. Lá dentro, tudo é feito pelos botões e menus embaixo da imagem.",
      ),
    );
    card.addSeparatorComponents(separator()).addTextDisplayComponents(
      text(
        "### O que tem aqui",
        ...pages.flatMap((entry, index) => (entry ? ["**" + index + ". " + sectionLabel(entry) + "**" + (entry.summary ? " · " + entry.summary : "")] : [])),
      ),
    );
  } else {
    card.addTextDisplayComponents(text("## " + sectionLabel(section), section.summary ? "-# " + section.summary : null));
    if (section === IN_GAME_PAGE) {
      card.addSeparatorComponents(separator()).addTextDisplayComponents(text("Tudo isto fica no `" + prefix + "jogar`, sem comando próprio:", ...IN_GAME.map((line) => "- " + line)));
    } else {
      card.addSeparatorComponents(separator()).addTextDisplayComponents(
        text(
          ...section.commands.flatMap((command) => [
            "**" + usageOf(command, prefix) + "**",
            command.description,
            command.aliases?.length ? "-# Também: " + command.aliases.map((alias) => "`" + prefix + alias + "`").join(", ") : null,
            "",
          ]),
        ),
      );
    }
  }
  card.addTextDisplayComponents(text("-# Página " + (current + 1) + " de " + pages.length));
  card.addActionRowComponents(
    row(
      selectMenu(
        customId(HELP_PREFIX, userId, "g"),
        "Ir para…",
        pages.map((entry, index) => ({
          label: entry ? entry.title : "Início",
          value: String(index),
          ...(entry?.summary ? { description: entry.summary } : { description: "Como começar e os grupos de comandos" }),
          emoji: { name: entry?.emoji ?? "📖" },
        })),
        String(current),
      ),
    ),
  );
  const commands = section ? section.commands : [];
  if (commands.length) {
    card.addActionRowComponents(
      row(
        selectMenu(
          customId(HELP_PREFIX, userId, "c"),
          "Ver como usar um comando…",
          commands.map((command) => ({ label: prefix + command.name + (command.usage ? " " + command.usage : ""), value: command.name, description: command.description })),
        ),
      ),
    );
  }
  const go = (label: string, target: number, disabled: boolean) =>
    new ButtonBuilder().setCustomId(customId(HELP_PREFIX, userId, "p", target)).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(disabled);
  card.addActionRowComponents(row(go("◀ Anterior", current - 1, current <= 0), go("Próxima ▶", current + 1, current >= pages.length - 1)));
  return v2(card);
}

function findCommand(sections: CommandSection[], query: string): Command | undefined {
  return sections.flatMap((section) => section.commands).find((c) => c.name === query || c.slash?.data.name === query || c.aliases?.includes(query));
}

export function createHelpCommand(getSections: () => CommandSection[], getOwnerCommands: () => CommandSection[] = () => []): Command {
  return defineCommand({
    name: "ajuda",
    description: "A ajuda em páginas, por grupo de comandos. Com um comando, explica ele: `.ajuda equipe`.",
    aliases: ["help", "comandos"],
    usage: "[comando]",
    slash: defineSlash({
      data: slashCommand("ajuda", "Os comandos do bot e o que dá para fazer no jogo").addStringOption((option) =>
        option.setName("comando").setDescription("Um comando para ver como usar").setAutocomplete(true).setMaxLength(32),
      ),
      args: (options) => argsOf(options, "comando"),
      autocomplete: async (focus, { userId, container }) => {
        const prefix = container.config.discord.prefix;
        const commands = [...getSections(), ...(container.permissions.isOwner(userId) ? getOwnerCommands() : [])].flatMap((section) => section.commands);
        return matchChoices(commands, focus.value, (command) => [command.name, ...(command.aliases ?? [])]).map((command) => ({ name: prefix + command.name + " · " + command.description, value: command.name }));
      },
    }),
    async execute({ message, args, prefix, container }) {
      const sections = getSections();
      const extra = container.permissions.isOwner(message.author.id) ? getOwnerCommands() : [];
      const query = args[0]?.toLowerCase().replace(prefix, "").replace(/^\//, "");
      if (query) {
        const command = findCommand([...sections, ...extra], query);
        if (!command) {
          await message.reply(errorNotice(`Não conheço o comando **${plainName(query, "?")}**. Veja \`${prefix}ajuda\`.\nTem uma dúvida sobre o jogo? Pergunte ao Prof. Oak: \`${prefix}oak <sua pergunta>\``));
          return;
        }
        await message.reply(commandCard(command, prefix));
        return;
      }
      await message.reply(helpCard(sections, prefix, message.author.id, extra));
    },
  });
}

/**
 * Os botões e selects da ajuda: trocar de página (quem abriu muda a mensagem; outra pessoa recebe a própria ajuda só
 * para ela) e abrir um comando (só para quem clicou).
 */
export function createHelpButton(getSections: () => CommandSection[], getOwnerCommands: () => CommandSection[] = () => []): ButtonHandler {
  return defineButton({
    prefix: HELP_PREFIX,
    async execute(interaction, [userId, action, value], container) {
      const prefix = container.config.discord.prefix;
      const sections = getSections();
      const extra = container.permissions.isOwner(interaction.user.id) ? getOwnerCommands() : [];
      if (action === "g" || action === "p") {
        const page = Number(action === "g" && interaction.isStringSelectMenu() ? interaction.values[0] : value) || 0;
        if (interaction.user.id === userId) await interaction.update(helpCard(sections, prefix, userId, extra, page));
        else await interaction.reply(ephemeral(helpCard(sections, prefix, interaction.user.id, extra, page)));
        return;
      }
      if (!interaction.isStringSelectMenu()) return;
      const command = findCommand([...sections, ...extra], interaction.values[0] ?? "");
      if (!command) {
        await interaction.reply(ephemeral(errorNotice(`Esse comando não existe mais. Veja \`${prefix}ajuda\`.`)));
        return;
      }
      await interaction.reply(ephemeral(commandCard(command, prefix)));
    },
  });
}
