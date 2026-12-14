import assert from "node:assert/strict";
import { test } from "node:test";
import { parseJascPalette, renderTilemap, screenEntry } from "./gba.js";
import { parseTrainerFrontPics, rgb5 } from "./scrapeBattleAssets.js";

test("parseJascPalette divide em bancos de 16 cores", () => {
  const colors = Array.from({ length: 32 }, (_, i) => `${i} 0 0`).join("\n");
  const banks = parseJascPalette(`JASC-PAL\n0100\n32\n${colors}\n`);
  assert.equal(banks.length, 2);
  assert.deepEqual(banks[1]![0], [16, 0, 0]);
});

test("screenEntry segue os blocos de 32x32 do GBA", () => {
  const map = new Uint8Array(64 * 32 * 2);
  map[1024 * 2] = 7;
  assert.equal(screenEntry(map, 64, 32, 0), 7);
  assert.equal(screenEntry(map, 64, 0, 0), 0);
});

test("renderTilemap aplica flip horizontal, paleta e transparência do índice 0", () => {
  const tile = new Uint8Array(64);
  tile[0] = 1;
  const map = new Uint8Array(2);
  map[0] = 0;
  map[1] = 0x04 | (2 << 4);
  const image = renderTilemap({ tiles: [tile], tilemap: map, widthTiles: 1, heightTiles: 1, palettes: (slot) => (slot === 2 ? [[0, 0, 0], [255, 0, 0]] as never : undefined) });
  assert.deepEqual([...image.data.subarray(7 * 4, 8 * 4)], [255, 0, 0, 255]);
  assert.equal(image.data[3], 0);
});

test("rgb5 converte cores de 5 bits como as paletas do decomp", () => {
  assert.deepEqual(rgb5([31, 27, 26]), [255, 222, 213]);
});

test("parseTrainerFrontPics junta imagem e paleta pelo símbolo (FRLG e Emerald)", () => {
  const header = [
    'const u32 gTrainerFrontPic_LeaderBrock[] = INCBIN_U32("graphics/trainers/front_pics/leader_brock_front_pic.4bpp.lz");',
    'const u32 gTrainerPalette_LeaderBrock[] = INCBIN_U32("graphics/trainers/palettes/leader_brock.gbapal.lz");',
    'const u32 gTrainerFrontPic_Hiker[] = INCGFX_U32("graphics/trainers/front_pics/hiker.png", ".4bpp.lz");',
    'const u32 gTrainerPalette_Hiker[] = INCGFX_U32("graphics/trainers/front_pics/hiker.png", ".gbapal.lz");',
  ].join("\n");
  assert.deepEqual(parseTrainerFrontPics(header), [
    { id: "leader-brock", png: "graphics/trainers/front_pics/leader_brock_front_pic.png", palette: { pal: "graphics/trainers/palettes/leader_brock.pal" } },
    { id: "hiker", png: "graphics/trainers/front_pics/hiker.png", palette: { png: "graphics/trainers/front_pics/hiker.png" } },
  ]);
});
