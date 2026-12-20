import assert from "node:assert/strict";
import { test } from "node:test";
import { clip, closestName, editDistance, plainName } from "./text.js";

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

test("clip: corta a descrição do menu sem partir palavra", () => {
  assert.equal(clip("curto"), "curto");
  const long = "O pódio ganha prêmios toda semana e quem fica entre os dez primeiros ganha um título especial no perfil do site";
  const cut = clip(long);
  assert.ok(cut.length <= 100 && cut.endsWith("…"));
  assert.ok(long.startsWith(cut.slice(0, -1)) && long[cut.length - 1] === " ", "termina numa palavra inteira: " + cut);
});
