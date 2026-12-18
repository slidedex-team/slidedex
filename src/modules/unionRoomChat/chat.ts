/**
 * A sala de bate-papo da Union Room (union_room_chat.c): o líder abre, até mais 4 entram (RFU_CHILD_MAX), cada um
 * manda mensagens de até 15 letras (MESSAGE_BUFFER_NCHAR) escritas com o teclado do jogo e todos veem as mesmas
 * linhas, coloridas pelo multiplayerId de quem mandou. Quando o líder sai, o chat acaba (CHAT_MESSAGE_DISBAND).
 * Aqui só as regras, sem Discord: a sala no canal fica em service.ts.
 */

export const CHAT_MAX_MEMBERS = 5;
export const CHAT_MESSAGE_LENGTH = 15;
/** Parada há esse tempo, a sala fecha sozinha (no GBA o chat dura enquanto os aparelhos estão ligados). */
export const CHAT_IDLE_MS = 10 * 60_000;
/** Linhas guardadas (a tela mostra as 9 últimas, CHAT_VISIBLE_LINES). */
export const CHAT_KEPT_LINES = 30;

/**
 * gUnionRoomKeyboardText: as páginas MAIÚSCULAS, minúsculas e símbolos (só os que existem na fonte normal: ♂ ♀ ( ) ; :),
 * mais as letras acentuadas do sCaseToggleTable, que os teclados das versões europeias usam e o português precisa.
 */
const KEYBOARD = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!? -/&…♂♀();:";
const ACCENTS = "ÀÁÂÃÇÈÉÊÍÓÔÕÚÜàáâãçèéêíóôõúüÑñ";
export const CHAT_CHARACTERS = new Set([...KEYBOARD, ...ACCENTS]);

/** UnionRoomChat_InitializeRegisteredTexts: as 10 frases do REGISTER, prontas para mandar com um toque. */
export const CHAT_REGISTERED_TEXTS = ["OLÁ!", "Pokémon", "TROCAR", "BATALHAR", "VAMOS", "OK!", "DESCULPA", "OBA!", "OBRIGADO!", "TCHAU!"] as const;

export interface ChatMember {
  userId: string;
  name: string;
  /** multiplayerId: 0 é o líder; a cor do nome na tela. */
  slot: number;
}

export type ChatLine = { kind: "chat"; slot: number; name: string; text: string } | { kind: "join" | "leave"; slot: number; name: string };

export interface UnionChat {
  id: string;
  guildId: string;
  channelId: string;
  messageId?: string;
  leaderId: string;
  members: ChatMember[];
  lines: ChatLine[];
  createdAt: number;
  updatedAt: number;
  /** leader: o líder saiu e o chat acabou; idle: ficou parada demais. */
  closed?: { reason: "leader" | "idle"; name: string };
}

/** Só o que o teclado do jogo escreve, até 15 letras; "..." vira a reticência do jogo e os espaços repetidos somem. */
export function sanitizeChatText(raw: string): { text: string; dropped: boolean } {
  const normalized = raw.normalize("NFC").replace(/\.\.\./g, "…").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  let dropped = false;
  const kept: string[] = [];
  for (const char of normalized) {
    if (CHAT_CHARACTERS.has(char)) kept.push(char);
    else dropped = true;
  }
  const text = kept.join("").replace(/ {2,}/g, " ").trim();
  const chars = [...text];
  if (chars.length > CHAT_MESSAGE_LENGTH) dropped = true;
  return { text: chars.slice(0, CHAT_MESSAGE_LENGTH).join("").trimEnd(), dropped };
}

export function createChat(input: { id: string; guildId: string; channelId: string; leader: { userId: string; name: string }; now: number }): UnionChat {
  return {
    id: input.id,
    guildId: input.guildId,
    channelId: input.channelId,
    leaderId: input.leader.userId,
    members: [{ userId: input.leader.userId, name: input.leader.name, slot: 0 }],
    lines: [],
    createdAt: input.now,
    updatedAt: input.now,
  };
}

export function chatMember(chat: UnionChat, userId: string): ChatMember | undefined {
  return chat.members.find((member) => member.userId === userId);
}

function push(chat: UnionChat, line: ChatLine, now: number): void {
  chat.lines.push(line);
  if (chat.lines.length > CHAT_KEPT_LINES) chat.lines.splice(0, chat.lines.length - CHAT_KEPT_LINES);
  chat.updatedAt = now;
}

/** CHAT_MESSAGE_JOIN: quem entra pega o menor multiplayerId livre e todos veem "X entrou no chat!". */
export function joinChat(chat: UnionChat, user: { userId: string; name: string }, now: number): { error: string } | { member: ChatMember } {
  if (chat.closed) return { error: "Esse bate-papo já acabou." };
  if (chatMember(chat, user.userId)) return { error: "Você já está nesse bate-papo." };
  if (chat.members.length >= CHAT_MAX_MEMBERS) return { error: "O bate-papo está cheio (" + CHAT_MAX_MEMBERS + " treinadores)." };
  let slot = 1;
  while (chat.members.some((member) => member.slot === slot)) slot++;
  const member = { userId: user.userId, name: user.name, slot };
  chat.members.push(member);
  push(chat, { kind: "join", slot, name: user.name }, now);
  return { member };
}

/** CHAT_MESSAGE_LEAVE (ou DISBAND, se for o líder: o chat acaba para todos). */
export function leaveChat(chat: UnionChat, userId: string, now: number): { error: string } | { ended: boolean } {
  const member = chatMember(chat, userId);
  if (!member || chat.closed) return { error: "Você não está nesse bate-papo." };
  push(chat, { kind: "leave", slot: member.slot, name: member.name }, now);
  chat.members = chat.members.filter((other) => other.userId !== userId);
  if (userId !== chat.leaderId) return { ended: false };
  chat.closed = { reason: "leader", name: member.name };
  return { ended: true };
}

/** CHAT_MESSAGE_CHAT: a mensagem vai para todos com o nome de quem mandou. */
export function postChat(chat: UnionChat, userId: string, raw: string, now: number): { error: string } | { line: ChatLine; dropped: boolean } {
  const member = chatMember(chat, userId);
  if (chat.closed) return { error: "Esse bate-papo já acabou." };
  if (!member) return { error: "Entre no bate-papo para mandar mensagens." };
  const { text, dropped } = sanitizeChatText(raw);
  if (!text) return { error: "Use só letras, números e os símbolos do teclado do jogo (. , ! ? - / & … ( ) ; :)." };
  const line: ChatLine = { kind: "chat", slot: member.slot, name: member.name, text };
  push(chat, line, now);
  return { line, dropped };
}

/** Parada há CHAT_IDLE_MS: a sala fecha. */
export function expireChat(chat: UnionChat, now: number): boolean {
  if (chat.closed || now - chat.updatedAt < CHAT_IDLE_MS) return false;
  chat.closed = { reason: "idle", name: chat.members.find((member) => member.userId === chat.leaderId)?.name ?? "" };
  return true;
}

/** ProcessReceivedChatMessage: "NOME{CLEAR_TO 42}:texto" (o ":" fica na coluna 42) ou as frases de entrar e sair. */
export function chatLineText(line: ChatLine, screenName: (name: string) => string): string {
  const name = screenName(line.name);
  if (line.kind !== "chat") return name + (line.kind === "join" ? " entrou no chat!" : " saiu do chat.");
  return name + "{CLEAR_TO 42}:" + line.text;
}
