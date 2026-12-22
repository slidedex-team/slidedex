import { composite, HoennArea, layer, rectMap, sheet, sliceTiles, type Palette, type RgbaImage } from "./kit.js";

const DIR = "graphics/pokemon_storage/";
/** sWallpapers (src/data/wallpapers.h), na ordem do jogo. */
const WALLPAPERS = ["forest", "city", "desert", "savanna", "crag", "volcano", "snow", "cave", "beach", "seafloor", "river", "sky", "polkadot", "pokecenter", "machine", "plain"] as const;
/** sWaldaWallpapers: os 16 desenhos que o presente da família da Walda libera (WALLPAPER_FRIENDS). */
const FRIENDS = ["zigzagoon", "screen", "horizontal", "diagonal", "block", "ribbon", "pokecenter2", "frame", "blank", "circles", "azumarill", "pikachu", "legendary", "dusclops", "ludicolo", "whiscash"] as const;
/** sWaldaWallpaperIcons, na ordem do jogo. */
const ICONS = ["aqua", "heart", "five_star", "brick", "four_star", "asterisk", "dot", "cross", "line_circle", "pokeball", "maze", "footprint", "big_asterisk", "circle", "koffing", "ribbon", "bolt", "four_circles", "lotad", "crystal", "pichu", "diglett", "luvdisc", "star_in_circle", "spinda", "latis", "plusle", "minun", "togepi", "magma"] as const;

/**
 * Sistema de armazenamento do Emerald (src/pokemon_storage_system.c), em camadas:
 * - bg.png: BG3 (sScrollingBg) com o BG1 (sDisplayMenu_Tilemap, gStorageSystemMenu_Gfx a partir do tile 0x100);
 * - pkmn-data.png, party.png, slot-filled/slot-empty.png e close.png: os pedaços do BG1 (TilemapUtil);
 * - wallpapers/<n>.png: os 16 papéis de parede (20x18 tiles); friends/<n>.png: os da Walda com os índices de cor no
 *   canal vermelho e o tile no verde, porque as cores 1 e 2 e o ícone (tiles 64 em diante) são escolhidos pela frase;
 * - cursor.png (4 quadros), cursor-shadow.png, arrows.png e waveform.png com a paleta de waveform.png (PALTAG_MISC_2);
 * - markings.png: as 16 combinações de marcas (32x8).
 */
export async function scrapeHoennPc(): Promise<void> {
  const area = await HoennArea.open("pc");
  const first = async (file: string) => (await area.pal(DIR + file))[0]!;
  const menu = await area.tiles(DIR + "menu.png");
  const scrolling = await first("scrolling_bg.pal");
  const bg: Record<number, Palette> = { 0: await first("interface.pal"), 1: await first("party_menu.pal"), 2: await first("pkmn_data_gray.pal"), 3: scrolling };
  const rect = async (file: string, width: number, height: number) =>
    layer(menu, rectMap(await area.bin(DIR + file), width, height), (slot) => bg[slot], { tileOffset: 0x100, view: { width: width * 8, height: height * 8 } });
  const back = layer(await area.tiles(DIR + "scrolling_bg.png"), await area.bin(DIR + "scrolling_bg.bin"), () => scrolling);
  await area.write("bg.png", composite(back, layer(menu, await area.bin(DIR + "display_menu.bin"), (slot) => bg[slot], { tileOffset: 0x100 })));
  await area.write("pkmn-data.png", await rect("pkmn_data.bin", 8, 4));
  await area.write("party.png", await rect("party_menu.bin", 12, 22));
  await area.write("slot-filled.png", await rect("party_slot_filled.bin", 4, 3));
  await area.write("slot-empty.png", await rect("party_slot_empty.bin", 4, 3));
  await area.write("close.png", await rect("close_box_button.bin", 9, 4));

  // <papel>/tiles.4bpp = frame.4bpp + bg.4bpp, cada um com o -num_tiles do graphics_file_rules.mk
  const rules = await area.text("graphics_file_rules.mk");
  const counted = async (file: string) => {
    const rule = new RegExp("/" + file + "\\.4bpp: %\\.4bpp: %\\.png\\s+\\$\\(GFX\\) \\$< \\$@ -num_tiles (\\d+)").exec(rules);
    const tiles = sliceTiles(await area.png(DIR + "wallpapers/" + file + ".png"));
    return rule ? tiles.slice(0, Number(rule[1])) : tiles;
  };
  const wallpaper = async (name: string): Promise<Uint8Array[]> => {
    const parts = new RegExp("/" + name + "/tiles\\.4bpp: (.*)").exec(rules)?.[1];
    const files = parts ? [...parts.matchAll(/\$\(WALLPAPERGFXDIR\)\/([\w/]+)\.4bpp/g)].map((match) => match[1]!) : [name + "/bg"];
    return (await Promise.all(files.map(counted))).flat();
  };
  for (const [index, name] of WALLPAPERS.entries()) {
    const palettes = [scrolling, (await area.pal(DIR + "wallpapers/" + name + "/frame.png"))[0]!, (await area.pal(DIR + "wallpapers/" + name + "/bg.png"))[0]!];
    const map = rectMap(await area.bin(DIR + "wallpapers/" + name + "/tilemap.bin"), 20, 18);
    await area.write("wallpapers/" + index + ".png", layer(await wallpaper(name), map, palettes, { view: { width: 160, height: 144 } }));
  }

  const source = (await area.text("src/data/wallpapers.h")) + (await area.text("src/graphics.c"));
  const friends: { palettes: Palette[] }[] = [];
  for (const [index, name] of FRIENDS.entries()) {
    const symbol = "WallpaperPalettes_" + name[0]!.toUpperCase() + name.slice(1) + "[][16]";
    const files = [...source.slice(source.indexOf(symbol)).matchAll(/"(graphics\/[^"]+)"/g)].slice(0, 2).map((match) => match[1]!);
    friends.push({ palettes: await Promise.all(files.map(async (file) => (await area.pal(file))[0]!)) });
    await area.write("friends/" + index + ".png", indexed(await wallpaper(name), await area.bin(DIR + "wallpapers/" + name + "/tilemap.bin"), 20, 18));
  }
  const icons = await Promise.all(ICONS.map((name) => area.tiles(DIR + "wallpapers/icons/" + name + ".png")));

  const misc = await first("waveform.png");
  const sprites = async (file: string, frames: number[], count: number, columns: number) => sheet(await area.tiles(DIR + file), misc, frames, count, columns);
  await area.write("cursor.png", await sprites("hand_cursor.png", [0, 16, 32, 48], 16, 4));
  await area.write("cursor-shadow.png", await sprites("hand_cursor_shadow.png", [0], 4, 2));
  await area.write("arrows.png", await sprites("arrow.png", [0, 2], 2, 1));
  await area.write("waveform.png", await sprites("waveform.png", [0, 2, 8, 10], 2, 2));
  const markings = await area.tiles("graphics/interface/mon_markings.png");
  await area.write("markings.png", sheet(markings, (await area.pal("graphics/interface/mon_markings.png"))[0]!, Array.from({ length: 16 }, (_, index) => index * 4), 4, 4));
  await area.manifest({ window: scrolling.slice(0, 8), friends, friendIcons: icons.map((tiles) => tiles.map((tile) => Buffer.from(tile).toString("hex").replace(/0(.)/g, "$1")).join("")) });
}

/** O tilemap sem cores: vermelho = banco * 16 + índice da cor, verde = tile, azul = pixel dentro do tile (sem os espelhos). */
function indexed(tiles: Uint8Array[], tilemap: Uint8Array, width: number, height: number): RgbaImage {
  const image: RgbaImage = { width: width * 8, height: height * 8, data: new Uint8Array(width * height * 64 * 4) };
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const at = (row * width + column) * 2;
      const entry = tilemap[at]! | (tilemap[at + 1]! << 8);
      const tile = entry & 0x3ff;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const local = (entry & 0x800 ? 7 - y : y) * 8 + (entry & 0x400 ? 7 - x : x);
          image.data.set([(entry >> 12) * 16 + (tiles[tile]?.[local] ?? 0), tile & 0xff, local, 255], ((row * 8 + y) * image.width + column * 8 + x) * 4);
        }
      }
    }
  }
  return image;
}
