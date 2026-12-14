import assert from "node:assert/strict";
import { test } from "node:test";
import { allHpBarEmojis, hpBarEmojiNames } from "./hpBarEmojis.js";

test("barra de HP em emojis segue os pixels e as cores da batalha", () => {
  assert.deepEqual(hpBarEmojiNames(18, 18), ["hp_label", "hp_a8g", "hp_b16g", "hp_b16g", "hp_c8g"]);
  assert.deepEqual(hpBarEmojiNames(0, 18), ["hp_label", "hp_a0", "hp_b0", "hp_b0", "hp_c0"]);
  assert.deepEqual(hpBarEmojiNames(5, 18), ["hp_label", "hp_a8y", "hp_b5y", "hp_b0", "hp_c0"]);
  assert.deepEqual(hpBarEmojiNames(1, 500), ["hp_label", "hp_a1r", "hp_b0", "hp_b0", "hp_c0"]);
});

test("todos os nomes de emoji existem e são únicos", () => {
  const all = allHpBarEmojis().map((emoji) => emoji.name);
  assert.equal(new Set(all).size, all.length);
  for (let hp = 0; hp <= 200; hp++) for (const name of hpBarEmojiNames(hp, 200)) assert.ok(all.includes(name), name);
  assert.ok(all.every((name) => /^\w{2,32}$/.test(name)));
});
