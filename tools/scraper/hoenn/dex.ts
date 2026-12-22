import { crop, HoennArea, layer, put, sheet, sprite, type Palette } from "./kit.js";

const DIR = "graphics/pokedex/";
/** LoadPokedexBgPalette: a cor da Pokédex de Hoenn, da Nacional e dos resultados da busca. */
const PALETTES = { hoenn: "bg_hoenn", national: "bg_national", results: "search_results_bg" } as const;
/** SEARCH_TOPBAR_* e SEARCH_*: os fundos dos bancos 0 a 3 (SetSearchRectHighlight). */
const SEARCH_BANKS = 4;

/** A Pokédex do Emerald (pokedex.c, pokedex_area_screen.c e pokedex_cry_screen.c). */
export async function scrapeHoennDex(): Promise<void> {
  const area = await HoennArea.open("dex");
  const menu = await area.tiles(DIR + "menu.png");
  const maps = async (name: string) => padded(await area.bin(DIR + name + ".bin"));
  const [underlay, list, info, cry, size, main, submenu] = await Promise.all(["list_underlay", "list", "info_screen", "cry_screen", "size_screen", "screen_select_bar_main", "screen_select_bar_submenu"].map(maps));
  const ink: Record<string, Palette> = {};
  for (const [name, file] of Object.entries(PALETTES)) {
    const palettes = await area.pal(DIR + file + ".pal");
    ink[name] = palettes[0]!;
    await area.write(name + "-underlay.png", layer(menu, underlay!, palettes));
    await area.write(name + "-list.png", layer(menu, list!, palettes));
    await area.write(name + "-info.png", layer(menu, info!, palettes));
    // sem capturar, a paleta 3 vira a 0 e as bordas do texto ficam cinza
    await area.write(name + "-info-seen.png", layer(menu, info!, palettes.map((palette, slot) => (slot === 3 ? palettes[0]! : palette))));
    await area.write(name + "-cry.png", layer(menu, cry!, palettes));
    await area.write(name + "-size.png", layer(menu, size!, palettes));
    // HighlightScreenSelectBarItem: cada aba (7 tiles a partir de 1) na paleta 2 (escolhida) ou 4
    for (const [bar, map] of [["main", main!], ["submenu", submenu!]] as const) {
      for (const [state, slot] of [["off", 4], ["on", 2]] as const) {
        const tabs = map.slice();
        for (let y = 0; y < 2; y++) for (let x = 1; x < 29; x++) put(tabs, x, y, ((tabs[(y * 32 + x) * 2]! | (tabs[(y * 32 + x) * 2 + 1]! << 8)) & 0xfff) | (slot << 12));
        await area.write(name + "-" + bar + "-" + state + ".png", layer(menu, tabs, palettes, { view: { height: 24 } }));
      }
    }
  }

  // sInterfaceSpritePalette: as peças sempre com a paleta de Hoenn
  const interfaceTiles = await area.tiles(DIR + "interface.png");
  const piece = (first: number, count: number, columns: number) => sprite(interfaceTiles, ink.hoenn!, first, count, columns);
  await area.write("arrow.png", piece(1, 2, 2));
  await area.write("scrollbar.png", piece(3, 1, 1));
  await area.write("ball.png", piece(16, 16, 4));
  await area.write("seen.png", piece(64, 32, 8));
  await area.write("own.png", piece(96, 32, 8));
  await area.write("hoenn-label.png", piece(160, 8, 4));
  await area.write("national-label.png", piece(168, 8, 4));
  await area.write("digits.png", sheet(interfaceTiles, ink.hoenn!, digits(128), 2, 1));
  await area.write("digits-small.png", sheet(interfaceTiles, ink.hoenn!, digits(176), 2, 1));
  // BlitBitmapToWindow: a Poké Ball com a paleta da própria tela
  const ball = await area.tiles(DIR + "caught_ball.png");
  for (const name of Object.keys(PALETTES)) await area.write(name + "-caught.png", sprite(ball, ink[name]!, 0, 2, 1));

  // CreateMonSpriteFromNationalDexNumber(0): o "?" de quem nunca foi visto
  const UNSEEN = "graphics/pokemon/question_mark/circled/";
  await area.write("unseen.png", sprite(await area.tiles(UNSEEN + "anim_front.png"), (await area.pal(UNSEEN + "normal.pal"))[0]!, 0, 64, 8));

  const own = async (file: string) => (await area.pal(DIR + file))[0]!;
  await area.write("cry-meter.png", sprite(await area.tiles(DIR + "cry_meter.png"), await own("cry_meter.png"), 0, 80, 10));
  await area.write("cry-needle.png", sprite(await area.tiles(DIR + "cry_meter_needle.png"), await own("cry_meter_needle.png"), 0, 64, 8));
  await area.write("cry-wave.png", sprite(await area.tiles(DIR + "cry_screen_bg.png"), await own("cry_screen_bg.png"), 0, 1, 1));

  // LoadPokedexAreaMapGfx: 8bpp com as cores a partir da paleta 7 (sPokedexAreaMap_Pal)
  const regionColors = (await area.pal(DIR + "region_map.pal")).flat();
  const wide: Palette = Array.from({ length: 256 }, (_, index) => regionColors[index - 7 * 16] ?? regionColors[0]!);
  const regionTiles = await area.tiles8(DIR + "region_map.png");
  await area.write("area-map.png", layer(regionTiles, await area.bin(DIR + "region_map.bin"), () => wide));
  const glow = await area.tiles(DIR + "area_glow.png");
  await area.write("area-glow.png", sprite(glow, await own("area_glow.png"), 0, glow.length, 1));
  await area.write("area-marker.png", sprite(await area.tiles(DIR + "area_marker.png"), await own("area_marker.png"), 0, 4, 2));
  const unknown = await area.tiles(DIR + "area_unknown.png");
  const unknownColors = await own("area_unknown.png");
  const third = (index: number) => sprite(unknown, unknownColors, index * 16, 16, 4);
  await area.write("area-unknown.png", beside([third(0), third(1), third(2)]));

  const searchTiles = await area.tiles(DIR + "search_menu.png");
  const searchPalettes = await area.pal(DIR + "search_menu.pal");
  for (const mode of ["hoenn", "national"]) {
    const map = await maps("search_menu_" + mode);
    for (let bank = 0; bank < SEARCH_BANKS; bank++) await area.write("search-" + mode + "-" + bank + ".png", layer(searchTiles, map, () => searchPalettes[bank]!));
    // DrawOrEraseSearchParameterBox
    const box = map.slice();
    put(box, 17, 0, 0xc0b);
    put(box, 17, 13, 0x40b);
    for (let x = 18; x < 31; x++) {
      put(box, x, 0, 0x80d);
      put(box, x, 13, 0xd);
      for (let y = 1; y < 13; y++) put(box, x, y, 2);
    }
    for (let y = 1; y < 13; y++) put(box, 17, y, 0x40a);
    await area.write("search-" + mode + "-box.png", crop(layer(searchTiles, box, searchPalettes), 136, 0, 104, 112));
  }

  const entries: Record<string, [number, number, number, number]> = {};
  const numbers = new Map([...(await area.text("include/constants/pokedex.h")).split("enum {")[1]!.split("}")[0]!.matchAll(/NATIONAL_DEX_\w+/g)].map((match, index) => [match[0], index] as const));
  for (const match of (await area.text("src/data/pokemon/pokedex_entries.h")).matchAll(/\[(NATIONAL_DEX_\w+)\] =\s*\{([\s\S]*?)\n    \}/g)) {
    const field = (key: string) => Number(new RegExp("\\." + key + " = (-?\\d+)").exec(match[2]!)![1]);
    entries[numbers.get(match[1]!)!] = [field("pokemonScale"), field("pokemonOffset"), field("trainerScale"), field("trainerOffset")];
  }
  const orders = await area.text("src/data/pokemon/pokedex_orders.h");
  const order = (key: string) => [...orders.slice(orders.indexOf("gPokedexOrder_" + key)).split("};")[0]!.matchAll(/NATIONAL_DEX_\w+/g)].map((match) => numbers.get(match[0])!);
  // sAreaGlowTilemapMapping: o tile de cada combinação de bordas (R 1, L 2, B 4, T 8) e cantos (TL 16, BL 32, TR 64, BR 128)
  const glowCode = await area.text("src/data/pokedex_area_glow.h");
  const glowTiles = [...glowCode.split("enum {")[1]!.split("}")[0]!.matchAll(/GLOW_TILE_\w+/g)].map((match) => match[0]);
  const bits: Record<string, number> = { EDGE_R: 1, EDGE_L: 2, EDGE_B: 4, EDGE_T: 8, CORNER_TL: 16, CORNER_BL: 32, CORNER_TR: 64, CORNER_BR: 128 };
  const glowMap: number[] = [];
  for (const match of glowCode.matchAll(/\[([^\]]+)\] = (GLOW_TILE_\w+)/g)) glowMap[[...match[1]!.matchAll(/GLOW_(\w+)/g)].reduce((sum, bit) => sum | bits[bit[1]!]!, 0)] = glowTiles.indexOf(match[2]!);
  await area.manifest({
    glow: { full: glowTiles.indexOf("GLOW_TILE_FULL"), map: glowMap },
    ink,
    search: searchPalettes[0],
    footprint: (await area.pal("graphics/text_window/message_box.png"))[0]![2],
    silhouette: (await own("size_silhouette.pal"))[1],
    wave: await own("cry_screen_bg.png"),
    sizes: entries,
    orders: { alphabetical: order("Alphabetical"), weight: order("Weight"), height: order("Height") },
  });
}

const digits = (first: number) => Array.from({ length: 10 }, (_, digit) => first + digit * 2);

/** Um tilemap menor que a tela num mapa de 32x32. */
function padded(map: Uint8Array): Uint8Array {
  const out = new Uint8Array(32 * 32 * 2);
  out.set(map);
  return out;
}

function beside(images: ReturnType<typeof sprite>[]): ReturnType<typeof sprite> {
  const width = images.reduce((sum, image) => sum + image.width, 0);
  const out = { width, height: images[0]!.height, data: new Uint8Array(width * images[0]!.height * 4) };
  let left = 0;
  for (const image of images) {
    for (let y = 0; y < image.height; y++) out.data.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), (y * width + left) * 4);
    left += image.width;
  }
  return out;
}

