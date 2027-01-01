import { ChannelType, type SlashCommandBooleanOption, type SlashCommandChannelOption, type SlashCommandStringOption, type SlashCommandUserOption } from "discord.js";
import { managerSlashCommand } from "../../core/slash/build.js";
import { argsOf, optionText, tokenize } from "../../core/slash/options.js";
import { defineSlash, type SlashOptions } from "../../core/slash/types.js";
import { ADMIN_TOPICS } from "../../modules/ops/adminHelp.js";
import { itemChoices, placeChoices, speciesChoices } from "../slashChoices.js";

const player = (option: SlashCommandUserOption) => option.setName("jogador").setDescription("O jogador").setRequired(true);
const place = (option: SlashCommandStringOption) => option.setName("lugar").setDescription("O lugar do jogo (os andares e as partes juntos)").setRequired(true).setAutocomplete(true).setMaxLength(60);
const time = (option: SlashCommandStringOption) => option.setName("tempo").setDescription("Por quanto tempo: 30m, 2h, 7d, 2sem (vazio: até tirar)").setMaxLength(8);
const why = (option: SlashCommandStringOption) => option.setName("motivo").setDescription("O motivo (aparece para quem tentar entrar)").setMaxLength(300);
const action = (option: SlashCommandStringOption, ...values: string[]) =>
  option
    .setName("acao")
    .setDescription("O que fazer")
    .setRequired(true)
    .addChoices(...values.map((value) => ({ name: value, value })));

const textChannel = (option: SlashCommandChannelOption, description: string) => option.setName("canal").setDescription(description).addChannelTypes(ChannelType.GuildText);
const off = (option: SlashCommandBooleanOption) => option.setName("desligar").setDescription("Desliga este canal");

const mention = (options: SlashOptions) => {
  const id = optionText(options, "jogador");
  return id ? ["<@" + id + ">"] : [];
};

/**
 * /adm: os mesmos subcomandos do .adm; "comando" leva qualquer outro do jeito que se digita depois de .adm. Aparece para
 * quem gerencia o servidor (o /adm canais é dele também); o resto o handler só deixa para o dono do bot.
 */
export const adminSlash = defineSlash({
  data: managerSlashCommand("adm", "Canais do servidor e comandos do dono do bot")
    .addSubcommandGroup((group) =>
      group
        .setName("canais")
        .setDescription("Canal de jogo, de aparições e de avisos do servidor")
        .addSubcommand((sub) => sub.setName("ver").setDescription("Mostra os canais escolhidos"))
        .addSubcommand((sub) =>
          sub
            .setName("jogo")
            .setDescription("Onde nascem os tópicos de jogo dos jogadores")
            .addChannelOption((option) => textChannel(option, "O canal (vazio: este canal)"))
            .addBooleanOption(off),
        )
        .addSubcommand((sub) =>
          sub
            .setName("aparicoes")
            .setDescription("Onde saem os avisos das aparições e das raids do servidor")
            .addChannelOption((option) => textChannel(option, "O canal (vazio: este canal)"))
            .addBooleanOption(off),
        )
        .addSubcommand((sub) =>
          sub
            .setName("avisos")
            .setDescription("Capturas raras e shiny, insígnias e campeões, em cartão agrupado")
            .addChannelOption((option) => textChannel(option, "O canal (vazio: este canal)"))
            .addBooleanOption(off),
        ),
    )
    .addSubcommandGroup((group) =>
      group
        .setName("moderacao")
        .setDescription("Banir jogadores, fechar lugares do jogo, destravar e o registro")
        .addSubcommand((sub) =>
          sub
            .setName("banir")
            .setDescription("A pessoa não usa mais o bot neste servidor")
            .addUserOption(player)
            .addStringOption((option) => option.setName("tempo").setDescription("Por quanto tempo: 30m, 2h, 7d, 2sem (vazio: até tirar)").setMaxLength(8))
            .addStringOption((option) => option.setName("motivo").setDescription("O motivo (aparece para a pessoa)").setMaxLength(300))
            .addBooleanOption((option) => option.setName("global").setDescription("Todos os servidores e o site (só o dono do bot)")),
        )
        .addSubcommand((sub) =>
          sub
            .setName("desbanir")
            .setDescription("Tira o ban")
            .addUserOption(player)
            .addBooleanOption((option) => option.setName("global").setDescription("O ban de todos os servidores (só o dono do bot)")),
        )
        .addSubcommand((sub) => sub.setName("banidos").setDescription("Quem está banido, até quando e por quê"))
        .addSubcommand((sub) => sub.setName("registro").setDescription("As últimas ações de moderação"))
        .addSubcommand((sub) =>
          sub
            .setName("fechar")
            .setDescription("Ninguém do servidor entra no lugar do jogo")
            .addStringOption(place)
            .addStringOption(time)
            .addStringOption(why)
            .addBooleanOption((option) => option.setName("global").setDescription("Todos os servidores (só o dono do bot)")),
        )
        .addSubcommand((sub) => sub.setName("abrir").setDescription("Abre de novo o lugar fechado").addStringOption(place).addBooleanOption((option) => option.setName("global").setDescription("O fechado em todos os servidores (só o dono do bot)")))
        .addSubcommand((sub) => sub.setName("barrar").setDescription("Só esse jogador não entra no lugar do jogo").addUserOption(player).addStringOption(place).addStringOption(time).addStringOption(why))
        .addSubcommand((sub) => sub.setName("liberar").setDescription("Tira a barreira do jogador nesse lugar").addUserOption(player).addStringOption(place))
        .addSubcommand((sub) => sub.setName("fechados").setDescription("Os lugares fechados e quem está barrado de onde"))
        .addSubcommand((sub) => sub.setName("destravar").setDescription("Leva quem ficou preso para o último Centro Pokémon").addUserOption(player)),
    )
    .addSubcommand((sub) =>
      sub
        .setName("ajuda")
        .setDescription("Todos os comandos, por assunto")
        .addStringOption((option) => option.setName("assunto").setDescription("O assunto").addChoices(...ADMIN_TOPICS.map((topic) => ({ name: topic.title, value: topic.id })))),
    )
    .addSubcommand((sub) => sub.setName("ver").setDescription("Mostra dinheiro, mochila e equipe de um jogador").addUserOption(player))
    .addSubcommand((sub) => sub.setName("curar").setDescription("Cura a equipe de um jogador").addUserOption(player))
    .addSubcommand((sub) =>
      sub
        .setName("item")
        .setDescription("Dá ou tira um item da mochila de um jogador")
        .addStringOption((option) => action(option, "dar", "tirar"))
        .addUserOption(player)
        .addStringOption((option) => option.setName("item").setDescription("O item").setRequired(true).setAutocomplete(true).setMaxLength(60))
        .addStringOption((option) => option.setName("quantidade").setDescription("Quantos (ou tudo, para tirar)").setMaxLength(5)),
    )
    .addSubcommand((sub) =>
      sub
        .setName("dinheiro")
        .setDescription("Dá, tira ou define o dinheiro de um jogador")
        .addStringOption((option) => action(option, "dar", "tirar", "definir"))
        .addUserOption(player)
        .addIntegerOption((option) => option.setName("valor").setDescription("O valor em ₽").setRequired(true).setMinValue(0)),
    )
    .addSubcommand((sub) =>
      sub
        .setName("pokemon")
        .setDescription("Dá um Pokémon a um jogador")
        .addUserOption(player)
        .addStringOption((option) => option.setName("especie").setDescription("A espécie").setRequired(true).setAutocomplete(true).setMaxLength(40))
        .addIntegerOption((option) => option.setName("nivel").setDescription("Nível (1 a 100, padrão 5)").setMinValue(1).setMaxValue(100))
        .addBooleanOption((option) => option.setName("shiny").setDescription("Shiny com certeza")),
    )
    .addSubcommand((sub) => sub.setName("memoria").setDescription("Quanto de RAM o bot está usando"))
    .addSubcommand((sub) => sub.setName("backup").setDescription("Faz um backup dos saves agora e manda na sua DM"))
    .addSubcommand((sub) =>
      sub
        .setName("erros")
        .setDescription("Este canal passa a receber os avisos e erros do bot")
        .addBooleanOption((option) => option.setName("desligar").setDescription("Para de mandar os erros para um canal")),
    )
    .addSubcommand((sub) =>
      sub
        .setName("comando")
        .setDescription("Outro comando do .adm, escrito como depois de .adm")
        .addStringOption((option) => option.setName("texto").setDescription("Ex.: canais").setRequired(true).setMaxLength(200))
        .addChannelOption((option) => option.setName("canal").setDescription("Um canal para o comando (vai no fim)")),
    ),
  args: (options) => {
    if (options.group === "moderacao") {
      const sub = options.subcommand ?? "banidos";
      const global = options.values.global === true ? ["global"] : [];
      if (sub === "banir") return ["banir", ...mention(options), ...argsOf(options, "tempo"), ...global, ...argsOf(options, "motivo")];
      if (sub === "desbanir") return ["desbanir", ...mention(options), ...global];
      if (sub === "fechar") return ["fechar", ...global, ...tokenize(optionText(options, "lugar") ?? ""), ...argsOf(options, "tempo", "motivo")];
      if (sub === "abrir") return ["abrir", ...global, ...tokenize(optionText(options, "lugar") ?? "")];
      if (sub === "barrar") return ["barrar", ...mention(options), ...tokenize(optionText(options, "lugar") ?? ""), ...argsOf(options, "tempo", "motivo")];
      if (sub === "liberar") return ["liberar", ...mention(options), ...tokenize(optionText(options, "lugar") ?? "")];
      if (sub === "destravar") return ["destravar", ...mention(options)];
      return [sub];
    }
    if (options.group === "canais") {
      if (options.subcommand === "ver" || !options.subcommand) return ["canais"];
      const channel = optionText(options, "canal");
      const where = options.values.desligar === true ? "off" : channel ? "<#" + channel + ">" : "aqui";
      return ["canais", options.subcommand, where, ...(where === "off" ? [] : argsOf(options, "minutos"))];
    }
    switch (options.subcommand) {
      case "ajuda":
        return ["ajuda", ...argsOf(options, "assunto")];
      case "ver":
      case "curar":
        return [options.subcommand, ...mention(options)];
      case "item":
        return ["item", ...argsOf(options, "acao"), ...mention(options), ...argsOf(options, "item", "quantidade")];
      case "dinheiro":
        return ["dinheiro", ...argsOf(options, "acao"), ...mention(options), ...argsOf(options, "valor")];
      case "pokemon":
        return ["pokemon", "dar", ...mention(options), ...argsOf(options, "especie", "nivel"), ...(options.values.shiny === true ? ["shiny"] : [])];
      case "erros":
        return ["erros", ...(options.values.desligar === true ? ["off"] : [])];
      case "comando": {
        const channel = optionText(options, "canal");
        return [...tokenize(optionText(options, "texto") ?? ""), ...(channel ? ["<#" + channel + ">"] : [])];
      }
      default:
        return options.subcommand ? [options.subcommand] : [];
    }
  },
  autocomplete: async (focus, { container }) => (focus.name === "lugar" ? placeChoices(focus.value) : focus.name === "item" ? itemChoices(container, focus.value) : speciesChoices(container, focus.value)),
});

/** /evento: a lista do Mystery Gift do dono do bot. */
export const eventSlash = defineSlash({
  data: managerSlashCommand("evento", "Mystery Gift: Wonder Cards e Wonder News para os jogadores"),
});
