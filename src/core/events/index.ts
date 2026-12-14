import type { SlideDexClient } from "../SlideDexClient.js";
import interactionCreate from "./interactionCreate.js";
import messageCreate from "./messageCreate.js";
import ready from "./ready.js";
import type { EventHandler } from "./types.js";

const handlers = [ready, messageCreate, interactionCreate] as EventHandler[];

export function registerEvents(client: SlideDexClient): void {
  for (const handler of handlers) {
    const listener = (...args: unknown[]) => {
      Promise.resolve((handler.execute as (...a: unknown[]) => unknown)(client, ...args)).catch((error) =>
        client.container.logger.error(`Erro no evento ${handler.event}`, error),
      );
    };
    if (handler.once) client.once(handler.event, listener);
    else client.on(handler.event, listener);
  }
}
