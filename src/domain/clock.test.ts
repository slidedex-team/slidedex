import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceClock, clockOffsetFor, formatClock, gameTime, parseClock } from "./clock.js";

test("relógio do jogo: diferença para a hora real, como o RTC do Emerald", () => {
  const now = new Date("2026-12-13T23:40:00Z");
  const offset = clockOffsetFor({ hours: 20, minutes: 40 }, now);
  assert.deepEqual(gameTime(offset, now), { hours: 20, minutes: 40 });
  assert.deepEqual(gameTime(offset, new Date("2026-12-14T03:55:00Z")), { hours: 0, minutes: 55 });
  assert.ok(offset >= 0 && offset < 1440);
});

test("acertar o relógio passa pela meia-noite nos dois sentidos", () => {
  assert.deepEqual(advanceClock({ hours: 23, minutes: 59 }, 1), { hours: 0, minutes: 0 });
  assert.deepEqual(advanceClock({ hours: 0, minutes: 0 }, -1), { hours: 23, minutes: 59 });
  assert.deepEqual(advanceClock({ hours: 10, minutes: 0 }, -60), { hours: 9, minutes: 0 });
  assert.equal(formatClock({ hours: 7, minutes: 5 }), "07:05");
});

test("hora digitada", () => {
  assert.deepEqual(parseClock("20:37"), { hours: 20, minutes: 37 });
  assert.deepEqual(parseClock("8h05"), { hours: 8, minutes: 5 });
  assert.deepEqual(parseClock("9"), { hours: 9, minutes: 0 });
  assert.equal(parseClock("24:00"), undefined);
  assert.equal(parseClock("abc"), undefined);
});
