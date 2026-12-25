import type { ButtonInteraction, ModalSubmitInteraction, StringSelectMenuInteraction, UserSelectMenuInteraction } from "discord.js";
import type { Container } from "../container.js";

/** Botões, selects de opções e o select de usuários (com quem trocar ou batalhar no Cable Club). */
export type ComponentInteraction = ButtonInteraction | StringSelectMenuInteraction | UserSelectMenuInteraction;

export interface ButtonHandler {
  prefix: string;
  execute(interaction: ComponentInteraction, args: string[], container: Container): Promise<void>;
  /** Envio de um modal aberto por este handler (mesmo prefixo no customId). */
  modal?(interaction: ModalSubmitInteraction, args: string[], container: Container): Promise<void>;
  /** false: tela em tempo real (minijogos) que se atualiza sozinha, sem a ampulheta nem o download da imagem a cada clique. */
  busy?: false;
  /** true: também atende quem ainda não está no teste fechado (o botão da waitlist). */
  anyone?: true;
}

export function defineButton(handler: ButtonHandler): ButtonHandler {
  return handler;
}

export function customId(prefix: string, ...args: (string | number)[]): string {
  return [prefix, ...args].join(":");
}
