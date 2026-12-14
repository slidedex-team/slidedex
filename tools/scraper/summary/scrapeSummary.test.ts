import assert from "node:assert/strict";
import { test } from "node:test";
import { encode4bpp, parseIncStrings, parseNoFlipSpecies } from "./scrapeSummary.js";

test("encode4bpp grava 32 bytes por tile com o pixel da esquerda no nibble baixo", () => {
  const tile = new Uint8Array(64);
  tile[0] = 1;
  tile[1] = 2;
  tile[62] = 0xf;
  tile[63] = 0x3;
  const out = encode4bpp([tile, new Uint8Array(64)]);
  assert.equal(out.length, 64);
  assert.equal(out[0], 0x21);
  assert.equal(out[31], 0x3f);
  assert.ok(out.subarray(32).every((byte) => byte === 0));
});

test("parseNoFlipSpecies lista as espécies com noFlip = TRUE em gSpeciesInfo", () => {
  const source = `
const struct SpeciesInfo gSpeciesInfo[] =
{
    [SPECIES_BULBASAUR] = { .baseHP = 45, .noFlip = FALSE, },
    [SPECIES_POLIWAG] =
    {
        .baseHP = 40,
        .noFlip = TRUE,
    },
    [SPECIES_UNOWN] = { .baseHP = 48, .noFlip = TRUE },
};
`;
  assert.deepEqual(parseNoFlipSpecies(source), ["SPECIES_POLIWAG", "SPECIES_UNOWN"]);
});

test("parseIncStrings junta as linhas .string de cada rótulo e troca \\n/\\l/\\p por quebra de linha", () => {
  const source = [
    "gText_HighlyAppealingMove::",
    '\t.string "A highly appealing move.$"',
    "",
    "gText_UserMoreEasilyStartled:",
    '\t.string "After this move, the user is\\n"',
    '\t.string "more easily startled.$"',
  ].join("\n");
  const strings = parseIncStrings(source);
  assert.equal(strings.get("gText_HighlyAppealingMove"), "A highly appealing move.");
  assert.equal(strings.get("gText_UserMoreEasilyStartled"), "After this move, the user is\nmore easily startled.");
});
