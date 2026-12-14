import assert from "node:assert/strict";
import { test } from "node:test";
import { expandCardTilemap } from "./scrapeTrainerCard.js";

test("expandCardTilemap copia o tilemap 30x20 para o buffer 32x20 como DrawCardFrontOrBack", () => {
  const source = new Uint8Array(1200);
  for (let i = 0; i < 600; i++) {
    source[i * 2] = i & 0xff;
    source[i * 2 + 1] = i >> 8;
  }
  const out = expandCardTilemap(source);
  const entry = (x: number, y: number) => out[(y * 32 + x) * 2]! | (out[(y * 32 + x) * 2 + 1]! << 8);
  assert.equal(out.length, 32 * 20 * 2);
  assert.equal(entry(0, 0), 0);
  assert.equal(entry(29, 0), 29);
  assert.equal(entry(0, 1), 30);
  assert.equal(entry(29, 19), 599);
  // colunas 30 e 31 recebem ptr[0]
  assert.equal(entry(30, 5), 0);
  assert.equal(entry(31, 19), 0);
  assert.throws(() => expandCardTilemap(new Uint8Array(10)));
});
