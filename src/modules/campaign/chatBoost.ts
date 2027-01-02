/**
 * A conversa no chat move o jogo (a viagem, os ovos, a amizade, a sequência, o ranking da semana e a Hora do Rush):
 * cada mensagem de verdade conta, e conversar com alguém (responder ou mencionar outra
 * pessoa) vale o dobro. Para não virar flood: mensagem curta, repetida ou logo depois da anterior não conta.
 */

/** Quanto uma mensagem adianta (a viagem anda na velocidade de andar: 15 s são umas 40 passadas correndo numa rota). */
export const CHAT_BOOST_MS = 15_000;
/** Responder ou mencionar outra pessoa: conversa de verdade. */
export const CHAT_DIALOG_BOOST_MS = 30_000;
/** Uma mensagem conta a cada 30 s, no máximo. */
export const CHAT_COOLDOWN_MS = 30_000;
/** Letras e números, sem menções, links e emojis. */
export const CHAT_MIN_LETTERS = 8;

interface ChatConfig {
  discord: { guildId?: string | undefined };
  chatChannelIds?: string[];
}

/** A conversa deste canal conta para o jogo? No servidor oficial, só nos canais de CHAT_CHANNEL_IDS e nos tópicos deles. */
export function chatCounts(config: ChatConfig, guildId: string, channel: { id: string; parentId?: string | null; isThread?: () => boolean }): boolean {
  const ids = config.chatChannelIds ?? [];
  if (!ids.length || guildId !== config.discord.guildId) return true;
  return ids.includes(channel.id) || Boolean(channel.isThread?.() && channel.parentId && ids.includes(channel.parentId));
}

/** Onde conversar, para as telas: "no <#canal>" do servidor oficial ou "no chat". Sem guildId, vale o servidor oficial. */
export function chatPlace(config: ChatConfig | undefined, guildId = config?.discord.guildId): string {
  const [id] = config?.chatChannelIds ?? [];
  return id && guildId && guildId === config?.discord.guildId ? "no <#" + id + ">" : "no chat";
}

export interface ChatPace {
  at: number;
  text: string;
}

export interface ChatMessage {
  content: string;
  at: number;
  /** Respondeu (reply) ou mencionou outra pessoa (não bot, não ele mesmo). */
  dialog: boolean;
}

/** O texto que conta: sem menções, emojis do Discord, links e espaços repetidos, em minúsculas. */
export function chatText(content: string): string {
  return content
    .replace(/<a?:\w+:\d+>|<[@#][!&]?\d+>|https?:\/\/\S+/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Quanto a mensagem conta (0: não conta, 1: mensagem, 2: conversando com alguém) e o novo ritmo do jogador. */
export function chatCount(previous: ChatPace | undefined, message: ChatMessage): { weight: 0 | 1 | 2; pace: ChatPace | undefined } {
  const text = chatText(message.content);
  const letters = text.replace(/[^\p{L}\p{N}]/gu, "").length;
  if (letters < CHAT_MIN_LETTERS) return { weight: 0, pace: previous };
  if (previous && message.at - previous.at < CHAT_COOLDOWN_MS) return { weight: 0, pace: previous };
  if (previous && previous.text === text) return { weight: 0, pace: previous };
  return { weight: message.dialog ? 2 : 1, pace: { at: message.at, text } };
}

/** Quanto a mensagem adianta a viagem (0 se não conta) e o novo ritmo do jogador. */
export function chatBoost(previous: ChatPace | undefined, message: ChatMessage): { ms: number; pace: ChatPace | undefined } {
  const { weight, pace } = chatCount(previous, message);
  return { ms: weight === 2 ? CHAT_DIALOG_BOOST_MS : weight ? CHAT_BOOST_MS : 0, pace };
}
