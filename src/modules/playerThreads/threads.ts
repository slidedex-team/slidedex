import { ChannelType, MessageFlags, PermissionFlagsBits, ThreadAutoArchiveDuration, type Client, type Guild, type TextChannel, type ThreadChannel } from "discord.js";
import type { Container } from "../../core/container.js";

/**
 * O tópico de jogo de cada jogador: "Jogo de <username do Discord>", público, dentro do canal de jogo do servidor (ou do canal onde o
 * .jogar foi usado, se o servidor não escolheu um). A tela, as batalhas, a loja, o PC e os avisos do jogador ficam lá, e o
 * canal principal fica para a conversa. O Discord arquiva sozinho depois de um dia parado; o próximo .jogar desarquiva.
 */

/** Os comandos que jogam (abrem tela, batalha, equipe, mochila): fora do canal de jogo, a resposta é "Jogue em #canal". */
export const GAME_COMMANDS = new Set(["jogar", "viagem", "batalha", "equipe", "mochila", "pokedex", "relogio", "cadastro", "estado"]);

const TITLE = "Jogo de ";

/** O nome do tópico: o username da pessoa no Discord (até 100 letras). */
export function threadName(username: string): string {
  return (TITLE + (username.trim() || "Treinador")).slice(0, 100);
}

/** O que o módulo precisa saber de um canal (o do comando ou o do clique). */
export interface ChannelLike {
  id: string;
  parentId?: string | null;
  isThread?: () => boolean;
}

const threadOf = (channel: ChannelLike | null | undefined): boolean => Boolean(channel?.isThread?.());

/** O canal de jogo escolhido no servidor (null: nenhum; o .jogar abre o tópico onde foi usado). */
export async function gameChannelId(container: Container, guildId: string | null | undefined): Promise<string | null> {
  if (!guildId || !container.guildSettings) return null;
  return (await container.guildSettings.get(guildId).catch(() => undefined))?.gameChannelId ?? null;
}

/** Está no canal de jogo (ou num tópico dele)? */
export function inGameChannel(gameId: string, channel: ChannelLike): boolean {
  return channel.id === gameId || (threadOf(channel) && channel.parentId === gameId);
}

/** Os comandos de dono e de moderação: valem em qualquer canal, e cada um confere quem usou. */
const STAFF_COMMANDS = new Set(["adm", "teaser", "evento"]);

/**
 * Comando fora do canal de jogo: devolve o canal onde jogar (undefined: pode usar aqui). No servidor oficial vale para
 * todo comando de quem joga; nos outros, só para os de jogo, e o .jogar leva o jogador para o tópico de qualquer canal.
 */
export async function playElsewhere(container: Container, command: string, guildId: string | null | undefined, channel: ChannelLike): Promise<string | undefined> {
  if (STAFF_COMMANDS.has(command)) return undefined;
  const { discord, replyChannelIds = [] } = container.config;
  if (guildId && guildId === discord.guildId) {
    const gameId = await gameChannelId(container, guildId);
    return gameId && ![gameId, ...replyChannelIds].some((id) => inGameChannel(id, channel)) ? gameId : undefined;
  }
  if (!GAME_COMMANDS.has(command) || command === "jogar") return undefined;
  const gameId = await gameChannelId(container, guildId);
  if (!gameId || inGameChannel(gameId, channel)) return undefined;
  return gameId;
}

/** O canal onde o tópico nasce: o canal de jogo, senão o canal do comando (ou o pai dele, se o comando veio de um tópico). */
async function parentChannel(container: Container, guild: Guild, here: ChannelLike | null | undefined): Promise<{ channel: TextChannel; configured: boolean } | undefined> {
  const configured = await gameChannelId(container, guild.id);
  const id = configured ?? (here ? (threadOf(here) ? here.parentId : here.id) : undefined);
  if (!id) return undefined;
  const channel = guild.channels.cache.get(id) ?? (await guild.channels.fetch(id).catch(() => null));
  return channel?.type === ChannelType.GuildText ? { channel, configured: Boolean(configured) } : undefined;
}

async function addPlayer(thread: ThreadChannel, userId: string): Promise<void> {
  if (thread.members.cache.has(userId)) return;
  await thread.members.add(userId).catch(() => undefined);
}

/** O tópico guardado, se ainda dá para usar (desarquiva; trancado ou apagado não volta). */
async function reuse(client: Client, threadId: string): Promise<ThreadChannel | undefined> {
  const thread = await client.channels.fetch(threadId).catch(() => null);
  if (!thread?.isThread() || thread.locked) return undefined;
  if (thread.archived && !(await thread.setArchived(false, "Jogo aberto de novo").then(() => true, () => false))) return undefined;
  return thread;
}

/** O tópico de antes, criado com o nome de exibição, ganha o username (um nome posto pela moderação fica). */
async function rename(thread: ThreadChannel, username: string): Promise<void> {
  const name = threadName(username);
  if (thread.name === name || !thread.name.startsWith(TITLE)) return;
  await thread.setName(name, "O tópico usa o username do Discord").catch(() => undefined);
}

export interface PlayerThread {
  thread: ThreadChannel;
  /** O tópico acabou de ser criado (o Discord já mostra "fulano iniciou um tópico" no canal). */
  created: boolean;
  /** O servidor escolheu o canal de jogo (senão, o tópico nasceu no canal do comando). */
  configured: boolean;
}

/**
 * Abre ou reaproveita o tópico do jogador no servidor: se ele foi apagado, trancado ou o canal de jogo mudou, cria outro;
 * se foi arquivado, desarquiva. O tópico nasce sem mensagem-semente e o jogador é adicionado. undefined: não deu (sem
 * permissão, canal que não aceita tópico); quem chama responde onde está.
 */
export async function ensurePlayerThread(container: Container, guild: Guild, user: { id: string; username: string }, here?: ChannelLike | null): Promise<PlayerThread | undefined> {
  const repo = container.playerThreads;
  if (!repo) return undefined;
  const parent = await parentChannel(container, guild, here);
  if (!parent) return undefined;
  const saved = await repo.get(guild.id, user.id).catch(() => undefined);
  if (saved && saved.parentId === parent.channel.id) {
    const thread = await reuse(guild.client, saved.threadId);
    if (thread) {
      await rename(thread, user.username);
      await addPlayer(thread, user.id);
      return { thread, created: false, configured: parent.configured };
    }
  }
  const thread = await parent.channel.threads
    .create({ name: threadName(user.username), type: ChannelType.PublicThread, autoArchiveDuration: ThreadAutoArchiveDuration.OneDay, reason: "Tópico de jogo do SlideDex" })
    .catch((error: unknown) => {
      container.logger?.warn("Não consegui criar o tópico de jogo em " + parent.channel.id, error);
      return undefined;
    });
  if (!thread) return undefined;
  await repo.set(guild.id, user.id, thread.id, parent.channel.id);
  await addPlayer(thread, user.id);
  return { thread, created: true, configured: parent.configured };
}

/**
 * Onde os avisos do jogador vão (as paradas da viagem, o cabo do Cable Club): o tópico dele no servidor (desarquivado; se
 * não houver mais, um novo no canal de jogo). undefined: o servidor não tem como (quem chama usa o canal de antes).
 */
export async function playerThread(client: Client, container: Container, guildId: string | null | undefined, userId: string): Promise<ThreadChannel | undefined> {
  const repo = container.playerThreads;
  if (!guildId || !repo) return undefined;
  const saved = await repo.get(guildId, userId).catch(() => undefined);
  const thread = saved ? await reuse(client, saved.threadId) : undefined;
  if (thread) return thread;
  const guild = client.guilds.cache.get(guildId);
  if (!guild || !(await gameChannelId(container, guildId))) return undefined;
  const member = guild.members.cache.get(userId) ?? (await guild.members.fetch(userId).catch(() => undefined));
  if (!member) return undefined;
  return (await ensurePlayerThread(container, guild, { id: userId, username: member.user.username }))?.thread;
}

/** Duas pessoas no mesmo lance (batalha, troca, Cable Club, Union Room): o outro entra no tópico de quem chamou. */
export async function bringToThread(channel: unknown, userIds: string[]): Promise<void> {
  const thread = channel as Partial<ThreadChannel> | null | undefined;
  if (!thread?.isThread?.() || !thread.members) return;
  for (const userId of userIds) if (!thread.members.cache.has(userId)) await thread.members.add(userId).catch(() => undefined);
}

/** O mínimo para responder a um comando com ponto e apagar depois (a mensagem do comando e a resposta). */
export interface PointableMessage {
  reply(options: { content: string; allowedMentions: { parse: [] }; flags: MessageFlags.SuppressNotifications }): Promise<{ delete(): Promise<unknown> }>;
  delete(): Promise<unknown>;
  channel: unknown;
  guild?: { members: { me: unknown } } | null;
}

/** O bot pode apagar a mensagem dos outros neste canal (Gerenciar mensagens). */
function canManage(message: PointableMessage): boolean {
  const channel = message.channel as { permissionsFor?: (member: unknown) => { has(flag: bigint): boolean } | null } | null;
  const me = message.guild?.members.me;
  return Boolean(me && channel?.permissionsFor?.(me)?.has(PermissionFlagsBits.ManageMessages));
}

/** Quanto tempo a resposta discreta ("Jogue em #canal", "Seu jogo está em…") fica antes de sumir. */
export const POINTER_MS = 10_000;

/**
 * A resposta discreta no canal: some depois de alguns segundos, junto com o comando de quem mandou (se o bot puder
 * apagar mensagens ali).
 */
export async function pointTo(message: PointableMessage, content: string, ms = POINTER_MS): Promise<void> {
  const sent = await message.reply({ content, allowedMentions: { parse: [] }, flags: MessageFlags.SuppressNotifications }).catch(() => undefined);
  const manage = canManage(message);
  const timer = setTimeout(() => {
    void sent?.delete().catch(() => undefined);
    if (manage) void message.delete().catch(() => undefined);
  }, ms);
  timer.unref?.();
}

