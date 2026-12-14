import { test } from "node:test";
import assert from "node:assert/strict";
import { attemptCatch, ballMultiplier, catchOdds, type CatchContext, type CatchInput } from "./catch.js";
import { seededRng } from "./rng.js";
import type { Rng } from "./types.js";

const context: CatchContext = { targetTypes: ["normal"], targetLevel: 30, turn: 0, underwater: false, alreadyCaught: false };

function input(overrides: Partial<CatchInput>): CatchInput {
  return { catchRate: 45, maxHp: 100, hp: 100, status: null, ball: "poke-ball", context, ...overrides };
}

function random16s(values: number[]): Rng {
  let index = 0;
  return { next32: () => ((values[index++] ?? 0xffff) << 16) >>> 0 };
}

test("Master Ball sempre captura", () => {
  const odds = catchOdds(input({ catchRate: 3, ball: "master-ball" }));
  assert.equal(odds.guaranteed, true);
  for (let seed = 0; seed < 50; seed++) {
    assert.deepEqual(attemptCatch(input({ catchRate: 3, ball: "master-ball" }), seededRng(seed)), { caught: true, shakes: 3 });
  }
});

test("taxa 255 com Ultra Ball: PS cheio dá a = 170 (não garante); com status ou PS baixo garante", () => {
  const full = catchOdds(input({ catchRate: 255, ball: "ultra-ball" }));
  assert.equal(full.a, 170);
  assert.equal(full.guaranteed, false);
  assert.equal(full.b, 61680);

  const asleep = catchOdds(input({ catchRate: 255, ball: "ultra-ball", status: "sleep" }));
  assert.equal(asleep.a, 340);
  assert.equal(asleep.guaranteed, true);

  const paralyzed = catchOdds(input({ catchRate: 255, ball: "ultra-ball", status: "paralysis" }));
  assert.equal(paralyzed.a, 255);
  assert.equal(paralyzed.guaranteed, true);

  const lowHp = catchOdds(input({ catchRate: 255, ball: "ultra-ball", hp: 1 }));
  assert.ok(lowHp.a >= 255);
  assert.equal(lowHp.guaranteed, true);
  assert.deepEqual(attemptCatch(input({ catchRate: 255, ball: "ultra-ball", hp: 1 }), seededRng(1)), { caught: true, shakes: 3 });
});

test("caso intermediário confere a e b com a conta do Cmd_handleballthrow", () => {
  const poke = catchOdds(input({ catchRate: 45, maxHp: 20, hp: 10 }));
  assert.equal(poke.a, Math.floor((Math.floor((45 * 10) / 10) * (20 * 3 - 10 * 2)) / (3 * 20)));
  assert.equal(poke.a, 30);
  assert.equal(poke.b, Math.floor(1048560 / Math.floor(Math.sqrt(Math.floor(Math.sqrt(Math.floor(16711680 / 30)))))));
  assert.equal(poke.b, 38835);

  const ultraSleep = catchOdds(input({ catchRate: 45, maxHp: 100, hp: 1, ball: "ultra-ball", status: "sleep" }));
  assert.equal(ultraSleep.a, 178);
  assert.equal(ultraSleep.b, 61680);

  const burned = catchOdds(input({ catchRate: 45, maxHp: 20, hp: 10, status: "burn" }));
  assert.equal(burned.a, 45);
});

test("shake check usa Random() de 16 bits contra b, 4 vezes", () => {
  const caught = attemptCatch(input({ catchRate: 45, maxHp: 20, hp: 10 }), random16s([0, 38834, 100, 2]));
  assert.deepEqual(caught, { caught: true, shakes: 3 });
  const two = attemptCatch(input({ catchRate: 45, maxHp: 20, hp: 10 }), random16s([0, 38834, 38835]));
  assert.deepEqual(two, { caught: false, shakes: 2 });
  const threeFail = attemptCatch(input({ catchRate: 45, maxHp: 20, hp: 10 }), random16s([0, 0, 0, 40000]));
  assert.deepEqual(threeFail, { caught: false, shakes: 3 });
  const none = attemptCatch(input({ catchRate: 45, maxHp: 20, hp: 10 }), random16s([65535]));
  assert.deepEqual(none, { caught: false, shakes: 0 });
});

test("multiplicadores das balls da Gen 3", () => {
  assert.equal(ballMultiplier("poke-ball", context), 10);
  assert.equal(ballMultiplier("great-ball", context), 15);
  assert.equal(ballMultiplier("ultra-ball", context), 20);
  assert.equal(ballMultiplier("safari-ball", context), 15);
  assert.equal(ballMultiplier("net-ball", context), 10);
  assert.equal(ballMultiplier("net-ball", { ...context, targetTypes: ["bug", "flying"] }), 30);
  assert.equal(ballMultiplier("net-ball", { ...context, targetTypes: ["water"] }), 30);
  assert.equal(ballMultiplier("dive-ball", context), 10);
  assert.equal(ballMultiplier("dive-ball", { ...context, underwater: true }), 35);
  assert.equal(ballMultiplier("nest-ball", { ...context, targetLevel: 5 }), 35);
  assert.equal(ballMultiplier("nest-ball", { ...context, targetLevel: 35 }), 10);
  assert.equal(ballMultiplier("nest-ball", { ...context, targetLevel: 50 }), 10);
  assert.equal(ballMultiplier("repeat-ball", context), 10);
  assert.equal(ballMultiplier("repeat-ball", { ...context, alreadyCaught: true }), 30);
  assert.equal(ballMultiplier("timer-ball", context), 10);
  assert.equal(ballMultiplier("timer-ball", { ...context, turn: 12 }), 22);
  assert.equal(ballMultiplier("timer-ball", { ...context, turn: 40 }), 40);
  assert.equal(ballMultiplier("timer-ball", { ...context, turn: 250 }), 4);
  assert.equal(ballMultiplier("luxury-ball", context), 10);
  assert.equal(ballMultiplier("premier-ball", context), 10);
  assert.equal(ballMultiplier("master-ball", context), null);
  assert.throws(() => catchOdds(input({ ball: "beast-ball" })), RangeError);
});

test("Safari Ball converte a taxa pelo safariCatchFactor (com perda de precisão)", () => {
  const safari = catchOdds(input({ catchRate: 45, maxHp: 20, hp: 10, ball: "safari-ball" }));
  assert.equal(safari.a, Math.floor((Math.floor((38 * 15) / 10) * 40) / 60));
  const factor = catchOdds(input({ catchRate: 45, maxHp: 20, hp: 10, ball: "safari-ball", context: { ...context, safariCatchFactor: 6 } }));
  assert.equal(factor.a, Math.floor((Math.floor((76 * 15) / 10) * 40) / 60));
});
