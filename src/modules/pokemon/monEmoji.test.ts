import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { monMention, withMonEmojis } from "./monEmoji.js";

const container = {
  gameData: { allSpecies: [{ displayName: "Pikachu", dex: 25 }, { displayName: "Raichu", dex: 26 }, { displayName: "Pidgey", dex: 16 }] },
  emojis: { pokemon: (dex: number) => ({ 25: "<:pikachu:1>", 26: "<:raichu:2>", 16: "<:pidgey:3>" })[dex] ?? "" },
} as unknown as Container;

test("nome de Pokémon em negrito ganha o emoji: espécie, apelido, inimigo e selvagem, sem repetir", () => {
  assert.equal(withMonEmojis(container, "**Pikachu** usou **Thunderbolt**!"), "<:pikachu:1> **Pikachu** usou **Thunderbolt**!");
  assert.equal(withMonEmojis(container, "**Pidgey inimigo** desmaiou!"), "<:pidgey:3> **Pidgey inimigo** desmaiou!");
  assert.equal(withMonEmojis(container, "Um **Pidgey** selvagem apareceu!"), "Um <:pidgey:3> **Pidgey** selvagem apareceu!");
  assert.equal(withMonEmojis(container, "Vai! **Sparky**!", { Sparky: 25 }), "Vai! <:pikachu:1> **Sparky**!");
  assert.equal(withMonEmojis(container, "<:pikachu:1> **Pikachu** já tem"), "<:pikachu:1> **Pikachu** já tem");
  assert.equal(withMonEmojis(container, "Você derrotou **Marinheiro Alberto**!"), "Você derrotou **Marinheiro Alberto**!");
});

test("evolução: o emoji do antigo e o do novo", () => {
  assert.equal("Seu " + monMention(container, 25, "Sparky") + " evoluiu para " + monMention(container, 26, "Raichu") + "!", "Seu <:pikachu:1> **Sparky** evoluiu para <:raichu:2> **Raichu**!");
});
