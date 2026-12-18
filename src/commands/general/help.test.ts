import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCommandSections } from "../index.js";
import { commandCard, helpCard } from "./help.js";
import admin from "../admin/admin.js";
import evento from "../admin/evento.js";

const json = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

test(".ajuda: lista os comandos, o que dá para fazer no .jogar e um select com cada comando", () => {
  const sections = buildCommandSections();
  const card = json(helpCard(sections, ".", "123"));
  for (const command of sections.flatMap((section) => section.commands)) {
    assert.ok(card.includes("`." + command.name + "`"), command.name + " na lista");
    assert.ok(card.includes('"value":"' + command.name + '"'), command.name + " no select");
  }
  for (const feature of ["Mystery Gift", "Union Room", "Cartas", "Town Map", "Ajuda do jogo", "Outro jogador perto no mapa"]) assert.ok(card.includes(feature), feature);
  assert.ok(card.includes('"custom_id":"cmds:123"'));
  assert.ok(!card.includes("`.adm`") && !card.includes("`.evento`"), "os comandos do dono ficam de fora");
  const owner = json(helpCard(sections, ".", "123", [{ title: "Dono do bot", commands: [admin, evento] }]));
  assert.ok(owner.includes("`.adm`") && owner.includes("`.evento`") && owner.includes("Dono do bot"));
});

test(".ajuda <comando>: mostra como usar e os atalhos", () => {
  const challenge = buildCommandSections().flatMap((section) => section.commands).find((command) => command.name === "desafiar")!;
  const card = json(commandCard(challenge, "."));
  assert.ok(card.includes("`.desafiar " + challenge.usage + "`"));
  for (const alias of challenge.aliases ?? []) assert.ok(card.includes("`." + alias + "`"), alias);
});
