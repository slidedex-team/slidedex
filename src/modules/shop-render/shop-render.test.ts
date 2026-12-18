import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import type { RgbaImage } from "../battle-render/image.js";
import { sceneObjects } from "../campaign/script.js";
import { newGame } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { composeShopScreen, renderShopScreen, shopListTop, type ShopItem, type ShopScreen } from "./index.js";

const world = loadWorld();
const state = newGame();
state.map = "MAP_PEWTER_CITY_MART";
state.player = { x: 4, y: 3, facing: "left", elevation: 3 };
const scene = { map: state.map, player: { x: 4, y: 3, facing: "left" as const }, objects: sceneObjects(world, state) };
const items: ShopItem[] = ["Poké Ball", "Potion", "Escape Rope", "Antidote", "Burn Heal", "Awakening", "Repel"].map((displayName, index) => ({
  name: displayName.toLowerCase().replace(/[^a-z]+/g, "-"),
  displayName,
  price: 100 + index * 50,
  description: "Descrição de " + displayName + ".",
}));
const screen = (cursor: number): ShopScreen => ({ world, scene, female: false, money: 3075, items, cursor });

function sameRegion(a: RgbaImage, b: RgbaImage, x: number, y: number, width: number, height: number): boolean {
  for (let py = y; py < y + height; py++) {
    const start = (py * a.width + x) * 4;
    if (Buffer.compare(Buffer.from(a.data.subarray(start, start + width * 4)), Buffer.from(b.data.subarray(start, start + width * 4))) !== 0) return false;
  }
  return true;
}

test("loja: a lista mostra 6 linhas e só rola quando o cursor passa da quinta", () => {
  const total = items.length + 1;
  assert.equal(shopListTop(0, total), 0);
  assert.equal(shopListTop(4, total), 0);
  assert.equal(shopListTop(5, total), 1);
  assert.equal(shopListTop(total - 1, total), total - 6);
  assert.equal(shopListTop(2, 3), 0);
});

test("loja: 240x160 ampliada 3x", async () => {
  const meta = await sharp(await renderShopScreen(screen(0))).metadata();
  assert.deepEqual([meta.width, meta.height], [720, 480]);
});

test("loja: sem o CANCELAR (padrão) o cursor do fim fica no último item e a loja vazia não tem \"Sair da loja.\"", async () => {
  const [end, last, cancel] = await Promise.all([composeShopScreen(screen(items.length)), composeShopScreen(screen(items.length - 1)), composeShopScreen({ ...screen(items.length), cancel: true })]);
  assert.ok(sameRegion(end, last, 0, 0, 240, 160), "cursor além da lista = último item");
  assert.ok(!sameRegion(end, cancel, 88, 8, 136, 96), "com cancel: true a linha CANCELAR volta");
  const [empty, emptyCancel, blank] = await Promise.all([
    composeShopScreen({ ...screen(0), items: [] }),
    composeShopScreen({ ...screen(0), items: [], cancel: true }),
    composeShopScreen({ ...screen(0), items: [{ ...items[0]!, description: "" }] }),
  ]);
  assert.ok(sameRegion(empty, blank, 40, 112, 200, 48), "descrição vazia, sem o \"Sair da loja.\"");
  assert.ok(!sameRegion(empty, emptyCancel, 0, 112, 240, 48));
  assert.ok(!sameRegion(empty, emptyCancel, 88, 8, 136, 96), "lista vazia sem a linha CANCELAR");
});

test("loja: mover o cursor muda a lista e a descrição, mas não o balcão nem o dinheiro", async () => {
  const [first, second] = await Promise.all([composeShopScreen(screen(0)), composeShopScreen(screen(1))]);
  assert.ok(sameRegion(first, second, 0, 0, 80, 104), "o pedaço do mapa e a caixa de dinheiro ficam iguais");
  assert.ok(!sameRegion(first, second, 88, 8, 136, 96), "o cursor anda na lista");
  assert.ok(!sameRegion(first, second, 40, 112, 200, 48), "a descrição troca de item");
});
