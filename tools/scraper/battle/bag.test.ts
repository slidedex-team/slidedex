import assert from "node:assert/strict";
import { test } from "node:test";
import { parseImportantItems, parseItemIconGraphics, parseItemIconTable } from "./bag.js";

test("parseItemIconGraphics aceita INCBIN (FRLG) e INCGFX (Emerald)", () => {
  const files = parseItemIconGraphics(`const u32 gItemIcon_Potion[] = INCBIN_U32("graphics/items/icons/potion.4bpp.lz");
const u32 gItemIconPalette_Potion[] = INCGFX_U32("graphics/items/icon_palettes/potion.pal", ".gbapal.lz");`);
  assert.equal(files.get("gItemIcon_Potion"), "graphics/items/icons/potion.png");
  assert.equal(files.get("gItemIconPalette_Potion"), "graphics/items/icon_palettes/potion.pal");
});

test("parseItemIconTable lê [ITEM_X] e a seta de retorno [ITEMS_COUNT]", () => {
  const rows = parseItemIconTable(`    [ITEM_NONE] = {gItemIcon_QuestionMark, gItemIconPalette_QuestionMark},
    [ITEMS_COUNT]         = {gItemIcon_ReturnToFieldArrow, gItemIconPalette_ReturnToFieldArrow},`);
  assert.deepEqual(rows.map((row) => row.constant), ["ITEM_NONE", "ITEMS_COUNT"]);
  assert.equal(rows[1]!.icon, "gItemIcon_ReturnToFieldArrow");
});

test("parseImportantItems: importance em items.h (Emerald) e items.json (FRLG)", () => {
  const c = `const struct Item gItems[] = {
    [ITEM_POTION] = { .name = _("POTION"), .importance = 0, },
    [ITEM_MACH_BIKE] = { .name = _("MACH BIKE"), .importance = 1, },
};`;
  assert.deepEqual([...parseImportantItems(c, "c")], ["ITEM_MACH_BIKE"]);
  const json = JSON.stringify({ items: [{ itemId: "ITEM_POTION", importance: 0 }, { itemId: "ITEM_HM01", importance: 1 }] });
  assert.deepEqual([...parseImportantItems(json, "json")], ["ITEM_HM01"]);
});
