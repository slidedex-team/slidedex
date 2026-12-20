import assert from "node:assert/strict";
import { test } from "node:test";
import { EmojiRegistry } from "../../src/modules/emojis/EmojiRegistry.js";
import { needsPixelArt, pixelEmojiName } from "../../src/modules/emojis/pixel.js";
import { outline, pixelize, PIXEL_SIZE, sourceEmojis } from "./pixelEmojis.js";

test("emojis em pixel: todo emoji do código tem o desenho no bot (rode npm run emojis:setup -- --only pixel ao usar um novo)", async () => {
  const registry = await EmojiRegistry.load();
  const emojis = await sourceEmojis();
  assert.ok(emojis.length > 100);
  const missing = emojis.filter((emoji) => !registry.pixel(emoji)).map((emoji) => emoji + " (" + pixelEmojiName(emoji) + (needsPixelArt(emoji) ? "" : ", do jogo") + ")");
  assert.deepEqual(missing, []);
});

test("emojis em pixel: cores chapadas, 16 px com o contorno escuro e transparente fora", () => {
  // um quadrado vermelho de 64 px com a borda de 2 px num vermelho mais claro (o meio-termo que o encolhimento criaria)
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 4; y < 60; y++) for (let x = 4; x < 60; x++) data.set(x < 6 || y < 6 || x > 57 || y > 57 ? [250, 120, 120, 255] : [220, 40, 40, 255], (y * size + x) * 4);
  const art = pixelize({ width: size, height: size, data });
  assert.equal(art.width, PIXEL_SIZE + 2);
  const at = (x: number, y: number) => [...art.data.subarray((y * art.width + x) * 4, (y * art.width + x) * 4 + 4)];
  assert.deepEqual(at(9, 9), [220, 40, 40, 255]);
  assert.deepEqual(at(0, 9), [40, 40, 48, 255], "o contorno");
  assert.deepEqual(at(0, 0), [0, 0, 0, 0], "o canto fica vazio");
  const colors = new Set<string>();
  for (let i = 0; i < art.data.length; i += 4) if (art.data[i + 3]) colors.add(art.data.subarray(i, i + 3).join(","));
  assert.ok(colors.size <= 3, "sem as cores do meio: " + [...colors].join(" "));
  const dark = outline({ width: 3, height: 3, data: new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 10, 10, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) });
  assert.equal(dark.data[0 * 4 + 3], 0, "o 3x3: o canto não");
  assert.equal(dark.data[1 * 4 + 3], 255, "o de cima do pixel ganha contorno");
});
