import assert from "node:assert/strict";
import { test } from "node:test";
import { itemEmojiName } from "../../src/modules/emojis/EmojiRegistry.js";
import { parseItemIconTable, sharedItemEmojiName } from "./emojiImages.js";

test("parseItemIconTable resolve ícone e paleta de cada item", () => {
  const header = [
    'const u32 gItemIcon_Potion[] = INCGFX_U32("graphics/items/icons/potion.png", ".4bpp.lz");',
    'const u32 gItemIconPalette_SuperPotion[] = INCGFX_U32("graphics/items/icon_palettes/super_potion.pal", ".gbapal.lz");',
  ].join("\n");
  const table = parseItemIconTable(header, "    [ITEM_SUPER_POTION] = {gItemIcon_Potion, gItemIconPalette_SuperPotion},");
  assert.deepEqual(table.get("ITEM_SUPER_POTION"), { icon: "graphics/items/icons/potion.png", palette: "graphics/items/icon_palettes/super_potion.pal" });
});

test("parseItemIconTable ignora o ponto de interrogação (item sem ícone naquele jogo)", () => {
  const header = [
    'const u32 gItemIcon_QuestionMark[] = INCBIN_U32("graphics/items/icons/question_mark.4bpp.lz");',
    'const u32 gItemIconPalette_QuestionMark[] = INCBIN_U32("graphics/items/icon_palettes/question_mark.gbapal.lz");',
  ].join("\n");
  assert.equal(parseItemIconTable(header, "[ITEM_MAGMA_EMBLEM] = {gItemIcon_QuestionMark, gItemIconPalette_QuestionMark},").size, 0);
});

test("nomes dos emojis de item: um por item, e os discos de TM/HM um por tipo", () => {
  assert.equal(itemEmojiName("poke-ball"), "i_poke_ball");
  assert.equal(itemEmojiName("rm-1-key"), "i_rm_1_key");
  assert.ok(itemEmojiName("a".repeat(40)).length <= 32);
  assert.equal(sharedItemEmojiName("graphics/items/icon_palettes/fire_tm_hm.pal"), "i_tm_fire");
  assert.equal(sharedItemEmojiName("graphics/items/icon_palettes/potion.pal"), undefined);
});
