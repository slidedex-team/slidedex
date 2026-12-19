import { PermissionFlagsBits, PermissionsBitField, Routes, type RESTPostAPIChatInputApplicationCommandsJSONBody } from "discord.js";
import type { Command } from "../commands/types.js";
import type { Logger } from "../logger.js";

export type SlashJSON = RESTPostAPIChatInputApplicationCommandsJSONBody;

/**
 * Os comandos de barra estão desligados por enquanto (decisão do dono: ficar só nos comandos com ponto até analisar com
 * calma). Desligados, o bot tira do Discord os que já tinha registrado; o código continua aqui para quando voltarem.
 */
export const SLASH_ENABLED = false;

/** Permissões que o bot pede no convite: ver canais, mandar mensagem (também em tópico), criar e gerenciar tópico público, anexar, links, reagir, emojis externos, ler histórico e gerenciar mensagens. */
export const INVITE_PERMISSIONS = new PermissionsBitField([
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.SendMessagesInThreads,
  PermissionFlagsBits.CreatePublicThreads,
  PermissionFlagsBits.ManageThreads,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AddReactions,
  PermissionFlagsBits.UseExternalEmojis,
  PermissionFlagsBits.ManageMessages,
]).bitfield.toString();

export function inviteUrl(clientId: string): string {
  return "https://discord.com/oauth2/authorize?client_id=" + clientId + "&scope=bot+applications.commands&permissions=" + INVITE_PERMISSIONS;
}

/** Os comandos de barra de todos os comandos que têm um. */
export function slashPayload(commands: Command[]): SlashJSON[] {
  return commands.flatMap((command) => (command.slash ? [command.slash.data.toJSON()] : []));
}

type RawOption = {
  type: number;
  name: string;
  description?: string;
  required?: boolean;
  autocomplete?: boolean;
  choices?: { name: string; value: string | number }[];
  min_value?: number;
  max_value?: number;
  min_length?: number;
  max_length?: number;
  channel_types?: number[];
  options?: RawOption[];
};

type RawCommand = {
  name: string;
  description?: string;
  type?: number;
  options?: RawOption[];
  default_member_permissions?: string | null;
  nsfw?: boolean;
  contexts?: number[] | null;
  integration_types?: number[] | null;
};

function normalizeOption(option: RawOption): unknown {
  return {
    type: option.type,
    name: option.name,
    description: option.description ?? "",
    required: Boolean(option.required),
    autocomplete: Boolean(option.autocomplete),
    choices: (option.choices ?? []).map((choice) => ({ name: choice.name, value: choice.value })),
    min_value: option.min_value ?? null,
    max_value: option.max_value ?? null,
    min_length: option.min_length ?? null,
    max_length: option.max_length ?? null,
    channel_types: [...(option.channel_types ?? [])].sort((a, b) => a - b),
    options: (option.options ?? []).map(normalizeOption),
  };
}

/**
 * Só o que nós mandamos, com os padrões do Discord preenchidos: o que volta da API (com id, versão…) compara igual. Os
 * contextos ficam de fora (no servidor o Discord pode devolver sem eles), para não reenviar a cada reinício.
 */
export function normalizeCommand(command: RawCommand): unknown {
  return {
    name: command.name,
    description: command.description ?? "",
    type: command.type ?? 1,
    default_member_permissions: command.default_member_permissions ?? null,
    nsfw: Boolean(command.nsfw),
    options: (command.options ?? []).map(normalizeOption),
  };
}

/** Os comandos registrados já são estes? (a ordem não importa) */
export function sameCommands(local: readonly RawCommand[], remote: readonly RawCommand[]): boolean {
  const key = (list: readonly RawCommand[]) => JSON.stringify([...list].sort((a, b) => a.name.localeCompare(b.name)).map(normalizeCommand));
  return key(local) === key(remote);
}

/** O pedaço do REST do discord.js usado aqui (os testes passam um falso). */
export interface SlashRest {
  get(route: `/${string}`): Promise<unknown>;
  put(route: `/${string}`, options: { body: unknown }): Promise<unknown>;
}

export interface SlashRegistration {
  scope: "guild" | "global";
  changed: boolean;
  count: number;
  /** Comandos globais antigos (de antes do DISCORD_GUILD_ID) apagados para não aparecerem dobrados. */
  clearedGlobal: boolean;
}

/**
 * Registra os comandos de barra: no servidor do DISCORD_GUILD_ID (aparecem na hora) ou, sem ele, globais (podem
 * levar alguns minutos na primeira vez). Só manda de novo se o que está no Discord for diferente (o Discord limita
 * quantas vezes por dia dá para criar comandos).
 */
export async function registerSlashCommands(rest: SlashRest, options: { clientId: string; guildId: string | undefined; commands: SlashJSON[] }): Promise<SlashRegistration> {
  const { clientId, guildId, commands } = options;
  const route = guildId ? Routes.applicationGuildCommands(clientId, guildId) : Routes.applicationCommands(clientId);
  const remote = ((await rest.get(route)) ?? []) as RawCommand[];
  const changed = !sameCommands(commands as RawCommand[], remote);
  if (changed) await rest.put(route, { body: commands });
  let clearedGlobal = false;
  if (guildId) {
    const names = new Set(commands.map((command) => command.name));
    const global = ((await rest.get(Routes.applicationCommands(clientId))) ?? []) as RawCommand[];
    if (global.some((command) => names.has(command.name))) {
      await rest.put(Routes.applicationCommands(clientId), { body: global.filter((command) => !names.has(command.name)) });
      clearedGlobal = true;
    }
  }
  return { scope: guildId ? "guild" : "global", changed, count: commands.length, clearedGlobal };
}

/**
 * Tira do Discord os comandos de barra já registrados (globais e nos servidores indicados). Só manda o pedido onde ainda
 * há algum, então ligar o bot de novo não gasta o limite do Discord.
 */
export async function clearSlashCommands(rest: SlashRest, options: { clientId: string; guildIds: string[] }): Promise<number> {
  let removed = 0;
  const routes = [Routes.applicationCommands(options.clientId), ...options.guildIds.map((guildId) => Routes.applicationGuildCommands(options.clientId, guildId))];
  for (const route of routes) {
    const remote = ((await rest.get(route)) ?? []) as RawCommand[];
    if (!remote.length) continue;
    await rest.put(route, { body: [] });
    removed += remote.length;
  }
  return removed;
}

export async function clearSlashOnReady(rest: SlashRest, options: { clientId: string; guildIds: string[]; logger: Logger }): Promise<number | undefined> {
  try {
    const removed = await clearSlashCommands(rest, options);
    if (removed) options.logger.info(`Comandos de barra desligados: ${removed} tirado(s) do Discord.`);
    return removed;
  } catch (error) {
    if (discordCode(error) !== 50001) options.logger.warn("Não consegui tirar os comandos de barra do Discord", error);
    return undefined;
  }
}

/** Código do erro do Discord (50001 = sem acesso: o bot entrou sem o escopo applications.commands). */
function discordCode(error: unknown): number | undefined {
  const code = (error as { code?: unknown } | undefined)?.code;
  return typeof code === "number" ? code : undefined;
}

export async function registerSlashOnReady(rest: SlashRest, options: { clientId: string; guildId: string | undefined; commands: Command[]; logger: Logger; otherGuilds?: number }): Promise<SlashRegistration | undefined> {
  const { logger } = options;
  try {
    const result = await registerSlashCommands(rest, { clientId: options.clientId, guildId: options.guildId, commands: slashPayload(options.commands) });
    const where = result.scope === "guild" ? "no servidor " + options.guildId : "globais";
    logger.info(`Comandos de barra ${where}: ${result.count} ${result.changed ? "registrado(s) agora" : "já estavam em dia"}${result.clearedGlobal ? " (os globais repetidos saíram)" : ""}.`);
    if (result.scope === "guild" && options.otherGuilds) logger.warn(`O bot está em mais ${options.otherGuilds} servidor(es) sem os comandos de barra (só o DISCORD_GUILD_ID recebe); lá continuam os comandos com ponto.`);
    return result;
  } catch (error) {
    if (discordCode(error) === 50001) logger.warn("Sem acesso para registrar os comandos de barra: convide o bot de novo com o escopo applications.commands: " + inviteUrl(options.clientId));
    else logger.warn("Não consegui registrar os comandos de barra", error);
    return undefined;
  }
}
