import { composite, fillBackdrop, HoennArea, layer, rectMap, renderSprite, sheet, sprite, tilesToImage, type Palette, type RgbaImage } from "./kit.js";

const BLENDER = "graphics/berry_blender/";
const CASE = "graphics/pokeblock/";
const USE = CASE + "use_screen/";

/** O Berry Blender (berry_blender.c), o POKéBLOCK CASE (pokeblock.c) e a tela de dar um Pokéblock (use_pokeblock.c). */
export async function scrapeHoennPokeblock(): Promise<void> {
  const area = await HoennArea.open("pokeblock");
  const own = async (file: string) => (await area.pal(file))[0]!;

  // BG1: a mesa em volta do copo, na paleta 8; os dígitos do RPM e a barra de progresso são tiles dela
  const outer = await own(BLENDER + "outer.png");
  const outerTiles = await area.tiles(BLENDER + "outer.png");
  await area.write("blender.png", layer(outerTiles, await area.bin(BLENDER + "outer_map.bin"), () => outer));
  await area.write("blender-digits.png", sheet(outerTiles, outer, Array.from({ length: 10 }, (_, digit) => 0x72 + digit), 1, 1));
  // PROGRESS_BAR_EMPTY_TOP + 0 a 8: cada coluna de 8x16, vazia até cheia
  await area.write("blender-bar.png", sheet(outerTiles, outer, Array.from({ length: 9 }, (_, step) => [0xe1 + step, 0xf1 + step]).flat(), 1, 1));
  // BG2 (affine de 8bpp, um byte por tile): o copo que gira em volta de (120, 80)
  const center = (await area.png(BLENDER + "center.png")).palette;
  const centerTiles = await area.tiles8(BLENDER + "center.png");
  const centerMap = await area.bin(BLENDER + "center_map.bin");
  const cup: RgbaImage = { width: 256, height: 256, data: new Uint8Array(256 * 256 * 4) };
  for (let cell = 0; cell < 1024; cell++) {
    const tile = centerTiles[centerMap[cell]!];
    for (let i = 0; tile && i < 64; i++) {
      const color = tile[i] ? center[tile[i]!] : undefined;
      if (color) cup.data.set([...color, 255], (((cell >> 5) * 8 + (i >> 3)) * 256 + (cell & 31) * 8 + (i & 7)) * 4);
    }
  }
  await area.write("blender-cup.png", cup);
  const misc = await own(BLENDER + "misc.pal");
  await area.write("blender-arrow.png", sheet(await area.tiles(BLENDER + "arrow.png"), await own(BLENDER + "arrow.png"), [0, 16, 32, 48], 16, 4));
  await area.write("blender-score.png", sheet(await area.tiles(BLENDER + "score_symbols.png"), misc, [0, 4, 8, 12], 4, 2));
  await area.write("blender-countdown.png", sheet(await area.tiles(BLENDER + "countdown_numbers.png"), misc, [0, 16, 32], 16, 4));
  await area.write("blender-start.png", sprite(await area.tiles(BLENDER + "start.png"), misc, 0, 32, 8));
  await area.write("blender-sparkle.png", sheet(await area.tiles(BLENDER + "particles.png"), misc, [0, 1, 2, 3, 4], 1, 1));

  const menu = await area.pal(CASE + "menu.pal");
  const menuTiles = await area.tiles(CASE + "menu.png");
  await area.write("case.png", fillBackdrop(layer(menuTiles, await area.bin(CASE + "menu.bin"), menu), menu[0]![0]!));
  // TILE_HIGHLIGHT_NONE, BLUE e RED; o cubinho ao lado de cada sabor que o Pokéblock tem
  for (const [name, bank] of [["none", 0], ["blue", 1], ["red", 2]] as const) await area.write("case-line-" + name + ".png", fillBackdrop(sprite(menuTiles, menu[bank]!, 5, 1, 1), menu[0]![0]!));
  await area.write("case-flavor-none.png", fillBackdrop(sheet(menuTiles, menu[0]!, [0xf, 0xf], 1, 1), menu[0]![0]!));
  for (let flavor = 0; flavor < 5; flavor++) await area.write("case-flavor-" + flavor + ".png", fillBackdrop(sheet(menuTiles, menu[flavor]!, [0x17, 0x18], 1, 1), menu[0]![0]!));
  await area.write("case-device.png", renderSprite(await area.png(CASE + "device.png")));
  const cube = await area.tiles(CASE + "pokeblock.png");
  for (const color of ["red", "blue", "pink", "green", "yellow", "purple", "indigo", "brown", "liteblue", "olive", "gray", "black", "white", "gold"]) await area.write("block-" + color + ".png", sprite(cube, await own(CASE + color + ".pal"), 0, 1, 1));

  // dar o Pokéblock: o gráfico (BG1), com a janela da natureza, e a moldura do Pokémon (BG3, 34 pixels para cima)
  const graph = await own(USE + "graph.png");
  const nature = new Uint8Array(12 * 4 * 2);
  // gUsePokeblockNatureWin_Pal: um tilemap guardado como paleta (cada cor é uma casa de 16 bits)
  (await area.pal(USE + "nature.pal")).flat().slice(0, 48).forEach(([r, g, b], i) => {
    const entry = (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);
    nature[i * 2] = entry & 0xff;
    nature[i * 2 + 1] = entry >> 8;
  });
  const graphMap = rectMap(nature, 12, 4, 0, 13, new Uint8Array(await area.bin(USE + "graph.bin")));
  const graphImage = layer(await area.tiles(USE + "graph.png"), graphMap, () => graph, { tileOffset: 0x280 });
  const framePal: Palette = [];
  const raw = await area.bin(USE + "mon_frame_pal.bin");
  for (let i = 0; i < 16; i++) {
    const value = raw[i * 2]! | (raw[i * 2 + 1]! << 8);
    framePal.push([value & 31, (value >> 5) & 31, (value >> 10) & 31].map((part) => (part << 3) | (part >> 2)) as Palette[number]);
  }
  const frame = layer(await area.tiles(USE + "mon_frame.png"), await area.bin(USE + "mon_frame.bin"), () => framePal, { view: { y: 34, height: 126 } });
  await area.write("use.png", fillBackdrop(composite(graphImage, frame), [0, 0, 0]));
  const title = await area.tiles(USE + "condition.png");
  await area.write("use-title.png", renderSprite(tilesToImage(title, Array.from({ length: 64 }, (_, i) => (Math.floor(i / 8) % 4) * 8 + (i % 8) + Math.floor(i / 32) * 32).map((_, i) => i), 8), await own(USE + "condition.png")));
  await area.write("use-up-down.png", sheet(await area.tiles(USE + "updown.png"), await own(USE + "updown.png"), [0, 8], 8, 4));
  await area.manifest({ text: (await own("graphics/pokenav/condition/text.pal")).slice(0, 16), graph: (await own("graphics/pokenav/condition/graph_data.pal"))[1] });
}
