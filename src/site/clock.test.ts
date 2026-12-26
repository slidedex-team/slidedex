import assert from "node:assert/strict";
import { test } from "node:test";
import { createClock } from "./client/clock.js";

test("relógio do servidor: a mensagem atrasada não empurra quem viaja para trás, e o acerto entra aos poucos", () => {
  let local = 1_000_000;
  const clock = createClock(() => local);
  assert.equal(clock.now(), local, "sem mensagem, o relógio daqui");
  // o servidor está 3 s na frente; a primeira mensagem demora 900 ms, a segunda 50, e depois a rede balança
  clock.hear(local + 3000 - 900);
  assert.equal(clock.now(), local + 2100);
  clock.hear(local + 3000 - 50);
  let before = clock.now();
  for (let i = 0; i < 1200; i++) {
    local += 16;
    if (i % 50 === 0) clock.hear(local + 3000 - (i % 100 ? 800 : 60));
    const now = clock.now();
    assert.ok(now - before >= 16 * 0.89 && now - before <= 16 * 1.11, "sem pulo nem volta");
    before = now;
  }
  assert.equal(before, local + 2950);
  // o relógio do computador mudou uma hora: acerta de uma vez
  local += 3_600_000;
  clock.hear(local - 3_597_000 - 50);
  assert.equal(clock.now(), local - 3_597_050);
});
