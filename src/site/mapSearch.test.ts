import assert from "node:assert/strict";
import { test } from "node:test";
import { searchMatches, searchScore } from "./client/map/search.js";

test("Mapa: a busca de lugares acha pelo começo das palavras, sem pontuação, e em português", () => {
  assert.ok(searchMatches("Mt. Moon", "mt moon"));
  assert.ok(searchMatches("Mt. Moon", "monte moon"));
  assert.ok(searchMatches("Pokémon Tower (3º andar)", "torre"));
  assert.ok(searchMatches("Pokémon Tower", "pokemon tower"));
  assert.ok(searchMatches("Route 12", "rota 12"));
  assert.ok(searchMatches("Route 12", "route12"));
  assert.ok(searchMatches("Centro Pokémon de Viridian", "centro viri"));
  assert.ok(searchMatches("One Island Sevii Islands", "ilha"));
  assert.ok(!searchMatches("Mt. Ember (trilha do cume 1F)", "ilha"));
  assert.ok(!searchMatches("Route 10", "route 1"));
  assert.ok(searchMatches("Route 1", "route 1"));
  assert.ok(searchMatches("qualquer", "   "));
});

test("Mapa: o Enter da busca vai no lugar que mais bate", () => {
  assert.ok(searchScore("Viridian Forest", "viridian forest") > searchScore("Portaria norte da Viridian Forest", "viridian forest"));
  assert.ok(searchScore("Lavender Town", "lavender") > searchScore("Casa do Mr. Fuji em Lavender", "lavender"));
  assert.equal(searchScore("Route 1", "cerulean"), 0);
});
