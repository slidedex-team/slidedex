import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { composite, crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderSprite, renderTilemap, sliceTiles, tilesToImage, type Palette, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Sistema de armazenamento do FRLG (src/pokemon_storage_system_*.c do pokefirered), em camadas:
 * - bg.png: BG3 (sScrollingBg) com o BG1 (sMenu_Tilemap, gPokeStorageMenu_Gfx a partir do tile 0x100);
 * - pkmn-data.png: sPkmnData_Tilemap (8x4): linhas 0-1 com Pokémon na tela, 2-3 sem;
 * - party.png: gPokeStoragePartyMenu_Tilemap (12x22) e slot-filled/slot-empty.png (4x3, SetPartySlotTilemap);
 * - close.png: sCloseBoxButton_Tilemap (9x4): linhas 0-1 normal, 2-3 com o cursor;
 * - wallpapers/<n>.png: os 16 papéis de parede (20x18) na ordem de sWallpapers;
 * - cursor.png (32x128, 4 quadros), cursor-shadow.png e arrows.png (8x32) com misc2.pal;
 * - text.json: a paleta da janela do Pokémon (BG 3, sScrollingBg_Pal).
 * Menus do PC no campo e as telas de itens:
 * - window.png: a moldura do usuário (text_window/type1, LoadUserWindowGfx) em 3x3 tiles, para DrawStdWindowFrame;
 * - std.png: a moldura padrão (std.png com stdpal_3, LoadStdWindowGfx), em 3x3 tiles;
 * - message.png: os 14 tiles da caixa de mensagem (menu_message.png com stdpal_0, WindowFunc_DrawDialogueFrame);
 * - item-pc.png: o fundo do item_pc.c (gItemPcTiles/gItemPcTilemap com os 3 bancos de gItemPcBgPals);
 * - deposit-male.png e deposit-female.png: a mochila aberta pelo PC (gBagBg_ItemPC_Tilemap, item_menu.c).
 * Os ícones dos Pokémon (para a Pokémon Box do site, que anima os dois quadros como o SpriteCB_MonIcon):
 * - icons/<nº nacional>.png e icons/0201-<letra>.png: o icon.png de cada espécie (32x64, 2 quadros) com a paleta de
 *   gMonIconPaletteIndices (icon_palette_0..2.pal), achados pelo gMonIconTable e pelo INCBIN de pokemon.h.
 */
const DIR = "graphics/pokemon_storage";
export const PC_WALLPAPERS = ["forest", "city", "desert", "savanna", "crag", "volcano", "snow", "cave", "beach", "seafloor", "river", "sky", "stars", "pokecenter", "tiles", "simple"] as const;

export async function scrapePcAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const pal = async (file: string) => parseJascPalette(await source.read(`${DIR}/${file}`))[0]!;
  const menu = sliceTiles(decodeIndexedPng(await source.readBinary(`${DIR}/menu.png`)));
  const scrolling = decodeIndexedPng(await source.readBinary(`${DIR}/scrolling_bg.png`));
  const scrollingPal = scrolling.palette.slice(0, 16);
  // InitPalettesAndSprites: interface (0), party_menu (1), interface_no_display_mon (2), sScrollingBg_Pal (3)
  const bgPals: Record<number, Palette> = { 0: await pal("interface.pal"), 1: await pal("party_menu.pal"), 2: await pal("interface_no_display_mon.pal"), 3: scrollingPal };
  const full = (tilemap: Uint8Array, widthTiles: number, heightTiles: number) => {
    const out = new Uint8Array(32 * 32 * 2);
    for (let y = 0; y < heightTiles; y++) out.set(tilemap.subarray(y * widthTiles * 2, (y + 1) * widthTiles * 2), y * 64);
    return out;
  };
  const rect = (tilemap: Uint8Array, widthTiles: number, heightTiles: number) =>
    crop(renderTilemap({ tiles: menu, tilemap: full(tilemap, widthTiles, heightTiles), widthTiles: 32, heightTiles: 32, palettes: (slot) => bgPals[slot], tileOffset: 0x100 }), 0, 0, widthTiles * 8, heightTiles * 8);

  const bg3 = renderTilemap({ tiles: sliceTiles(scrolling), tilemap: await source.readBinary(`${DIR}/scrolling_bg.bin`), widthTiles: 32, heightTiles: 20, palettes: () => scrollingPal });
  const bg1 = rect(await source.readBinary(`${DIR}/menu.bin`), 32, 20);
  const files: Record<string, RgbaImage> = {
    "bg.png": crop(composite(bg3, bg1), 0, 0, 240, 160),
    "pkmn-data.png": rect(await source.readBinary(`${DIR}/pkmn_data.bin`), 8, 4),
    "party.png": rect(await source.readBinary(`${DIR}/party_menu.bin`), 12, 22),
    "slot-filled.png": rect(await source.readBinary(`${DIR}/party_slot_filled.bin`), 4, 3),
    "slot-empty.png": rect(await source.readBinary(`${DIR}/party_slot_empty.bin`), 4, 3),
    "close.png": rect(await source.readBinary(`${DIR}/close_box_button.bin`), 9, 4),
  };
  // DrawWallpaper: a paleta do tile soma 3 (0 = sScrollingBg_Pal, 1 e 2 = as duas paletas do papel de parede)
  for (const [index, name] of PC_WALLPAPERS.entries()) {
    const image = decodeIndexedPng(await source.readBinary(`${DIR}/wallpapers/${name}/tiles.png`));
    const wallPals = [scrollingPal, image.palette.slice(0, 16), image.palette.slice(16, 32)];
    const tilemap = full(await source.readBinary(`${DIR}/wallpapers/${name}/tilemap.bin`), 20, 18);
    files[`wallpapers/${index}.png`] = crop(renderTilemap({ tiles: sliceTiles(image), tilemap, widthTiles: 32, heightTiles: 32, palettes: (slot) => wallPals[slot] }), 0, 0, 160, 144);
  }
  const misc2 = await pal("misc2.pal");
  files["cursor.png"] = renderSprite(decodeIndexedPng(await source.readBinary(`${DIR}/cursor.png`)), misc2);
  files["cursor-shadow.png"] = renderSprite(decodeIndexedPng(await source.readBinary(`${DIR}/cursor_shadow.png`)), misc2);
  files["arrows.png"] = renderSprite(decodeIndexedPng(await source.readBinary(`${DIR}/box_scroll_arrow.png`)), misc2);
  const frame = (image: ReturnType<typeof decodeIndexedPng>, count: number, columns: number, palette: Palette) => renderSprite(tilesToImage(sliceTiles(image), Array.from({ length: count }, (_, i) => i), columns), palette);
  const user = decodeIndexedPng(await source.readBinary("graphics/text_window/type1.png"));
  files["window.png"] = frame(user, 9, 3, user.palette.slice(0, 16));
  files["std.png"] = frame(decodeIndexedPng(await source.readBinary("graphics/text_window/std.png")), 9, 3, parseJascPalette(await source.read("graphics/text_window/stdpal_3.pal"))[0]!);
  files["message.png"] = frame(decodeIndexedPng(await source.readBinary("graphics/text_window/menu_message.png")), 14, 14, parseJascPalette(await source.read("graphics/text_window/stdpal_0.pal"))[0]!);
  const itemPc = decodeIndexedPng(await source.readBinary("graphics/item_pc/bg.png"));
  const itemPcMap = await source.readBinary("graphics/item_pc/bg.bin");
  files["item-pc.png"] = crop(renderTilemap({ tiles: sliceTiles(itemPc), tilemap: itemPcMap, widthTiles: 32, heightTiles: itemPcMap.length / 64, palettes: (slot) => itemPc.palette.slice(slot * 16, slot * 16 + 16) }), 0, 0, 240, 160);
  const bag = decodeIndexedPng(await source.readBinary("graphics/item_menu/bg.png"));
  const bagMap = await source.readBinary("graphics/item_menu/bg_item_pc.bin");
  const female = parseJascPalette(await source.read("graphics/item_menu/bg_female.pal"))[0]!;
  for (const gender of ["male", "female"] as const) {
    const banks = [0, 1, 2].map((slot) => (slot === 0 && gender === "female" ? female : bag.palette.slice(slot * 16, slot * 16 + 16)));
    files[`deposit-${gender}.png`] = fillBackdrop(crop(renderTilemap({ tiles: sliceTiles(bag), tilemap: bagMap, widthTiles: 32, heightTiles: bagMap.length / 64, palettes: (slot) => banks[slot] }), 0, 0, 240, 160), [0, 0, 0]);
  }
  for (const [name, image] of Object.entries(files)) await writeFileAtomic(path.join(paths.assets, "pc", name), await encodePng(image));
  await writeFileAtomic(path.join(paths.assets, "pc", "text.json"), JSON.stringify({ window: scrollingPal.slice(0, 8) }));
  console.log("PC: " + Object.keys(files).length + " imagens -> assets/pc");
  return Object.keys(files).length + (await scrapePcIcons(source));
}

/** As letras do Unown no nome das pastas de assets/pokemon/0201-unown (SPECIES_UNOWN_B.. e EMARK/QMARK). */
const unownForm = (suffix: string) => (suffix === "EMARK" ? "exclamation" : suffix === "QMARK" ? "question" : suffix.toLowerCase());

async function scrapePcIcons(source: DecompSource): Promise<number> {
  const iconC = await source.read("src/pokemon_icon.c");
  const table = (name: string) => iconC.slice(iconC.indexOf(name), iconC.indexOf("};", iconC.indexOf(name)));
  const icons = new Map([...table("gMonIconTable[]").matchAll(/\[SPECIES_(\w+)\]\s*=\s*(gMonIcon_\w+)/g)].map((match) => [match[1]!, match[2]!]));
  const paletteOf = new Map([...table("gMonIconPaletteIndices[]").matchAll(/\[SPECIES_(\w+)\]\s*=\s*(\d)/g)].map((match) => [match[1]!, Number(match[2])]));
  const files = new Map([...(await source.read("src/data/graphics/pokemon.h")).matchAll(/(gMonIcon_\w+)\[\]\s*=\s*INCBIN_U8\(\s*"([^"]+)\.4bpp"/g)].map((match) => [match[1]!, match[2]! + ".png"]));
  const dexEnum = (await source.read("include/constants/pokedex.h")).match(/enum\s*\{([^}]*)\}/)?.[1] ?? "";
  const national = new Map([...dexEnum.matchAll(/NATIONAL_DEX_(\w+)/g)].map((match, index) => [match[1]!, index]));
  const palettes = await Promise.all([0, 1, 2].map(async (index) => parseJascPalette(await source.read(`graphics/pokemon/icon_palettes/icon_palette_${index}.pal`))[0]!));
  let count = 0;
  for (const [species, symbol] of icons) {
    const unown = /^UNOWN_(\w+)$/.exec(species)?.[1];
    const dex = national.get(unown ? "UNOWN" : species);
    const file = files.get(symbol);
    if (!dex || dex > 386 || !file || symbol === "gMonIcon_QuestionMark") continue;
    const image = decodeIndexedPng(await source.readBinary(file));
    const name = String(dex).padStart(4, "0") + (unown ? "-" + unownForm(unown) : "");
    await writeFileAtomic(path.join(paths.assets, "pc", "icons", name + ".png"), await encodePng(renderSprite(image, palettes[paletteOf.get(species) ?? 0]!)));
    count++;
  }
  console.log("PC: " + count + " ícones -> assets/pc/icons");
  return count;
}
