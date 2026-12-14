import assert from "node:assert/strict";
import { test } from "node:test";
import { emojiNameFor, parseItemIconTable } from "./upload-item-emojis.js";

test("parseItemIconTable resolve ícone e paleta de cada item", () => {
  const header = [
    'const u32 gItemIcon_Potion[] = INCGFX_U32("graphics/items/icons/potion.png", ".4bpp.lz");',
    'const u32 gItemIconPalette_SuperPotion[] = INCGFX_U32("graphics/items/icon_palettes/super_potion.pal", ".gbapal.lz");',
  ].join("\n");
  const table = parseItemIconTable(header, "    [ITEM_SUPER_POTION] = {gItemIcon_Potion, gItemIconPalette_SuperPotion},");
  assert.deepEqual(table.get("ITEM_SUPER_POTION"), { icon: "graphics/items/icons/potion.png", palette: "graphics/items/icon_palettes/super_potion.pal" });
});

test("emojiNameFor segue o padrão dos servidores host", () => {
  assert.equal(emojiNameFor("poke-ball"), "pokeball");
  assert.equal(emojiNameFor("rm-1-key"), "keytoroom1");
});
