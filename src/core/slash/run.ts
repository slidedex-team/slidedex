import { MessageFlags, type ApplicationCommandOptionChoiceData, type AutocompleteInteraction, type ChatInputCommandInteraction } from "discord.js";
import { accessBlock } from "../../modules/access/access.js";
import { commandGate } from "../commands/gate.js";
import type { Command } from "../commands/types.js";
import type { SlideDexClient } from "../SlideDexClient.js";
import { errorNotice } from "../../modules/ui/v2.js";
import { AUTO_ACK_MS } from "../interactions/autoAck.js";
import { readOptions } from "./options.js";
import { personal, SlashResponder, slashMessage } from "./responder.js";
import type { SlashAutocompleteContext, SlashFocus, SlashVisibility } from "./types.js";

/** O Discord dá 3 s para responder o autocompletar; depois disso a lista some sozinha. */
export const AUTOCOMPLETE_MS = 2_500;

export function slashVisibility(command: Command, interaction: ChatInputCommandInteraction): SlashVisibility {
  const visibility = command.slash?.visibility ?? "personal";
  return typeof visibility === "function" ? visibility(interaction) : visibility;
}

/** O comando de barra roda o mesmo handler do comando com ponto, com as opções virando args. */
export async function runSlashCommand(client: SlideDexClient, interaction: ChatInputCommandInteraction): Promise<void> {
  const command = client.commands.resolveSlash(interaction.commandName);
  const { container } = client;
  const { logger } = container;
  if (!command?.slash) {
    await interaction.reply({ content: "Esse comando não existe mais.", flags: MessageFlags.Ephemeral }).catch(() => undefined);
    return;
  }
  const started = Date.now();
  // o limite de ritmo e o canal de jogo, como no comando com ponto (aqui o aviso é só para quem usou)
  const gate = await commandGate(container, { userId: interaction.user.id, command: command.name, guildId: interaction.guildId, channel: interaction.channel ?? { id: interaction.channelId } }, started);
  if (!gate.ok) {
    await interaction.reply({ content: gate.text, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } }).catch(() => undefined);
    return;
  }
  void container.trainers.touch(interaction.user.id, started).catch(() => undefined);
  const responder = new SlashResponder(interaction, slashVisibility(command, interaction));
  if (command.slash.defer) void responder.defer();
  else responder.autoDefer(AUTO_ACK_MS, () => logger.warn(`/${interaction.commandName} demorou mais de 2 s para responder; resposta reservada automaticamente`));
  const { prefix } = container.config.discord;
  try {
    const args = command.slash.args?.(readOptions(interaction.options.data)) ?? [];
    const message = await slashMessage(interaction, responder, args, prefix, command.name);
    await command.execute({ message, args, prefix, container, interaction });
  } catch (error) {
    logger.error(`Erro em /${interaction.commandName}`, error);
    await responder.send(personal(errorNotice("Algo deu errado ao executar esse comando."))).catch(() => undefined);
  } finally {
    await responder.finish().catch(() => undefined);
    const elapsed = Date.now() - started;
    if (elapsed > 3_000) logger.info(`/${interaction.commandName} levou ${elapsed} ms`);
  }
}

/** Corta o que o Discord recusaria: até 25 opções, nome de 1 a 100 letras e valor de texto até 100. */
export function cleanChoices(choices: ApplicationCommandOptionChoiceData[]): ApplicationCommandOptionChoiceData[] {
  return choices
    .filter((choice) => choice.name.trim() && (typeof choice.value !== "string" || choice.value.length <= 100))
    .slice(0, 25)
    .map((choice) => ({ ...choice, name: choice.name.length > 100 ? choice.name.slice(0, 99) + "…" : choice.name }));
}

/** As opções do autocompletar de um campo; sem resposta em AUTOCOMPLETE_MS, lista vazia. */
export async function autocompleteChoices(command: Command | undefined, focus: SlashFocus, context: SlashAutocompleteContext, timeoutMs = AUTOCOMPLETE_MS): Promise<ApplicationCommandOptionChoiceData[]> {
  const source = command?.slash?.autocomplete;
  if (!source) return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ApplicationCommandOptionChoiceData[]>((resolve) => {
    timer = setTimeout(() => resolve([]), timeoutMs);
    timer.unref?.();
  });
  try {
    return cleanChoices(await Promise.race([source(focus, context).catch(() => []), timeout]));
  } finally {
    clearTimeout(timer);
  }
}

export async function runAutocomplete(client: SlideDexClient, interaction: AutocompleteInteraction): Promise<void> {
  if (await accessBlock(client.container, interaction.user.id)) return void (await interaction.respond([]).catch(() => undefined));
  const command = client.commands.resolveSlash(interaction.commandName);
  const focused = interaction.options.getFocused(true);
  const options = readOptions(interaction.options.data);
  const focus: SlashFocus = { name: focused.name, value: String(focused.value ?? ""), subcommand: options.subcommand, options };
  const choices = await autocompleteChoices(command, focus, { userId: interaction.user.id, guild: interaction.guild, container: client.container });
  await interaction.respond(choices).catch((error: unknown) => client.container.logger.debug(`Autocompletar de /${interaction.commandName} falhou`, error));
}
