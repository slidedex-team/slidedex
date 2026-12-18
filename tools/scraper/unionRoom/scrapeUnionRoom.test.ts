import assert from "node:assert/strict";
import { test } from "node:test";
import { lz77Decompress } from "./scrapeUnionRoom.js";

test("LZ77UnCompWram: literais e cópia para trás (o bg.bin da tela sem fio vem comprimido)", () => {
  const stream = new Uint8Array([0x10, 6, 0, 0, 0b0001_0000, 0x41, 0x42, 0x43, 0x00, 0x02]);
  assert.equal(Buffer.from(lz77Decompress(stream)).toString("latin1"), "ABCABC");
  // sem o cabeçalho 0x10 o arquivo já está descomprimido
  const raw = new Uint8Array([1, 2, 3]);
  assert.equal(lz77Decompress(raw), raw);
});
