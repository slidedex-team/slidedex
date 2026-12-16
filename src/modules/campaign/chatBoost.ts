/**
 * A conversa no chat adianta a viagem a pé: cada mensagem de verdade do jogador num servidor encurta o tempo que falta.
 * Conversar com alguém (responder ou mencionar outra pessoa) vale o dobro. Para não virar flood: mensagem curta, repetida
 * ou logo depois da anterior não conta.
 */

/** Quanto uma mensagem adianta. */
export const CHAT_BOOST_MS = 60_000;
/** Responder ou mencionar outra pessoa: conversa de verdade. */
export const CHAT_DIALOG_BOOST_MS = 120_000;
/** Uma mensagem conta a cada 30 s, no máximo. */
export const CHAT_COOLDOWN_MS = 30_000;
/** Letras e números, sem menções, links e emojis. */
export const CHAT_MIN_LETTERS = 8;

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

/** Quanto a mensagem adianta a viagem (0 se não conta) e o novo ritmo do jogador. */
export function chatBoost(previous: ChatPace | undefined, message: ChatMessage): { ms: number; pace: ChatPace | undefined } {
  const text = chatText(message.content);
  const letters = text.replace(/[^\p{L}\p{N}]/gu, "").length;
  if (letters < CHAT_MIN_LETTERS) return { ms: 0, pace: previous };
  if (previous && message.at - previous.at < CHAT_COOLDOWN_MS) return { ms: 0, pace: previous };
  if (previous && previous.text === text) return { ms: 0, pace: previous };
  return { ms: message.dialog ? CHAT_DIALOG_BOOST_MS : CHAT_BOOST_MS, pace: { at: message.at, text } };
}
