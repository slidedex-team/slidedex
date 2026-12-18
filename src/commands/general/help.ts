import { ContainerBuilder } from "discord.js";
import { defineCommand, type Command } from "../../core/commands/types.js";
import { customId, defineButton, type ButtonHandler } from "../../core/interactions/types.js";
import { row, selectMenu } from "../../modules/ui/picker.js";
import { COLORS, errorNotice, ephemeral, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";

export interface CommandSection {
  title: string;
  commands: Command[];
}

const HELP_PREFIX = "cmds";

/** O que fica dentro do .jogar (sem comando próprio): os menus e os lugares do jogo. */
const IN_GAME = [
  "📋 **Menu:** Pokémon, Mochila, Pokédex, cartão, ⚙️ Opções (estilo e cena de batalha) e ❓ Ajuda do jogo, que abre no assunto da tela em que você está.",
  "🎁 **Mystery Gift:** depois da Pokédex, os Wonder Cards e as Wonder News do servidor. O prêmio sai com o entregador no 2º andar do Centro Pokémon.",
  "🏥 **2º andar do Centro Pokémon:** Trade Center (troca), Colosseum (batalha Simples, Dupla ou Multi) e Union Room, com bate-papo e o cartão dos outros jogadores.",
  "👥 **Outro jogador perto no mapa:** fale com ele para batalhar, trocar ou ver o cartão ali mesmo.",
  "✉️ **Cartas:** dê uma carta a um Pokémon para escrever uma mensagem. As tiradas vão para a caixa de correio do PC.",
  "🗺️ **Town Map:** use o item na mochila para ver o mapa da região.",
];

/** Um comando por extenso: como usar, o que faz e os atalhos. */
export function commandCard(command: Command, prefix: string): V2Payload {
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(
      text(
        `## \`${prefix}${command.name}${command.usage ? ` ${command.usage}` : ""}\``,
        command.description,
        command.aliases?.length ? `-# Atalhos: ${command.aliases.map((alias) => `\`${prefix}${alias}\``).join(", ")}` : null,
      ),
    );
  return v2(card);
}

/** A lista de todos os comandos, o que dá para fazer dentro do .jogar e um select para abrir um comando. */
export function helpCard(sections: CommandSection[], prefix: string, userId: string, extra: CommandSection[] = []): V2Payload {
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(text("## SlideDex • Ajuda", `Comece com \`${prefix}cadastro\` e depois \`${prefix}jogar\`. No jogo, tudo é feito pelos botões e menus embaixo da imagem.`));
  for (const section of [...sections, ...extra]) {
    const lines = section.commands.map((command) => `\`${prefix}${command.name}\` · ${command.description}`);
    card.addSeparatorComponents(separator()).addTextDisplayComponents(text(`### ${section.title}`, ...lines));
  }
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text(`### Dentro do \`${prefix}jogar\``, ...IN_GAME.map((line) => "- " + line)));
  const commands = [...sections, ...extra].flatMap((section) => section.commands);
  card.addActionRowComponents(
    row(
      selectMenu(
        customId(HELP_PREFIX, userId),
        "Ver como usar um comando…",
        commands.map((command) => ({ label: prefix + command.name + (command.usage ? " " + command.usage : ""), value: command.name, description: command.description })),
      ),
    ),
  );
  card.addTextDisplayComponents(text(`-# Também dá para escrever \`${prefix}ajuda <comando>\`.`));
  return v2(card);
}

export function createHelpCommand(getSections: () => CommandSection[], getOwnerCommands: () => Command[] = () => []): Command {
  return defineCommand({
    name: "ajuda",
    description: "Lista os comandos e o que dá para fazer no jogo, ou explica um: `ajuda <comando>`.",
    aliases: ["help", "comandos"],
    usage: "[comando]",
    async execute({ message, args, prefix, container }) {
      const sections = getSections();
      const owner = container.permissions.isOwner(message.author.id);
      const extra = owner && getOwnerCommands().length ? [{ title: "Dono do bot", commands: getOwnerCommands() }] : [];
      const query = args[0]?.toLowerCase().replace(prefix, "");
      if (query) {
        const command = [...sections, ...extra].flatMap((section) => section.commands).find((c) => c.name === query || c.aliases?.includes(query));
        if (!command) {
          await message.reply(errorNotice(`Não conheço o comando **${query}**. Veja \`${prefix}ajuda\`.`));
          return;
        }
        await message.reply(commandCard(command, prefix));
        return;
      }
      await message.reply(helpCard(sections, prefix, message.author.id, extra));
    },
  });
}

/** O select da ajuda: mostra o comando escolhido só para quem clicou. */
export function createHelpButton(getSections: () => CommandSection[], getOwnerCommands: () => Command[] = () => []): ButtonHandler {
  return defineButton({
    prefix: HELP_PREFIX,
    async execute(interaction, _args, container) {
      if (!interaction.isStringSelectMenu()) return;
      const prefix = container.config.discord.prefix;
      const owner = container.permissions.isOwner(interaction.user.id) ? getOwnerCommands() : [];
      const command = [...getSections().flatMap((section) => section.commands), ...owner].find((c) => c.name === interaction.values[0]);
      if (!command) {
        await interaction.reply(ephemeral(errorNotice(`Esse comando não existe mais. Veja \`${prefix}ajuda\`.`)));
        return;
      }
      await interaction.reply(ephemeral(commandCard(command, prefix)));
    },
  });
}
