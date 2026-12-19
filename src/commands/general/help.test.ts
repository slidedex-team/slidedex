import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCommandSections } from "../index.js";
import { commandCard, helpCard } from "./help.js";
import { displayTextSize, MAX_DISPLAY_TEXT } from "../../core/slash/tip.js";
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
  // troca e batalha entre jogadores são só pelo jogo (Falar com no mapa e o Cable Club)
  assert.ok(!card.includes("`.troca") && !card.includes("`.desafiar"), "sem .troca e .desafiar");
  const owner = json(helpCard(sections, ".", "123", [{ title: "Dono do bot", commands: [admin, evento] }]));
  assert.ok(owner.includes("`.adm`") && owner.includes("`.evento`") && owner.includes("Dono do bot"));
});

test(".ajuda <comando>: mostra como usar e os atalhos", () => {
  const profile = buildCommandSections().flatMap((section) => section.commands).find((command) => command.name === "perfil")!;
  const card = json(commandCard(profile, "."));
  assert.ok(card.includes("`.perfil " + profile.usage + "`"));
  for (const alias of profile.aliases ?? []) assert.ok(card.includes("`." + alias + "`"), alias);
});

test(".ajuda: os comandos de barra aparecem como principal, com os subcomandos e o jeito com ponto", () => {
  const sections = buildCommandSections();
  const card = json(helpCard(sections, ".", "123"));
  for (const name of ["/jogar", "/equipe", "/mochila", "/perfil", "/pokedex", "/ranking", "/ajuda"]) assert.ok(card.includes("`" + name + "`"), name);
  assert.ok(card.includes("`/cadastro`") && card.includes("só para você"));
  const party = sections.flatMap((section) => section.commands).find((command) => command.name === "equipe")!;
  const detail = json(commandCard(party, "."));
  for (const line of ["`/equipe info [posicao:]`", "`/equipe lider posicao:`", "`/equipe posicao de: para:`", "Com ponto: `.equipe"]) assert.ok(detail.includes(line), line);
});

test(".ajuda: o cartão (também o do dono) cabe no limite de texto do Discord com folga para a dica", () => {
  const sections = buildCommandSections();
  for (const extra of [[], [{ title: "Dono do bot", commands: [admin, evento] }]]) {
    const size = displayTextSize(helpCard(sections, ".", "123", extra).components);
    assert.ok(size <= MAX_DISPLAY_TEXT - 150, "texto do cartão: " + size);
  }
  for (const command of [...sections.flatMap((section) => section.commands), admin, evento]) {
    const size = displayTextSize(commandCard(command, ".").components);
    assert.ok(size <= MAX_DISPLAY_TEXT - 150, command.name + ": " + size);
  }
});
