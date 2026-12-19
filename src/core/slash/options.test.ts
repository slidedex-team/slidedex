import assert from "node:assert/strict";
import { test } from "node:test";
import { ApplicationCommandOptionType } from "discord.js";
import { argsOf, matchChoices, optionText, readOptions, searchable, tokenize } from "./options.js";

test("barra: as opções viram grupo, subcomando e valores (usuário e canal pelo id)", () => {
  const options = readOptions([
    {
      name: "info",
      type: ApplicationCommandOptionType.Subcommand,
      value: undefined,
      options: [
        { name: "posicao", type: ApplicationCommandOptionType.Integer, value: 2 },
        { name: "jogador", type: ApplicationCommandOptionType.User, value: "100000000000000001" },
        { name: "shiny", type: ApplicationCommandOptionType.Boolean, value: false },
      ],
    },
  ]);
  assert.equal(options.subcommand, "info");
  assert.equal(options.group, undefined);
  assert.deepEqual(options.values, { posicao: 2, jogador: "100000000000000001", shiny: false });
  const grouped = readOptions([{ name: "canais", type: ApplicationCommandOptionType.SubcommandGroup, value: undefined, options: [{ name: "jogo", type: ApplicationCommandOptionType.Subcommand, value: undefined, options: [] }] }]);
  assert.equal(grouped.group, "canais");
  assert.equal(grouped.subcommand, "jogo");
});

test("barra: argsOf pula os campos vazios e mantém a ordem", () => {
  const options = { group: undefined, subcommand: "usar", values: { posicao: 1, item: "potion", vazio: "  " } };
  assert.deepEqual(argsOf(options, "item", "posicao", "vazio", "falta"), ["potion", "1"]);
  assert.equal(optionText(options, "vazio"), undefined);
});

test("barra: o texto livre se divide como no comando com ponto", () => {
  assert.deepEqual(tokenize('canais jogo "dois nomes"  x'), ["canais", "jogo", "dois nomes", "x"]);
});

test("autocompletar: sem acento e sem maiúscula, quem começa com o texto vem antes", () => {
  assert.equal(searchable("Poké Ball"), "pokeball");
  const entries = ["Super Potion", "Potion", "Poké Ball", "Antidote"];
  assert.deepEqual(matchChoices(entries, "pot", (entry) => [entry]), ["Potion", "Super Potion"]);
  assert.deepEqual(matchChoices(entries, "POKE", (entry) => [entry]), ["Poké Ball"]);
  assert.equal(matchChoices(Array.from({ length: 40 }, (_, i) => "item " + i), "", (entry) => [entry]).length, 25);
});
