import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCommandSections } from "../index.js";
import { commandCard, createHelpButton, createHelpCommand, helpCard } from "./help.js";
import admin from "../admin/admin.js";
import evento from "../admin/evento.js";
import { displayTextSize, MAX_DISPLAY_TEXT } from "../../core/slash/tip.js";
import type { Container } from "../../core/container.js";

const json = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
const OWNER = [{ title: "Dono do bot", emoji: "🛠️", commands: [admin, evento] }];
/** Índice, um grupo por página, o que tem dentro do jogo e (para o dono) a página dele. */
const pageCount = (owner: boolean) => 1 + buildCommandSections().length + 1 + (owner ? 1 : 0);
const allPages = (owner = false) => Array.from({ length: pageCount(owner) }, (_, page) => json(helpCard(buildCommandSections(), ".", "123", owner ? OWNER : [], page))).join("\n");

test(".ajuda: em páginas, com cada comando no grupo dele e no select, o que tem dentro do jogo e sem os do dono", () => {
  const sections = buildCommandSections();
  const index = json(helpCard(sections, ".", "123"));
  for (const section of sections) assert.ok(index.includes(section.title), section.title + " no índice");
  assert.ok(index.includes("`.cadastro`") && index.includes("`.jogar`"), "como começar");
  assert.ok(index.includes("Página 1 de " + pageCount(false)));
  for (const [page, section] of sections.entries()) {
    const card = json(helpCard(sections, ".", "123", [], page + 1));
    for (const command of section.commands) {
      assert.ok(card.includes("`." + command.name), command.name + " na página de " + section.title);
      assert.ok(card.includes('"value":"' + command.name + '"'), command.name + " no select");
    }
  }
  const everything = allPages();
  for (const feature of ["Mystery Gift", "Union Room", "Cartas", "Town Map", "Ajuda do jogo", "Outro jogador perto no mapa"]) assert.ok(everything.includes(feature), feature);
  assert.ok(index.includes('"custom_id":"cmds:123:g"') && index.includes('"custom_id":"cmds:123:p:1"'));
  assert.ok(!everything.includes("`.adm") && !/`\.evento(?!s)/.test(everything), "os comandos do dono ficam de fora (o .eventos dos jogadores fica)");
  assert.ok(everything.includes("`.eventos`"), "a agenda de eventos está na ajuda");
  // troca e batalha entre jogadores são só pelo jogo (Falar com no mapa e o Cable Club)
  assert.ok(!everything.includes("`.troca") && !everything.includes("`.desafiar"), "sem .troca e .desafiar");
  const owner = allPages(true);
  assert.ok(owner.includes("`.adm") && owner.includes("`.evento") && owner.includes("Dono do bot"));
  // a página pedida fora do intervalo fica na primeira ou na última
  assert.ok(json(helpCard(sections, ".", "123", [], 99)).includes("Página " + pageCount(false) + " de " + pageCount(false)));
});

test(".ajuda <comando>: mostra como usar e os atalhos", () => {
  const profile = buildCommandSections().flatMap((section) => section.commands).find((command) => command.name === "perfil")!;
  const card = json(commandCard(profile, "."));
  assert.ok(card.includes("`.perfil " + profile.usage + "`"));
  for (const alias of profile.aliases ?? []) assert.ok(card.includes("`." + alias + "`"), alias);
});

test(".ajuda: sem comandos de barra nem dicas, só os comandos com ponto", () => {
  const pages = allPages(true);
  for (const name of ["jogar", "equipe", "mochila", "perfil", "pokedex", "ranking", "ajuda"]) {
    assert.ok(pages.includes("`." + name), "." + name);
    assert.ok(!pages.includes("`/" + name), "sem /" + name);
  }
  assert.ok(!/barra|Dica/.test(pages), "sem falar de comando de barra nem dica");
  const party = buildCommandSections().flatMap((section) => section.commands).find((command) => command.name === "equipe")!;
  assert.ok(!json(commandCard(party, ".")).includes("`/"));
});

test(".ajuda: cada página e cada comando cabem no limite de texto do Discord com folga", () => {
  const sections = buildCommandSections();
  for (const extra of [[], OWNER]) {
    for (let page = 0; page < pageCount(extra.length > 0); page++) {
      const size = displayTextSize(helpCard(sections, ".", "123", extra, page).components);
      assert.ok(size <= MAX_DISPLAY_TEXT - 500, "página " + page + ": " + size);
    }
  }
  for (const command of [...sections.flatMap((section) => section.commands), admin, evento]) {
    const size = displayTextSize(commandCard(command, ".").components);
    assert.ok(size <= MAX_DISPLAY_TEXT - 150, command.name + ": " + size);
  }
});

test(".ajuda: quem abriu troca a página na mesma mensagem; outra pessoa recebe a própria ajuda só para ela", async () => {
  const handler = createHelpButton(buildCommandSections, () => OWNER);
  const container = { config: { discord: { prefix: "." } }, permissions: { isOwner: () => false } } as unknown as Container;
  const calls: { method: string; payload: { components: unknown[]; flags?: unknown } }[] = [];
  const click = (userId: string, values?: string[]) =>
    ({
      user: { id: userId },
      isStringSelectMenu: () => Boolean(values),
      values,
      update: async (payload: never) => void calls.push({ method: "update", payload }),
      reply: async (payload: never) => void calls.push({ method: "reply", payload }),
    }) as never;
  await handler.execute(click("123"), ["123", "p", "2"], container);
  assert.equal(calls[0]?.method, "update");
  assert.ok(json(calls[0]!.payload).includes("Página 3 de"));
  await handler.execute(click("123", ["1"]), ["123", "g"], container);
  assert.ok(json(calls[1]!.payload).includes("Página 2 de"));
  await handler.execute(click("456"), ["123", "p", "1"], container);
  assert.equal(calls[2]?.method, "reply");
  assert.ok(json(calls[2]!.payload).includes('"custom_id":"cmds:456:g"'), "a ajuda de quem clicou é dela");
  await handler.execute(click("456", ["equipe"]), ["123", "c"], container);
  assert.ok(json(calls[3]!.payload).includes("`.equipe"));
  // mensagens antigas (cmds:<id> com o comando no select) continuam abrindo o comando
  await handler.execute(click("456", ["perfil"]), ["123"], container);
  assert.ok(json(calls[4]!.payload).includes("`.perfil"));
});

test(".ajuda <não é comando>: diz que não conhece e sugere perguntar ao Professor Oak", async () => {
  const help = createHelpCommand(buildCommandSections);
  const container = { config: { discord: { prefix: "." } }, permissions: { isOwner: () => false } } as unknown as Container;
  const replies: { content?: string; components: unknown[] }[] = [];
  const message = { author: { id: "123" }, reply: async (payload: never) => void replies.push(payload) };
  await help.execute({ message, args: ["bicicleta"], prefix: ".", container } as never);
  assert.match(replies[0]!.content ?? "", /Não conheço o comando \*\*bicicleta\*\*/);
  assert.ok(replies[0]!.content?.includes("`.oak <sua pergunta>`"));
  await help.execute({ message, args: ["oak"], prefix: ".", container } as never);
  await help.execute({ message, args: ["**a**"], prefix: ".", container } as never);
  assert.match(replies[2]!.content ?? "", /Não conheço o comando \*\*a\*\*\./, "o texto digitado não quebra o negrito");
  assert.ok(json(replies[1] as never).includes("`.oak <pergunta>`"), "o .oak tem o cartão dele");
});
