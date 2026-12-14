import type { Command } from "./types.js";

export class CommandRegistry {
  private readonly commands = new Map<string, Command>();
  private readonly lookup = new Map<string, Command>();

  constructor(commands: Command[]) {
    for (const command of commands) this.register(command);
  }

  register(command: Command): void {
    if (this.commands.has(command.name)) throw new Error(`Comando duplicado: ${command.name}`);
    this.commands.set(command.name, command);
    for (const alias of [command.name, ...(command.aliases ?? [])]) {
      const key = alias.toLowerCase();
      const existing = this.lookup.get(key);
      if (existing) throw new Error(`Alias "${alias}" usado por ${existing.name} e ${command.name}`);
      this.lookup.set(key, command);
    }
  }

  all(): Command[] {
    return [...this.commands.values()];
  }

  resolve(nameOrAlias: string): Command | undefined {
    return this.lookup.get(nameOrAlias.toLowerCase());
  }
}
