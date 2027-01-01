import assert from "node:assert/strict";
import { test } from "node:test";
import { installLiteralNames, literalPayload, literalUnderscores, plainName } from "./literalNames.js";

test("nome com _ aparece inteiro: não vira sublinhado nem itálico", () => {
  assert.equal(literalUnderscores("> Pode escolher, __ash__!"), "> Pode escolher, \\_\\_ash\\_\\_!");
  assert.equal(literalUnderscores("**_leaf_** e joao_silva"), "**\\_leaf\\_** e joao\\_silva");
  assert.equal(literalUnderscores("\\_já\\_"), "\\_já\\_");
});

test("apelido do servidor com símbolo de formatação: só o nome, e Treinador se não sobrar nada", () => {
  assert.equal(plainName("*~Ana~*"), "Ana");
  assert.equal(plainName("||José da Silva||"), "José da Silva");
  assert.equal(plainName("joao_silva 🔥"), "joao_silva 🔥");
  assert.equal(plainName("***"), "Treinador");
});

test("emoji do app, menção, código e link ficam como estão", () => {
  for (const text of ["<:npc_blue:1582541146851381338> oi", "<t:1:R> <@123>", "\x60.adm canais_x\x60", "[site](https://slidedex.site/a_b_c)", "\x60\x60\x60\na_b\n\x60\x60\x60"]) assert.equal(literalUnderscores(text), text);
});

test("na saída: o texto e o cartão mudam; rótulo, custom_id e janela não", async () => {
  const sent: { body?: unknown }[] = [];
  const rest = { queueRequest: async (request: { body?: unknown }) => void sent.push(request) };
  installLiteralNames(rest as never);
  const row = { type: 1, components: [{ type: 2, label: "_a_", custom_id: "x:_a_" }] };
  await rest.queueRequest({ fullRoute: "/channels/1/messages", body: { content: "_a_", components: [{ type: 17, components: [{ type: 9, components: [{ type: 10, content: "_a_" }] }, row] }] } } as never);
  assert.deepEqual(sent[0]!.body, { content: "\\_a\\_", components: [{ type: 17, components: [{ type: 9, components: [{ type: 10, content: "\\_a\\_" }] }, row] }] });
  const modal = { type: 9, data: { title: "_a_", components: [] } };
  assert.deepEqual(literalPayload(modal, "/interactions/1/t/callback"), modal);
  assert.deepEqual(literalPayload({ type: 7, data: { content: "_a_" } }, "/interactions/1/t/callback"), { type: 7, data: { content: "\\_a\\_" } });
});

test("se os escapes passarem do limite do Discord, o texto vai como estava", () => {
  const long = "_".repeat(1500);
  assert.deepEqual(literalPayload({ content: long }, "/channels/1/messages"), { content: long });
});
