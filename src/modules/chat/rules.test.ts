import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHAT_DAY_GOAL,
  CHAT_FRIENDSHIP_DAILY,
  ChatHeat,
  countDay,
  currentStreak,
  dayKey,
  friendshipGain,
  hatchSteps,
  RUSH_MESSAGES,
  RUSH_MS,
  streakReward,
  WEEK_MIN_POINTS,
  weekEnd,
  weekKey,
  weekWinners,
  type ChatDay,
} from "./rules.js";

const HOUR = 3_600_000;
/** 15/12/2026 (terça), 12h em Brasília = 15h UTC. */
const TUESDAY_NOON = Date.UTC(2026, 11, 15, 15);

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

test("conversa: a Hora do Rush pede muita gente falando, não um monólogo, e dura 20 minutos", () => {
  const heat = new ChatHeat();
  let at = TUESDAY_NOON;
  for (let index = 0; index < RUSH_MESSAGES + 5; index++) assert.equal(heat.record("g", "solo", (at += 30_000)), false, "uma pessoa sozinha não começa");
  // quem ainda não joga conta, mas o aviso espera a mensagem de um jogador
  for (let index = 0; index < RUSH_MESSAGES; index++) assert.equal(heat.record("g", ["a", "b", "c"][index % 3]!, (at += 1000), false), false);
  const rushAt = (at += 1000);
  assert.equal(heat.record("g", "a", rushAt), true, "começou a Hora do Rush");
  assert.equal(heat.rushUntil("g", rushAt + 1), rushAt + RUSH_MS);
  assert.equal(heat.rushUntil("g", rushAt + RUSH_MS), undefined);
  assert.equal(heat.rushUntil("outro-servidor", rushAt + 1), undefined);
  for (let index = 0; index < RUSH_MESSAGES * 2; index++) assert.equal(heat.record("g", ["a", "b", "c"][index % 3]!, (at += 1000)), false, "outra só depois de esfriar");
});
