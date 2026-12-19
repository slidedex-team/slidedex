import type { ChatInputCommandInteraction, Message } from "discord.js";
import type { Container } from "../container.js";
import type { SlashSpec } from "../slash/types.js";

export interface CommandContext {
  message: Message<true>;
  args: string[];
  prefix: string;
  container: Container;
  /** Veio de um comando de barra: o message é um adaptador e o reply responde à interação. */
  interaction?: ChatInputCommandInteraction;
}

export interface Command {
  name: string;
  description: string;
  aliases?: string[];
  usage?: string;
  /** O comando de barra equivalente (em pt-BR): as opções viram os mesmos args do comando com ponto. */
  slash?: SlashSpec;
  execute(context: CommandContext): Promise<void>;
}

export function defineCommand(command: Command): Command {
  return command;
}
