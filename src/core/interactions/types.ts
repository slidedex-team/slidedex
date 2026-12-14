import type { ButtonInteraction, ModalSubmitInteraction, StringSelectMenuInteraction } from "discord.js";
import type { Container } from "../container.js";

export type ComponentInteraction = ButtonInteraction | StringSelectMenuInteraction;

export interface ButtonHandler {
  prefix: string;
  execute(interaction: ComponentInteraction, args: string[], container: Container): Promise<void>;
  /** Envio de um modal aberto por este handler (mesmo prefixo no customId). */
  modal?(interaction: ModalSubmitInteraction, args: string[], container: Container): Promise<void>;
}

export function defineButton(handler: ButtonHandler): ButtonHandler {
  return handler;
}

export function customId(prefix: string, ...args: (string | number)[]): string {
  return [prefix, ...args].join(":");
}
