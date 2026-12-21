import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../gamedata/GameData.js";
import { MARTS, premierBallBonus, sellPrice } from "./catalog.js";

test("todo item das lojas existe nos dados e tem preço", async () => {
  const data = await GameData.load();
  for (const sections of Object.values(MARTS)) {
    for (const item of sections.flatMap((section) => section.items)) {
      const found = data.item(item);
      assert.ok(found, item);
      assert.ok(found.price > 0, item);
    }
  }
});

test("regras de compra e venda da Gen 3", () => {
  assert.equal(sellPrice(200), 100);
  assert.equal(sellPrice(2100), 1050);
  assert.equal(premierBallBonus("emerald", "poke-ball", 10), 1);
  assert.equal(premierBallBonus("ruby-sapphire", "poke-ball", 25), 1);
  assert.equal(premierBallBonus("emerald", "poke-ball", 9), 0);
  assert.equal(premierBallBonus("emerald", "great-ball", 10), 0);
  // FireRed/LeafGreen: sem brinde (pokefirered shop.c:995)
  assert.equal(premierBallBonus("firered-leafgreen", "poke-ball", 10), 0);
});
