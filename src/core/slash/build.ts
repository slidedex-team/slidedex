import { InteractionContextType, PermissionFlagsBits, SlashCommandBuilder, type SlashCommandIntegerOption } from "discord.js";

/** Um comando de barra do SlideDex: só em servidor (o jogo não roda na DM). */
export function slashCommand(name: string, description: string): SlashCommandBuilder {
  return new SlashCommandBuilder().setName(name).setDescription(description).setContexts(InteractionContextType.Guild);
}

/** Comando de administração: no Discord só aparece para quem gerencia o servidor (o handler confere quem pode o quê). */
export function managerSlashCommand(name: string, description: string): SlashCommandBuilder {
  return slashCommand(name, description).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
}

/** A posição na equipe (1 a 6), com a equipe no autocompletar. */
export function partySlotOption(option: SlashCommandIntegerOption, required: boolean, name = "posicao", description = "Posição na equipe (1 a 6)"): SlashCommandIntegerOption {
  return option.setName(name).setDescription(description).setMinValue(1).setMaxValue(6).setAutocomplete(true).setRequired(required);
}
