import { Client, GatewayIntentBits, Partials } from "discord.js";
import type { CommandRegistry } from "./commands/CommandRegistry.js";
import type { Container } from "./container.js";
import type { ButtonHandler } from "./interactions/types.js";

export class SlideDexClient extends Client {
  readonly buttons: Map<string, ButtonHandler>;

  constructor(
    readonly container: Container,
    readonly commands: CommandRegistry,
    buttons: ButtonHandler[] = [],
  ) {
    super({
      intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
      partials: [Partials.Channel],
      allowedMentions: { parse: [], repliedUser: false },
    });
    this.buttons = new Map(buttons.map((button) => [button.prefix, button]));
  }
}
