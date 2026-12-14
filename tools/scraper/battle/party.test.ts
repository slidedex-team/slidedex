import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPartyPalette, parseU8Arrays } from "./party.js";

test("parseU8Arrays lê as tabelas de paleta do party_menu.h", () => {
  const arrays = parseU8Arrays(`// Palette offsets
static const u8 sPartyBoxPalOffsets1[] = {4, 5, 6};
static const u8 sGenderMalePalIds[] = {59, 60}; // comentário
static const u8 *const sActionStringTable[] = { gText_A };`);
  assert.deepEqual(arrays.get("sPartyBoxPalOffsets1"), [4, 5, 6]);
  assert.deepEqual(arrays.get("sGenderMalePalIds"), [59, 60]);
  assert.equal(arrays.size, 2);
});

test("applyPartyPalette copia palBuffer[id] para a cor offset da janela (LOAD_PARTY_BOX_PAL)", () => {
  const palBuffer = Array.from({ length: 32 }, (_, i) => [i, i, i] as [number, number, number]);
  const base = palBuffer.slice(0, 16);
  const out = applyPartyPalette(base, palBuffer, [[20, 21], [4, 5]]);
  assert.deepEqual(out[4], [20, 20, 20]);
  assert.deepEqual(out[5], [21, 21, 21]);
  assert.deepEqual(out[6], [6, 6, 6]);
  assert.deepEqual(base[4], [4, 4, 4]);
});
