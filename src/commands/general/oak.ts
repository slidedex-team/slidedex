import { defineCommand, type Command } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { argsOf } from "../../core/slash/options.js";
import { defineSlash } from "../../core/slash/types.js";
import { buildKnowledge, type KnowledgeBase, type KnowledgeEntry } from "../../modules/oak/knowledge.js";
import { OAK_LIMITS, OakLimits, roomLimitStore } from "../../modules/oak/limits.js";
import { askOak, oakDisabled, oakKey } from "../../modules/oak/oak.js";
import { botHelpEntries, storyEntries } from "../../modules/oak/sources.js";
import { MAX_QUESTION } from "../../modules/oak/guard.js";
import { notice } from "../../modules/ui/v2.js";

/** A fala do Professor Oak: o desenho dele no mapa, o nome e o texto em citação. */
export function oakMessage(emoji: string, text: string): string {
  return (emoji ? emoji + " " : "") + "**Prof. Oak**\n" + text.split("\n").map((line) => "> " + line).join("\n");
}

export interface OakCommandOptions {
  /** Os comandos do bot (para a base de conhecimento e para conferir os comandos da resposta). */
  commands: () => Command[];
  /** Textos a mais para a base (o que tem dentro do .jogar). */
  extra?: () => KnowledgeEntry[];
  fetch?: typeof fetch;
  /** Sem isso, os limites ficam no banco (container.rooms) ou, sem banco, na memória. */
  limits?: OakLimits;
  env?: NodeJS.ProcessEnv;
}

/**
 * O .oak: o Professor Oak responde dúvidas sobre como jogar o SlideDex, com a IA presa aos documentos do jogo. Tudo o
 * que foge disso recebe uma recusa fixa dele.
 */
export function createOakCommand(options: OakCommandOptions): Command {
  let limits = options.limits;
  let knowledge: KnowledgeBase | undefined;
  let known: Set<string> | undefined;
  return defineCommand({
    name: "oak",
    description: "Pergunte ao Professor Oak como jogar o SlideDex: comandos, viagem, batalhas, a história. Ex.: `.oak como pego a bicicleta?`",
    aliases: ["professor", "perguntar"],
    usage: "<pergunta>",
    slash: defineSlash({
      data: slashCommand("oak", "Pergunte ao Professor Oak como jogar o SlideDex").addStringOption((option) =>
        option.setName("pergunta").setDescription("A sua dúvida sobre o jogo").setRequired(true).setMaxLength(MAX_QUESTION),
      ),
      args: (slashOptions) => argsOf(slashOptions, "pergunta"),
      defer: true,
    }),
    async execute({ message, args, prefix, container, interaction }) {
      const key = oakKey(options.env);
      // os limites ficam no banco (rooms) quando o bot tem um; uma instância só, criada na primeira pergunta
      limits ??= new OakLimits(OAK_LIMITS, ...(container.rooms ? [roomLimitStore(container.rooms)] : []));
      const disabled = key ? await oakDisabled(container, message.guildId) : false;
      if (key && !interaction) void (message.channel as { sendTyping?: () => Promise<unknown> } | null)?.sendTyping?.()?.catch(() => undefined);
      const siteHost = (() => {
        try {
          return new URL(container.config.site?.url ?? "").hostname;
        } catch {
          return undefined;
        }
      })();
      const reply = await askOak(
        {
          knowledge: () => (knowledge ??= buildKnowledge({ commands: options.commands(), extra: [...botHelpEntries(), ...storyEntries(), ...(options.extra?.() ?? [])] })),
          knownCommands: () => (known ??= new Set(options.commands().flatMap((command) => [command.name, ...(command.aliases ?? []), ...(command.slash ? [command.slash.data.name] : [])].map((name) => name.toLowerCase())))),
          limits,
          key,
          prefix,
          logger: container.logger,
          ...(options.fetch ? { fetch: options.fetch } : {}),
          ...(siteHost ? { siteHosts: [siteHost] } : {}),
        },
        { userId: message.author.id, guildId: message.guildId, question: args.join(" "), disabled },
      );
      await message.reply(notice(oakMessage(container.emojis.ui("npc_prof_oak", "👴"), reply.text)));
    },
  });
}
