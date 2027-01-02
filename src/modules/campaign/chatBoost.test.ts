import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { CHAT_BOOST_MS, CHAT_COOLDOWN_MS, CHAT_DIALOG_BOOST_MS, chatBoost, chatCounts, chatPlace, chatText } from "./chatBoost.js";
import { hurryJourney, isJourneyMoving, scheduleJourney } from "./journeyService.js";
import { newGame, type CampaignState } from "./state.js";

test("conversa: mensagem de verdade adianta, conversar com alguém vale o dobro", () => {
  const first = chatBoost(undefined, { content: "bora pegar o Snorlax hoje?", at: 1000, dialog: false });
  assert.equal(first.ms, CHAT_BOOST_MS);
  assert.equal(chatBoost(first.pace, { content: "quem topa batalha mais tarde?", at: 1000 + CHAT_COOLDOWN_MS, dialog: true }).ms, CHAT_DIALOG_BOOST_MS);
});

test("conversa: flood não conta (curta, repetida, rápida demais, só emoji, menção ou link)", () => {
  const { pace } = chatBoost(undefined, { content: "bora pegar o Snorlax hoje?", at: 0, dialog: false });
  assert.equal(chatBoost(pace, { content: "outra mensagem qualquer aqui", at: CHAT_COOLDOWN_MS - 1, dialog: true }).ms, 0, "logo depois da anterior");
  assert.equal(chatBoost(pace, { content: "Bora pegar o  Snorlax hoje?", at: CHAT_COOLDOWN_MS * 2, dialog: false }).ms, 0, "a mesma mensagem");
  assert.equal(chatBoost(undefined, { content: "kkkk", at: 0, dialog: false }).ms, 0, "curta");
  assert.equal(chatBoost(undefined, { content: "<:p_25:123> <:p_6:456> <@123456789012345678>", at: 0, dialog: true }).ms, 0, "só emoji e menção");
  assert.equal(chatBoost(undefined, { content: "https://exemplo.com/uma/pagina/longa", at: 0, dialog: false }).ms, 0, "só link");
  assert.equal(chatText("Oi <@!123456789012345678>, olha <a:x:1> https://a.b/c  AQUI"), "oi , olha aqui");
});

test("conversa: no servidor oficial só conta nos canais escolhidos e nos tópicos deles", () => {
  const config = { discord: { guildId: "oficial" }, chatChannelIds: ["escuro"] };
  const thread = (parentId: string) => ({ id: "t", parentId, isThread: () => true });
  assert.ok(chatCounts(config, "oficial", { id: "escuro" }));
  assert.ok(chatCounts(config, "oficial", thread("escuro")));
  for (const channel of [{ id: "geral" }, { id: "jogar", parentId: "escuro" }, thread("jogar")]) assert.ok(!chatCounts(config, "oficial", channel), JSON.stringify(channel));
  assert.ok(chatCounts(config, "outro", { id: "geral" }), "nos outros servidores, todo canal conta");
  assert.ok(chatCounts({ ...config, chatChannelIds: [] }, "oficial", { id: "geral" }));
  assert.equal(chatPlace(config), "no <#escuro>");
  assert.equal(chatPlace(config, "outro"), "no chat");
  assert.equal(chatPlace({ discord: {} }), "no chat");
});

test("conversa: a viagem andando adianta até a próxima parada, e o total fica guardado", async () => {
  // horas reais: o bot marca a próxima parada num setTimeout
  const now = Date.now();
  const state: CampaignState = { ...newGame(), map: "MAP_ROUTE1" };
  state.journey = { key: "h:VIRIDIAN_CITY", label: "Viridian City", map: "MAP_VIRIDIAN_CITY", channelId: "1", guildId: null, clock: now - 60_000, until: now + 40_000, eta: now + 600_000, steps: 10, startedAt: now - 60_000 };
  const saved: CampaignState[] = [];
  const container = {
    campaigns: {
      get: async () => ({ userId: "u-chat", state: structuredClone(saved.at(-1) ?? state), channelId: null, messageId: null, updatedAt: new Date() }),
      save: async (_userId: string, next: CampaignState) => void saved.push(structuredClone(next)),
    },
  } as unknown as Container;
  assert.equal(await hurryJourney(container, "u-chat", CHAT_BOOST_MS, now), 0, "sem viagem marcada no bot, nada");
  scheduleJourney(container, "u-chat", now + 3_600_000);
  assert.ok(isJourneyMoving("u-chat"));
  assert.equal(await hurryJourney(container, "u-chat", CHAT_BOOST_MS, now), CHAT_BOOST_MS);
  let journey = saved.at(-1)!.journey!;
  assert.deepEqual([journey.clock, journey.until, journey.eta, journey.chat], [now - 75_000, now + 25_000, now + 585_000, CHAT_BOOST_MS]);
  // faltam 25 s para a parada: 30 s de conversa só adiantam até ela (a parada acontece agora)
  assert.equal(await hurryJourney(container, "u-chat", CHAT_DIALOG_BOOST_MS, now), 25_000);
  journey = saved.at(-1)!.journey!;
  assert.deepEqual([journey.until, journey.chat], [now, CHAT_BOOST_MS + 25_000]);
  assert.equal(await hurryJourney(container, "u-chat", CHAT_BOOST_MS, now), 0, "já está na parada");
});
