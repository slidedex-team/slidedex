import { test } from "node:test";
import assert from "node:assert/strict";
import { genderFromPersonality, isShiny, unownFormFromPersonality } from "./personality.js";

test("gênero segue o limiar da Gen 3", () => {
  assert.equal(genderFromPersonality(-1, 0), "genderless");
  assert.equal(genderFromPersonality(0, 0), "male");
  assert.equal(genderFromPersonality(8, 0xff), "female");
  assert.equal(genderFromPersonality(1, 30), "female");
  assert.equal(genderFromPersonality(1, 31), "male");
  assert.equal(genderFromPersonality(4, 126), "female");
  assert.equal(genderFromPersonality(4, 127), "male");
});

test("shiny usa TID ^ SID ^ PV alto ^ PV baixo < 8", () => {
  const otId = (54321 << 16) | 12345;
  const shinyPv = (((12345 ^ 54321) << 16) | 0) >>> 0;
  assert.equal(isShiny(otId, shinyPv), true);
  assert.equal(isShiny(otId, (shinyPv ^ 0x7) >>> 0), true);
  assert.equal(isShiny(otId, (shinyPv ^ 0x8) >>> 0), false);
});

test("forma do Unown vem dos 2 bits baixos de cada byte do PV", () => {
  assert.equal(unownFormFromPersonality(0), "a");
  assert.equal(unownFormFromPersonality(0x00000001), "b");
  assert.equal(unownFormFromPersonality(0x00000100), "e");
  assert.equal(unownFormFromPersonality(0x00010202), "exclamation");
  assert.equal(unownFormFromPersonality(0x00010203), "question");
  assert.equal(unownFormFromPersonality(0x00010300), "a");
});
