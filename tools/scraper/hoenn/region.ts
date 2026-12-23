import { HoennArea, layer, sheet, sprite, type Palette } from "./kit.js";

const DIR = "graphics/pokenav/region_map/";
const MAP_WIDTH = 28;
/** Os grupos de mapas que a tela ÁREA da Pokédex olha (pokedex_area_screen.c). */
const GROUPS = { towns: "gMapGroup_TownsAndRoutes", dungeons: "gMapGroup_Dungeons", special: "gMapGroup_SpecialArea" } as const;

/** O mapa de Hoenn (region_map.c): o desenho inteiro, os cursores, o jogador, a moldura e os ícones do Fly, e as seções. */
export async function scrapeHoennRegion(): Promise<void> {
  const area = await HoennArea.open("region");
  const own = async (file: string) => (await area.pal(DIR + file))[0]!;
  const colors = (await area.pal(DIR + "map.pal")).flat();
  // LoadPalette(sRegionMapBg_Pal, BG_PLTT_ID(7)): 8bpp com as cores a partir da paleta 7
  const wide: Palette = Array.from({ length: 256 }, (_, index) => colors[index - 7 * 16] ?? colors[0]!);
  const affine = await area.bin(DIR + "map.bin");
  // o mapa afim tem as linhas corridas; renderTilemap lê blocos de 32x32
  const tilemap = new Uint8Array(64 * 64 * 2);
  affine.forEach((tile, i) => (tilemap[(((i >> 11) * 2 + ((i >> 5) & 1)) * 1024 + ((i >> 6) & 31) * 32 + (i & 31)) * 2] = tile));
  await area.write("map.png", layer(await area.tiles8(DIR + "map.png"), tilemap, () => wide, { widthTiles: 64, heightTiles: 64, view: { width: 512, height: 512 } }));
  const cursor = await own("cursor.pal");
  await area.write("cursor.png", sheet(await area.tiles(DIR + "cursor_small.png"), cursor, [0, 4], 4, 2));
  await area.write("cursor-large.png", sheet(await area.tiles(DIR + "cursor_large.png"), cursor, [0, 16, 32], 16, 4));
  for (const [gender, file] of [["male", "brendan_icon.png"], ["female", "may_icon.png"]] as const) await area.write("player-" + gender + ".png", sprite(await area.tiles(DIR + file), await own(file), 0, 4, 2));
  const frame = await own("frame.png");
  await area.write("frame.png", layer(await area.tiles(DIR + "frame.png"), await area.bin(DIR + "frame.bin"), () => frame));
  const fly = await area.tiles(DIR + "fly_target_icons.png");
  const flyColors = await own("fly_target_icons.png");
  for (const [name, first, count, columns] of [["8x8", 0, 1, 1], ["16x8", 1, 2, 2], ["8x16", 3, 2, 1], ["8x8-off", 5, 1, 1], ["16x8-off", 6, 2, 2], ["8x16-off", 8, 2, 1], ["frontier", 10, 4, 2]] as const) await area.write("fly-" + name + ".png", sprite(fly, flyColors, first, count, columns));

  const { map_sections: sections } = JSON.parse(await area.text("src/data/region_map/region_map_sections.json")) as { map_sections: { id: string; name?: string; x?: number; y?: number; width?: number; height?: number }[] };
  const cells = [...(await area.text("src/data/region_map/region_map_layout.h")).matchAll(/MAPSEC_\w+/g)].map((match) => match[0]);
  const code = await area.text("src/region_map.c");
  const block = (start: string) => code.slice(code.indexOf(start)).split("};")[0]!;
  const groups = JSON.parse(await area.text("data/maps/map_groups.json")) as Record<string, string[]>;
  const ids = async (group: string) => Promise.all(groups[group]!.map(async (name) => (JSON.parse(await area.text("data/maps/" + name + "/map.json")) as { id: string }).id));
  await area.manifest({
    sections: sections.map(({ id, name = "", x = 0, y = 0, width = 1, height = 1 }, value) => ({ id, value, name: name.replace(/[{}]/g, ""), x, y, width, height })),
    layout: Array.from({ length: cells.length / MAP_WIDTH }, (_, y) => cells.slice(y * MAP_WIDTH, (y + 1) * MAP_WIDTH)),
    // sRegionMap_SpecialPlaceLocations: a seção que o mapa mostra no lugar de um subsolo ou caverna
    places: Object.fromEntries([...block("sRegionMap_SpecialPlaceLocations[][2] =").replace(/#ifdef BUGFIX[\s\S]*?#else/g, "").matchAll(/\{(MAPSEC_\w+),\s*(MAPSEC_\w+)\}/g)].filter((match) => match[1] !== "MAPSEC_NONE").map((match) => [match[1], match[2]])),
    weather: [...block("sTerraOrMarineCaveMapSecIds[ABNORMAL").matchAll(/= (MAPSEC_\w+)/g)].map((match) => match[1]),
    groups: Object.fromEntries(await Promise.all(Object.entries(GROUPS).map(async ([key, group]) => [key, await ids(group)]))),
  });
}
