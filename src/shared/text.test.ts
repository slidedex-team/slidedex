import assert from "node:assert/strict";
import { test } from "node:test";
import { closestName, editDistance, plainName } from "./text.js";

test("closestName: o nome mais parecido para o \"Você quis dizer…?\"", () => {
  assert.equal(plainName("Poké Ball"), "pokeball");
  assert.equal(editDistance("equipr", "equipe"), 1);
  assert.equal(editDistance("mohcila", "mochila"), 1, "duas letras trocadas contam como uma");
  const commands = [{ name: "equipe", aliases: ["time"] }, { name: "mochila", aliases: ["bag"] }, { name: "torneio", aliases: ["torneios"] }];
  const names = (entry: (typeof commands)[number]) => [entry.name, ...entry.aliases];
  assert.equal(closestName("equipr", commands, names)?.name, "equipe");
  assert.equal(closestName("mohcila", commands, names)?.name, "mochila");
  assert.equal(closestName("torn", commands, names)?.name, "torneio", "o único que começa assim");
  assert.equal(closestName("tim", commands, names)?.name, "equipe", "pelo atalho também");
  assert.equal(closestName("ok", commands, names), undefined, "curto demais");
  assert.equal(closestName("kkkk", commands, names), undefined);
  assert.equal(closestName("pikachy", [{ name: "pikachu" }, { name: "raichu" }], (entry) => [entry.name])?.name, "pikachu");
});
