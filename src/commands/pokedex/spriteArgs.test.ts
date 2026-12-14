import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenize } from "../../core/events/messageCreate.js";
import { parseSpriteArgs } from "./spriteArgs.js";

test("separa flags do nome do Pokémon", () => {
  const { query, request } = parseSpriteArgs(tokenize("Mr. Mime shiny costas emerald animado femea"));
  assert.equal(query, "Mr. Mime");
  assert.deepEqual(request, { facing: "back", shiny: true, gender: "female", animated: true, versionGroup: "emerald" });
});

test("aceita região e formas com espaço", () => {
  const { query, request } = parseSpriteArgs(tokenize("unown ? hoenn"));
  assert.equal(query, "unown ?");
  assert.equal(request.region, "hoenn");
});

test("tokenize respeita aspas", () => {
  assert.deepEqual(tokenize('sprite "mr mime" shiny'), ["sprite", "mr mime", "shiny"]);
});
