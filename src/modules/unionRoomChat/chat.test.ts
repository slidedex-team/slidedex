import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAT_IDLE_MS, CHAT_MAX_MEMBERS, chatLineText, createChat, expireChat, joinChat, leaveChat, postChat, sanitizeChatText } from "./chat.js";

const T0 = 1_000_000;
const open = () => createChat({ id: "c1", guildId: "g", channelId: "ch", leader: { userId: "L", name: "Leader" }, now: T0 });

test("bate-papo: só os caracteres do teclado do jogo e até 15 letras (MESSAGE_BUFFER_NCHAR)", () => {
  assert.deepEqual(sanitizeChatText("Olá, vamos trocar agora?"), { text: "Olá, vamos troc", dropped: true });
  assert.deepEqual(sanitizeChatText("Oi..."), { text: "Oi…", dropped: false });
  assert.deepEqual(sanitizeChatText("Oi 😀 #1"), { text: "Oi 1", dropped: true });
  assert.deepEqual(sanitizeChatText("  ação  é  ♂♀ "), { text: "ação é ♂♀", dropped: false });
  assert.equal(sanitizeChatText("😀😀").text, "");
});

test("bate-papo: o líder é o 0 e quem entra pega o menor multiplayerId livre, até 5", () => {
  const chat = open();
  for (const id of ["a", "b", "c", "d"]) assert.ok("member" in joinChat(chat, { userId: id, name: id }, T0));
  assert.equal(chat.members.length, CHAT_MAX_MEMBERS);
  assert.deepEqual(chat.members.map((member) => member.slot), [0, 1, 2, 3, 4]);
  assert.deepEqual(joinChat(chat, { userId: "e", name: "e" }, T0), { error: "O bate-papo está cheio (5 treinadores)." });
  assert.ok("error" in joinChat(chat, { userId: "a", name: "a" }, T0));
  leaveChat(chat, "b", T0);
  const again = joinChat(chat, { userId: "e", name: "e" }, T0);
  assert.ok("member" in again && again.member.slot === 2);
  assert.deepEqual(chat.lines.map((line) => line.kind), ["join", "join", "join", "join", "leave", "join"]);
});

test("bate-papo: mensagem só de quem está na sala; o líder saindo acaba o chat (CHAT_MESSAGE_DISBAND)", () => {
  const chat = open();
  joinChat(chat, { userId: "a", name: "Misty" }, T0);
  assert.ok("error" in postChat(chat, "x", "oi", T0));
  const posted = postChat(chat, "a", "Oi!", T0 + 5);
  assert.ok("line" in posted && posted.line.slot === 1 && !posted.dropped);
  assert.equal(chat.updatedAt, T0 + 5);
  assert.deepEqual(leaveChat(chat, "L", T0 + 6), { ended: true });
  assert.deepEqual(chat.closed, { reason: "leader", name: "Leader" });
  assert.ok("error" in postChat(chat, "a", "Oi!", T0 + 7));
});

test("bate-papo: parado por CHAT_IDLE_MS, a sala fecha", () => {
  const chat = open();
  assert.equal(expireChat(chat, T0 + CHAT_IDLE_MS - 1), false);
  assert.equal(expireChat(chat, T0 + CHAT_IDLE_MS), true);
  assert.equal(chat.closed?.reason, "idle");
});

test("bate-papo: a linha como ProcessReceivedChatMessage monta (o ':' na coluna 42)", () => {
  const name = (value: string) => value.slice(0, 7);
  assert.equal(chatLineText({ kind: "chat", slot: 1, name: "Misty", text: "Oi!" }, name), "Misty{CLEAR_TO 42}:Oi!");
  assert.equal(chatLineText({ kind: "join", slot: 2, name: "Brockzinho", text: undefined } as never, name), "Brockzi entrou no chat!");
  assert.equal(chatLineText({ kind: "leave", slot: 2, name: "Brock" }, name), "Brock saiu do chat.");
});
