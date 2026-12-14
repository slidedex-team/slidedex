import assert from "node:assert/strict";
import { test } from "node:test";
import { composeWallClock, handAngles } from "./index.js";

test("ângulos dos ponteiros como Task_SetClock_HandleInput", () => {
  assert.deepEqual(handAngles(10, 0), { minute: 0, hour: 300 });
  assert.deepEqual(handAngles(20, 37), { minute: 222, hour: 255 });
  assert.deepEqual(handAngles(12, 59), { minute: 354, hour: 25 });
});

test("relógio de parede: 240x160, AM e PM trocam o indicador", async () => {
  const am = await composeWallClock({ hours: 9, minutes: 0, gender: "male", mode: "start" });
  const pm = await composeWallClock({ hours: 21, minutes: 0, gender: "male", mode: "start" });
  assert.equal(am.width, 240);
  assert.equal(am.height, 160);
  assert.notDeepEqual(Buffer.from(am.data), Buffer.from(pm.data));
});
