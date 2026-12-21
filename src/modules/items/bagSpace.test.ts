import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../gamedata/GameData.js";
import { BAG_POCKET_SLOTS, bagFullCantTakeMessage, bagHasSpace, pocketSlotsUsed } from "./bagSpace.js";

const data = await GameData.load();
const pocketItems = (pocket: string) => data.allItems.filter((item) => item.pocket === pocket).map((item) => item.name);
const fill = (pocket: string, count: number, quantity = 1) => Object.fromEntries(pocketItems(pocket).slice(0, count).map((name) => [name, quantity]));

test("mochila: os espaços de cada bolso do FRLG (include/constants/global.h:36-40)", () => {
  assert.deepEqual(BAG_POCKET_SLOTS, { items: 42, "key-items": 30, "poke-balls": 13, "tm-hm": 58, berries: 43 });
});

test("mochila: um tipo novo precisa de espaço no bolso; o que já está só cabe até 999 (CheckBagHasSpace, item.c:167)", () => {
  const items = pocketItems("items");
  const bag = fill("items", 42, 5);
  assert.equal(pocketSlotsUsed(data, bag, "items"), 42);
  assert.equal(bagHasSpace(data, bag, items[42]!, 1), false, "43º tipo no bolso de Itens não entra");
  assert.equal(bagHasSpace(data, bag, items[0]!, 994), true, "o mesmo item até 999");
  assert.equal(bagHasSpace(data, bag, items[0]!, 995), false);
  // outro bolso não divide os espaços
  assert.equal(bagHasSpace(data, bag, "oran-berry", 1), true);
  const keys = fill("key-items", 30);
  assert.equal(bagHasSpace(data, keys, pocketItems("key-items")[30]!, 1), false, "itens-chave: 30");
  const tms = fill("tm-hm", 58);
  assert.equal(Object.keys(tms).length, 58);
  assert.equal(bagHasSpace(data, tms, "poke-ball", 1), true);
});

test("mochila: quem já passou do limite não perde nada; só não entra tipo novo até sobrar espaço", () => {
  const items = pocketItems("items");
  const bag = fill("items", 45);
  assert.equal(Object.keys(bag).length, 45);
  assert.equal(bagHasSpace(data, bag, items[46]!, 1), false);
  assert.equal(bagHasSpace(data, bag, items[0]!, 1), true, "aumentar uma pilha que já existe continua valendo");
  for (const name of items.slice(0, 4)) delete bag[name];
  assert.equal(bagHasSpace(data, bag, items[46]!, 1), true, "com 41 tipos sobra um espaço");
});

test("mochila cheia ao tirar o item do Pokémon: o nome é o do bolso (BufferBagFullCantTakeItemMessage)", () => {
  assert.equal(bagFullCantTakeMessage(data, "potion"), "A mochila está cheia. O item do Pokémon não pôde ser retirado.");
  assert.equal(bagFullCantTakeMessage(data, "oran-berry"), "A Berry Pouch está cheia. O item do Pokémon não pôde ser retirado.");
});
