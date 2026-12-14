import type { Message } from "discord.js";
import type { Container } from "../container.js";

export interface CommandContext {
  message: Message<true>;
  args: string[];
  prefix: string;
  container: Container;
}

export interface Command {
  name: string;
  description: string;
  aliases?: string[];
  usage?: string;
  execute(context: CommandContext): Promise<void>;
}

export function defineCommand(command: Command): Command {
  return command;
}
