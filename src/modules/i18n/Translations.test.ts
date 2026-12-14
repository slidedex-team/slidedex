import { test } from "node:test";
import assert from "node:assert/strict";
import { Translations } from "./Translations.js";

const text = new Translations({
  moves: { "1": { en: "Pounds the foe with forelegs or tail.", pt: "Golpeia o oponente com as patas ou a cauda." } },
  effects: { BURN_HIT: { en: "BURN_HIT", pt: "Tem {chance}% de chance de queimar o alvo." } },
});

test("usa a tradução quando o texto em inglês bate", () => {
  assert.equal(text.get("moves", "1", "Pounds the foe with forelegs or tail."), "Golpeia o oponente com as patas ou a cauda.");
});

test("volta para o inglês quando a tradução ficou desatualizada ou não existe", () => {
  assert.equal(text.get("moves", "1", "New text"), "New text");
  assert.equal(text.get("moves", "2", "Karate chop"), "Karate chop");
});

test("efeitos substituem a chance", () => {
  const move = { effect: "BURN_HIT", effectChance: 10 } as Parameters<Translations["moveEffect"]>[0];
  assert.equal(text.moveEffect(move), "Tem 10% de chance de queimar o alvo.");
});
