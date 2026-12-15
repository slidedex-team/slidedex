import assert from "node:assert/strict";
import { test } from "node:test";
import { chance, lcgAdvance, lcgRng, random16, randomInt } from "./rng.js";
import { frameAt, syncGameRng } from "../../modules/campaign/gameRng.js";
import type { CampaignState } from "../../modules/campaign/state.js";

test("LCG da Gen 3: a sequência conhecida da seed 0", () => {
  const rng = lcgRng(0);
  const states: number[] = [];
  for (let i = 0; i < 4; i++) {
    rng.next16();
    states.push(rng.state);
  }
  assert.deepEqual(states, [0x00006073, 0xe97e7b6a, 0x52713895, 0x31b0dde4]);
});

test("Random32 é Random() | Random() << 16: o PID do método 1 da seed 0 é 0xE97E0000", () => {
  assert.equal(lcgRng(0).next32(), 0xe97e0000);
});

test("lcgAdvance pula n passos de uma vez", () => {
  for (const steps of [0, 1, 2, 7, 60, 1000, 123457]) {
    const rng = lcgRng(0x1234abcd);
    for (let i = 0; i < steps; i++) rng.next16();
    assert.equal(lcgAdvance(0x1234abcd, steps), rng.state, `${steps} passos`);
  }
});

test("no LCG, random16 e Random() % n gastam uma chamada cada", () => {
  const a = lcgRng(42);
  const b = lcgRng(42);
  assert.equal(random16(a), b.next16());
  assert.equal(randomInt(a, 100), b.next16() % 100);
  assert.equal(chance(a, 8, 0x10000), b.next16() < 8);
  assert.equal(a.state, b.state);
});

test("o gRngValue do jogador nasce com 16 bits e anda um passo por quadro", () => {
  const state = {} as CampaignState;
  const start = 1_800_000_000_000;
  syncGameRng(state, () => start);
  assert.ok(state.rng && state.rng.value <= 0xffff);
  const seed = state.rng!.value;
  const later = start + 10_000;
  const rng = syncGameRng(state, () => later);
  assert.equal(state.rng!.value, seed, "sem sortear nada o save não muda");
  const frames = frameAt(later) - frameAt(start);
  assert.ok(frames >= 597 && frames <= 598);
  assert.equal(rng.state, lcgAdvance(seed, frames));
  assert.equal(state.rng!.value, lcgAdvance(seed, frames));
  const value = rng.next16();
  assert.equal(state.rng!.value, lcgAdvance(seed, frames + 1));
  assert.equal(value, state.rng!.value >>> 16);
});
