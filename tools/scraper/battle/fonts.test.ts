import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCharmap, parseGlyphWidths } from "./fonts.js";
import { parseMonPicCoords } from "./picCoords.js";

test("parseCharmap pega só o bloco latino e o apóstrofo escapado", () => {
  const map = parseCharmap("' '         = 00\n'é'         = 1B\n'\\''        = B4\n'A'         = BB\n@ comentário\n'あ' = 01\n'A' = 01\n");
  assert.deepEqual(map, { " ": 0, é: 0x1b, "'": 0xb4, A: 0xbb });
});

test("parseGlyphWidths lê o array de larguras", () => {
  assert.deepEqual(parseGlyphWidths("static const u8 sW[] = {\n 5, 6, // x\n 3 };", "sW"), [5, 6, 3]);
});

test("parseMonPicCoords mapeia SPECIES_* para o número da Pokédex nacional", () => {
  const coords = parseMonPicCoords({
    pokedex: "enum {\n NATIONAL_DEX_NONE,\n NATIONAL_DEX_BULBASAUR,\n NATIONAL_DEX_UNOWN = 201,\n NATIONAL_DEX_CASTFORM = 351,\n};",
    front: "const struct MonCoords gMonFrontPicCoords[] = {\n [SPECIES_BULBASAUR] = { .size = MON_COORDS_SIZE(40, 40), .y_offset = 16 },\n [SPECIES_UNOWN_QMARK] = { .size = 1, .y_offset = 13 },\n};",
    back: "const struct MonCoords gMonBackPicCoords[] = {\n [SPECIES_BULBASAUR] =\n {\n .size = MON_COORDS_SIZE(64, 40),\n .y_offset = 13,\n },\n};",
    elevation: "const u8 gEnemyMonElevation[NUM_SPECIES] = { [SPECIES_BULBASAUR] = 2, };",
    animMons: "const struct MonCoords gCastformFrontSpriteCoords[NUM_CASTFORM_FORMS] = { [CASTFORM_FIRE] = { .size = 1, .y_offset = 9 }, };\nstatic const u8 sCastformElevations[NUM_CASTFORM_FORMS] = { [CASTFORM_NORMAL] = 13, };\nstatic const u8 sCastformBackSpriteYCoords[NUM_CASTFORM_FORMS] = { [CASTFORM_NORMAL] = 0, };",
  });
  assert.deepEqual(coords.front, { "1": 16, "201-question": 13, "351-sunny": 9 });
  assert.deepEqual(coords.back, { "1": 13, "351-default": 0 });
  assert.deepEqual(coords.elevation, { "1": 2, "351-default": 13 });
});
