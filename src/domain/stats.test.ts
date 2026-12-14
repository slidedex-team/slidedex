import { test } from "node:test";
import assert from "node:assert/strict";
import { calcStat, natureFromPersonality, natureModifiers } from "./stats.js";

test("natureza vem de PV % 25", () => {
  assert.equal(natureFromPersonality(0), "hardy");
  assert.equal(natureFromPersonality(3), "adamant");
  assert.equal(natureFromPersonality(0xffffffff), "calm");
  assert.deepEqual(natureModifiers("adamant"), { increased: "attack", decreased: "spAttack" });
  assert.deepEqual(natureModifiers("timid"), { increased: "speed", decreased: "attack" });
  assert.deepEqual(natureModifiers("serious"), { increased: null, decreased: null });
});

test("fórmula de stats da Gen 3 (exemplo do Garchomp da Bulbapedia)", () => {
  assert.equal(calcStat("hp", 108, 24, 74, 78, "adamant"), 289);
  assert.equal(calcStat("attack", 130, 12, 190, 78, "adamant"), 278);
  assert.equal(calcStat("spAttack", 80, 16, 48, 78, "adamant"), 135);
  assert.equal(calcStat("speed", 102, 5, 23, 78, "adamant"), 171);
  assert.equal(calcStat("hp", 1, 31, 252, 100, "hardy", { shedinja: true }), 1);
});
