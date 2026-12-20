import assert from "node:assert/strict";
import { test } from "node:test";
import type { Rng } from "../../domain/pokemon/types.js";
import { loadWorld } from "../campaign/world.js";
import { wildCanFind } from "./wild.js";
import {
  CHAT_DAY_GOAL,
  CHAT_FRIENDSHIP_DAILY,
  ChatHeat,
  countDay,
  currentStreak,
  dayKey,
  friendshipGain,
  hatchSteps,
  pickWild,
  RUSH_MESSAGES,
  RUSH_MS,
  streakReward,
  WEEK_MIN_POINTS,
  weekEnd,
  weekKey,
  weekWinners,
  WILD_COOLDOWN_MS,
  WILD_MAX_MESSAGES,
  wildLevel,
  wildPool,
  type ChatDay,
} from "./rules.js";

const HOUR = 3_600_000;
/** 15/12/2026 (terça), 12h em Brasília = 15h UTC. */
const TUESDAY_NOON = Date.UTC(2026, 11, 15, 15);
const fixed = (value: number): Rng => ({ next32: () => value });

test("conversa: o dia e a semana são os de Brasília (a semana começa na segunda)", () => {
  assert.equal(dayKey(TUESDAY_NOON), "2026-12-15");
  assert.equal(dayKey(Date.UTC(2026, 11, 16, 2, 59)), "2026-12-15", "23h59 de Brasília ainda é dia 15");
  assert.equal(dayKey(Date.UTC(2026, 11, 16, 3)), "2026-12-16");
  assert.equal(weekKey(TUESDAY_NOON), "2026-12-14");
  assert.equal(weekKey(Date.UTC(2026, 11, 21, 2)), "2026-12-14", "domingo 23h em Brasília");
  assert.equal(weekKey(Date.UTC(2026, 11, 21, 3)), "2026-12-21");
  assert.equal(weekEnd("2026-12-14"), Date.UTC(2026, 11, 21, 3));
});

test("conversa: a meta do dia faz a sequência andar, e pular um dia zera", () => {
  let day: ChatDay | undefined;
  const send = (at: number, count: number) => {
    let completed = false;
    for (let index = 0; index < count; index++) {
      const result = countDay(day, at);
      day = result.next;
      completed ||= result.completed;
    }
    return completed;
  };
  assert.equal(send(TUESDAY_NOON, CHAT_DAY_GOAL - 1), false);
  assert.equal(currentStreak(day, TUESDAY_NOON), 0);
  assert.equal(send(TUESDAY_NOON, 1), true, "a 5ª mensagem cumpre a meta");
  assert.equal(send(TUESDAY_NOON, 10), false, "só uma vez por dia");
  assert.equal(day!.streak, 1);
  send(TUESDAY_NOON + 24 * HOUR, CHAT_DAY_GOAL);
  assert.equal(day!.streak, 2);
  assert.equal(day!.dayMessages, CHAT_DAY_GOAL, "o dia novo começa do zero");
  assert.equal(currentStreak(day, TUESDAY_NOON + 48 * HOUR), 2, "ainda dá para continuar amanhã");
  assert.equal(currentStreak(day, TUESDAY_NOON + 72 * HOUR), 0, "pulou um dia: quebrou");
  send(TUESDAY_NOON + 72 * HOUR, CHAT_DAY_GOAL);
  assert.equal(day!.streak, 1);
  assert.equal(day!.bestStreak, 2);
  assert.equal(day!.messages, CHAT_DAY_GOAL * 3 + 10);
});

test("conversa: prêmios da sequência e da semana", () => {
  assert.deepEqual(streakReward(1), { money: 200, items: [] });
  assert.deepEqual(streakReward(7), { money: 800, items: [{ item: "rare-candy", quantity: 1 }] });
  assert.equal(streakReward(20).money, 1000, "o dinheiro para de crescer no 9º dia");
  assert.deepEqual(streakReward(210).items.map((entry) => entry.item), ["rare-candy", "master-ball"]);
  const winners = weekWinners([
    { userId: "a", points: 50 },
    { userId: "b", points: 120 },
    { userId: "c", points: WEEK_MIN_POINTS - 1 },
    { userId: "d", points: 80 },
    { userId: "e", points: 60 },
  ]);
  assert.deepEqual(
    winners.map((winner) => [winner.userId, winner.place]),
    [["b", 1], ["d", 2], ["e", 3]],
  );
  assert.equal(weekWinners([{ userId: "c", points: WEEK_MIN_POINTS - 1 }]).length, 0, "sem o mínimo não tem pódio");
});

test("conversa: amizade com limite por dia e passos de ovo em ciclos de 256", () => {
  assert.equal(friendshipGain(2, 2, 0), 4);
  assert.equal(friendshipGain(2, 1, CHAT_FRIENDSHIP_DAILY - 1), 1);
  assert.equal(friendshipGain(1, 1, CHAT_FRIENDSHIP_DAILY), 0);
  assert.deepEqual(hatchSteps(200, 64, [3, 0, 1]), { steps: 8, cycles: [2, 0, 0] });
  assert.deepEqual(hatchSteps(0, 600, [5]), { steps: 88, cycles: [3] });
  assert.deepEqual(hatchSteps(100, 64, []), { steps: 0, cycles: [] }, "sem ovo, nada fica guardado");
});

test("conversa: a Hora do Rush pede muita gente falando e o selvagem precisa de conversa (não monólogo)", () => {
  const heat = new ChatHeat(fixed(0));
  let at = TUESDAY_NOON;
  // uma pessoa sozinha: nem Rush nem selvagem
  for (let index = 0; index < RUSH_MESSAGES + 5; index++) {
    const result = heat.record("g", "c1", "solo", (at += 30_000));
    assert.deepEqual(result, { rush: false, wild: false });
  }
  // com mais gente no canal, o selvagem aparece (a primeira mensagem com 2 pessoas, já que o contador passou)
  assert.equal(heat.record("g", "c1", "outro", (at += 1000)).wild, true);
  assert.equal(heat.record("g", "c1", "solo", (at += 1000)).wild, false, "o contador recomeça");
  // 3 pessoas: a Hora do Rush começa e dura 20 minutos
  let rushAt = 0;
  for (let index = 0; index < RUSH_MESSAGES && !rushAt; index++) {
    if (heat.record("g", "c2", ["a", "b", "c"][index % 3]!, (at += 1000)).rush) rushAt = at;
  }
  assert.ok(rushAt, "começou a Hora do Rush");
  assert.equal(heat.rushUntil("g", rushAt + 1), rushAt + RUSH_MS);
  assert.equal(heat.rushUntil("g", rushAt + RUSH_MS), undefined);
  assert.equal(heat.rushUntil("outro-servidor", rushAt + 1), undefined);
  // depois de esfriar, o próximo selvagem do servidor respeita o intervalo
  const later = rushAt + RUSH_MS + WILD_COOLDOWN_MS;
  let wild = false;
  for (let index = 0; index <= WILD_MAX_MESSAGES && !wild; index++) wild = heat.record("g", "c3", index % 2 ? "a" : "b", later + index).wild;
  assert.ok(wild);
});

test("conversa: o selvagem do chat sai das tabelas do FireRed, com o nível acompanhando a equipe", () => {
  const pool = wildPool(Object.values(loadWorld().maps), (constant) => ({ SPECIES_PIDGEY: 16, SPECIES_RATTATA: 19, SPECIES_DRATINI: 147 })[constant]);
  const pidgey = pool.find((entry) => entry.dex === 16)!;
  const dratini = pool.find((entry) => entry.dex === 147)!;
  assert.ok(pidgey.weight > dratini.weight, "o comum aparece mais");
  assert.ok(pidgey.min <= 3);
  assert.equal(pickWild(pool, fixed(0)).dex, 16);
  assert.equal(wildLevel(3, 30, fixed(0)), 29);
  assert.equal(wildLevel(15, 5, fixed(0)), 15, "não fica abaixo do nível dele no jogo");
  assert.equal(wildLevel(2, 100, fixed(0)), 99);
});

test("conversa: o selvagem chamado por quem ainda não joga espera a próxima mensagem de um jogador em vez de se perder", () => {
  const heat = new ChatHeat(fixed(0));
  let at = TUESDAY_NOON;
  for (let index = 0; index < WILD_MAX_MESSAGES + 3; index++) assert.equal(heat.record("g", "c9", index % 2 ? "a" : "b", (at += 1000), false).wild, false);
  assert.equal(heat.record("g", "c9", "jogador", (at += 1000), true).wild, true);
});

test("selvagem do chat: só encontra quem está no mato, numa caverna ou surfando, como no jogo", () => {
  assert.equal(wildCanFind({ land: {} }, false), true);
  assert.equal(wildCanFind({ land: {}, rockSmash: {} }, false), true);
  assert.equal(wildCanFind({ water: {}, fishing: {} }, false), false, "Pallet Town a pé");
  assert.equal(wildCanFind({ water: {}, fishing: {} }, true), true, "surfando");
  assert.equal(wildCanFind(undefined, false), false, "dentro de casa");
});
