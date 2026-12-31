import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client, Message } from "discord.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { ChatRepository } from "../../db/repositories/ChatRepository.js";
import { GameData } from "../gamedata/GameData.js";
import { chatMessage, payChatWeeks } from "./engine.js";
import { CHAT_DAY_GOAL, CHAT_EGG_STEPS, EGG_CYCLE_STEPS, weekKey } from "./rules.js";

const NOW = Date.UTC(2026, 11, 15, 15);

function fakeMessage(userId: string, content: string, at: number, extra: { channelId?: string; replies?: string[]; reactions?: string[] } = {}): Message<true> {
  return {
    author: { id: userId, bot: false },
    content,
    createdTimestamp: at,
    guildId: "g1",
    channelId: extra.channelId ?? "c1",
    channel: { isSendable: () => false },
    mentions: { repliedUser: null, users: { some: () => false } },
    react: async (emoji: string) => void extra.reactions?.push(emoji),
    reply: async (payload: { content: string }) => void extra.replies?.push(payload.content),
  } as unknown as Message<true>;
}

async function setup() {
  const chat = new ChatRepository(await openDatabase("file::memory:"));
  const gameData = await GameData.load();
  const party = [
    { id: 1, data: { species: 175, isEgg: true, friendship: 1 } },
    { id: 2, data: { species: 25, isEgg: false, friendship: 218, heldItem: null, ball: "poke-ball" } },
  ];
  const money = new Map<string, number>();
  const bag: [string, string, number][] = [];
  const saved: unknown[] = [];
  const container = {
    chat,
    gameData,
    logger: { warn: () => undefined, info: () => undefined },
    config: { discord: { prefix: "." } },
    emojis: { item: () => "" },
    trainers: { find: async (id: string) => (id === "nobody" ? undefined : { userId: id }), earn: async (id: string, amount: number) => void money.set(id, (money.get(id) ?? 0) + amount) },
    bag: { get: async () => ({}), add: async (id: string, item: string, quantity: number) => void bag.push([id, item, quantity]) },
    battles: { get: async () => undefined },
    pokemon: {
      party: async () => structuredClone(party),
      update: async (id: number, patch: { friendship: number }) => void Object.assign(party.find((owned) => owned.id === id)!.data, patch),
    },
    campaigns: { get: async () => ({ state: {} }), save: async (_id: string, state: unknown) => void saved.push(state) },
  } as unknown as Container;
  return { chat, container, party, money, bag, saved };
}

test("conversa: a mensagem que conta move ovo, amizade, sequência e semana", async () => {
  const { chat, container, party, money, saved } = await setup();
  const reactions: string[] = [];
  const replies: string[] = [];
  const lines = ["bora caçar um Snorlax hoje", "alguém já tem a Cascade Badge?", "vou treinar na Route 3 agora", "o Brock é osso com Onix", "partiu Mt. Moon depois disso"];
  for (const [index, line] of lines.entries()) await chatMessage(container, fakeMessage("u1", line, NOW + index * 30_000, { reactions, replies }));
  // flood: logo depois, não conta
  await chatMessage(container, fakeMessage("u1", "mais uma mensagem rápida", NOW + 4 * 30_000 + 1000, { reactions, replies }));
  const day = (await chat.player("u1"))!;
  assert.equal(day.dayMessages, CHAT_DAY_GOAL);
  assert.equal(day.streak, 1);
  assert.equal(replies.length, 0, "a conversa não ganha cartão no chat");
  assert.equal(money.get("u1"), 200);
  // 5 mensagens = 320 passos: um ciclo do ovo (1 -> 0) e ele fica pronto para chocar no próximo passo
  assert.equal(party[0]!.data.friendship, 0);
  assert.equal(day.eggSteps, (5 * CHAT_EGG_STEPS) % EGG_CYCLE_STEPS);
  assert.equal((saved.at(-1) as { eggDaycare: { counter: number } }).eggDaycare.counter, 254);
  // amizade: +1 por mensagem no primeiro que não é ovo (218 -> 223, passa dos 220 das evoluções)
  assert.equal(party[1]!.data.friendship, 223);
  assert.equal(day.friendshipDay, 5);
  assert.deepEqual(reactions, [], "nem reação");
  assert.deepEqual(await chat.week("g1", weekKey(NOW)), [{ userId: "u1", points: 5, channelId: "c1" }]);
  // quem não tem treinador não ganha nada (mas a mensagem ainda esquenta o canal)
  await chatMessage(container, fakeMessage("nobody", "oi gente, tudo certo por aí?", NOW));
  assert.equal(await chat.player("nobody"), undefined);
});

test("conversa: missão e conquista contam sem reagir à mensagem", async () => {
  const { container } = await setup();
  const events: unknown[] = [];
  const reactions: string[] = [];
  container.progress = async (event) => (events.push(event), ["📋 Missão do dia cumprida: Mande 10 mensagens.", "🏅 Conquista desbloqueada"]);
  await chatMessage(container, fakeMessage("u2", "bora caçar um Snorlax hoje", NOW, { reactions }));
  assert.deepEqual(events, [{ kind: "chat", userId: "u2", weight: 1 }]);
  assert.deepEqual(reactions, []);
});

test("conversa: o pódio da semana é pago uma vez e avisa no canal do 1º lugar", async () => {
  const { chat, container, money, bag } = await setup();
  const week = weekKey(NOW);
  await chat.addPoints("g1", week, "a", 40, "c1");
  await chat.addPoints("g1", week, "b", 90, "c9");
  await chat.addPoints("g1", week, "a", 20, "c2");
  await chat.addPoints("g2", week, "c", 10, "c3");
  const sent: { channel: string; text: string }[] = [];
  const client = {
    channels: {
      fetch: async (id: string) => ({ isSendable: () => true, send: async (payload: { components: { toJSON(): unknown }[] }) => void sent.push({ channel: id, text: JSON.stringify(payload.components.map((part) => part.toJSON())) }) }),
    },
  } as unknown as Client;
  assert.equal(await payChatWeeks(client, container, NOW), 0, "a semana ainda não acabou");
  const nextWeek = NOW + 7 * 86_400_000;
  assert.equal(await payChatWeeks(client, container, nextWeek), 1, "só o g1 tem pódio (o g2 não chegou no mínimo)");
  assert.equal(await payChatWeeks(client, container, nextWeek), 0, "não paga duas vezes");
  assert.deepEqual([money.get("b"), money.get("a"), money.get("c")], [10_000, 5_000, undefined]);
  assert.deepEqual(bag, [["b", "rare-candy", 3], ["a", "rare-candy", 2]]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.channel, "c9");
  assert.match(sent[0]!.text, /<@b>.*90 pontos/);
  assert.deepEqual(await chat.unpaid(weekKey(nextWeek)), []);
});
