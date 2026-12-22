import { composite, fillBackdrop, HoennArea, layer, rectMap, renderSprite, sheet, sprite, tilesToImage, type Palette } from "./kit.js";

const DIR = "graphics/pokenav/";
/** sMenuLeftHeaderSpriteSheets: o banco da paleta de cada cabeçalho de 128x32. */
const HEADERS = { main_menu: 3, condition: 1, ribbons: 2, match_call: 4 } as const;
/** sPokenavSubMenuLeftHeaderSpriteSheets: os de 64x16, embaixo do CONDITION. */
const SUBHEADERS = { party: 1, search: 1, cool: 4, beauty: 1, cute: 2, smart: 0, tough: 0 } as const;
/** sPokenavMenuOptionLabelGfx: as opções de 128x16 e a cor de cada uma (padrão, azul, rosa, bege e vermelha), sem SWITCH OFF e CANCEL, que no Discord são botões. */
const OPTIONS = { hoenn_map: 0, condition: 1, match_call: 4, ribbons: 2, party: 1, search: 1, cool: 4, beauty: 1, cute: 2, smart: 0, tough: 0 } as const;

/** O PokéNav (pokenav*.c): o menu, os cabeçalhos, a condição, as listas, o Match Call, as fitas e o mapa com zoom. */
export async function scrapeHoennPokenav(): Promise<void> {
  const area = await HoennArea.open("pokenav");
  const own = async (file: string) => (await area.pal(DIR + file))[0]!;
  const tiles = (file: string) => area.tiles(DIR + file);
  const bin = (file: string) => area.bin(DIR + file);
  const name = (file: string) => file.replaceAll("_", "-");

  // BG0: o cabeçalho em cima (linhas 0 a 3) e a barra de ajuda, que sobe para o pé da tela dentro das funções
  const bar = await own("header.png");
  const barTiles = await tiles("header.png");
  const barMap = await bin("header.bin");
  const top = layer(barTiles, barMap, () => bar, { view: { height: 32 } });
  await area.write("bar.png", layer(barTiles, barMap, () => bar, { view: { y: 176, height: 16 } }));

  // BG3, BG2 e BG1 do menu: os pontos (roxos na CONDIÇÃO), o aparelho e a caixa da descrição
  const dots = await own("bg_dots.png");
  const device = await own("device_outline.png");
  const message = await own("message.png");
  const deviceImage = layer(await tiles("device_outline.png"), await bin("device_outline_map.bin"), () => device);
  const messageImage = layer(await tiles("message.png"), await bin("message.bin"), () => message);
  for (const [file, colors] of Object.entries<Palette>({ menu: dots, "menu-condition": [dots[0]!, dots[7]!, dots[8]!, ...dots.slice(3)] })) {
    const back = layer(await tiles("bg_dots.png"), await bin("bg_dots.bin"), () => colors);
    await area.write(file + ".png", fillBackdrop([deviceImage, messageImage, top].reduce((image, over) => composite(image, over), back), bar[0]!));
  }
  const labels = await area.pal(DIR + "left_headers/palette.pal");
  // sprites de w x h tiles lado a lado, com os tiles de cada um em seguida
  const strip = (image: Uint8Array[], colors: Palette, parts: number, width: number, height: number) =>
    renderSprite(tilesToImage(image, Array.from({ length: parts * width * height }, (_, i) => Math.floor((i % (parts * width)) / width) * width * height + Math.floor(i / (parts * width)) * width + (i % width)), parts * width), colors);
  for (const [file, bank] of Object.entries(HEADERS)) await area.write("header-" + name(file) + ".png", strip(await tiles("left_headers/" + file + ".png"), labels[bank]!, 2, 8, 4));
  const mapHeader = await tiles("left_headers/hoenn_map.png");
  for (const [file, first] of [["title", 0], ["full", 32], ["zoom", 64]] as const) await area.write("header-map-" + file + ".png", sprite(mapHeader, labels[0]!, first, 32, 8));
  for (const [file, bank] of Object.entries(SUBHEADERS)) await area.write("subheader-" + file + ".png", strip(await tiles("left_headers/" + file + ".png"), labels[bank]!, 2, 4, 2));
  const optionColors = await area.pal(DIR + "options/options.pal");
  for (const [file, bank] of Object.entries(OPTIONS)) await area.write("option-" + name(file) + ".png", strip(await tiles("options/" + file + ".png"), optionColors[bank]!, 4, 4, 2));
  await area.write("blue-light.png", sprite(await tiles("blue_light.png"), await own("blue_light.png"), 0, 8, 4));
  await area.write("icon.png", sprite(await tiles("nav_icon.png"), await own("nav_icon.png"), 0, 16, 4));
  const arrows = await tiles("list_arrows.png");
  const arrowColors = await own("list_arrows.png");
  await area.write("arrow-right.png", sprite(arrows, arrowColors, 0, 2, 1));
  await area.write("arrow-down.png", sprite(arrows, arrowColors, 2, 2, 2));
  await area.write("arrow-up.png", sprite(arrows, arrowColors, 4, 2, 2));

  // a condição: o painel do gráfico, com a caixa do número quando vem da busca
  const graph = await own("condition/graph.png");
  const graphTiles = await tiles("condition/graph.png");
  const graphMap = await bin("condition/graph.bin");
  await area.write("graph.png", fillBackdrop(layer(graphTiles, graphMap, () => graph), bar[0]!));
  await area.write("graph-search.png", fillBackdrop(layer(graphTiles, rectMap(await bin("options/options.bin"), 9, 4, 0, 5, new Uint8Array(graphMap)), () => graph), bar[0]!));
  const ball = await own("condition/cancel.pal");
  await area.write("ball.png", sheet(await tiles("condition/pokeball.png"), ball, [0, 4], 4, 2));
  await area.write("ball-empty.png", sprite(await tiles("condition/pokeball_placeholder.png"), ball, 0, 1, 1));
  await area.write("sparkle.png", sheet(await tiles("condition/sparkle.png"), await own("condition/sparkle.png"), [0, 4, 8, 12, 16, 20, 24], 4, 2));

  // as listas: a moldura tem um buraco (cor 0) onde a lista aparece
  const screens = { search: "condition/search_results", "ribbon-list": "ribbons/list_bg", ribbons: "ribbons/summary_bg" } as const;
  for (const [file, source] of Object.entries(screens)) {
    const colors = await own(source + ".png");
    await area.write(file + ".png", layer(await tiles(source + ".png"), await bin(source + ".bin"), () => colors));
  }
  const small = await tiles("ribbons/icons.png");
  const big = await tiles("ribbons/icons_big.png");
  for (const bank of [1, 2, 3, 4, 5]) {
    const colors = await own("ribbons/icons" + bank + ".pal");
    // BufferSmallRibbonGfxData: metade da fita (8x16) e o espelho dela
    const half = sprite(small, colors, 0, 24, 1);
    await area.write("ribbon-small-" + bank + ".png", half);
    await area.write("ribbon-big-" + bank + ".png", sheet(big, colors, Array.from({ length: 12 }, (_, i) => i * 16), 16, 4));
  }

  // o Match Call
  const call = await own("match_call/ui.png");
  await area.write("match-call.png", layer(await tiles("match_call/ui.png"), await bin("match_call/ui.bin"), () => call, { tileOffset: 0x80 }));
  const windowColors = await own("match_call/window.png");
  await area.write("call-window.png", sprite(await tiles("match_call/window.png"), windowColors, 0, 8, 8));
  const rematch = await own("match_call/pokeball.pal");
  await area.write("rematch.png", sprite(await tiles("match_call/pokeball.png"), rematch, 0, 2, 1));
  await area.write("options-cursor.png", sprite(await tiles("match_call/options_cursor.png"), await own("match_call/options_cursor.png"), 0, 2, 1));

  // o mapa com zoom: os desenhos das cidades e a legenda das cores deles
  const zoom = await own("region_map/zoom_tiles.png");
  const zoomTiles = await tiles("region_map/zoom_tiles.png");
  const files = new Map([...(await area.text("src/data/region_map/city_map_tilemaps.h")).matchAll(/(gPokenavCityMap_\w+)\[\].*?city_maps\/(\w+)\.bin/g)].map((match) => [match[1]!, match[2]!]));
  const cities: Record<string, string[]> = {};
  for (const [, section, index, tilemap] of (await area.text("src/data/region_map/city_map_entries.h")).matchAll(/mapSecId = (MAPSEC_\w+),\s*\.index = (\d+),\s*\.tilemap = (\w+)/g)) {
    const file = files.get(tilemap!)!;
    (cities[section!] ??= [])[Number(index)] = "city-" + name(file);
    await area.write("city-" + name(file) + ".png", layer(zoomTiles, rectMap(await bin("region_map/city_maps/" + file + ".bin"), 10, 10), () => zoom, { view: { width: 80, height: 80 } }));
  }
  const legend = await tiles("region_map/city_zoom_text.png");
  await area.write("legend.png", sheet(legend, zoom, [0, 12, 24, 36, 48], 12, 12));

  const landmarks = await area.text("src/landmark.c");
  const titles = new Map([...landmarks.matchAll(/(LandmarkName_\w+)\[\] = _\("([^"]*)"\)/g)].map((match) => [match[1]!, match[2]!]));
  const places = new Map([...landmarks.matchAll(/struct Landmark (Landmark_\w+) = \{(\w+), (-1|FLAG_\w+)\}/g)].map((match) => [match[1]!, { name: titles.get(match[2]!)!, ...(match[3] === "-1" ? {} : { flag: match[3]! }) }]));
  const lists = new Map([...landmarks.matchAll(/\*const (Landmarks_\w+)\[\]\s*=\s*\{([^}]*)\}/g)].map((match) => [match[1]!, [...match[2]!.matchAll(/&(Landmark_\w+)/g)].map((entry) => places.get(entry[1]!)!)]));
  const ink = async (file: string, count = 10) => (await own(file)).slice(0, count);
  await area.manifest({
    colors: {
      message: message.slice(0, 10),
      condition: await ink("condition/text.pal"),
      graph: (await own("condition/graph_data.pal"))[1],
      search: { frame: (await own("condition/search_results.png")).slice(0, 10), list: await ink("condition/search_results_list.pal") },
      ribbonList: { frame: (await own("ribbons/list_bg.png")).slice(0, 10), list: await ink("ribbons/list_ui.pal") },
      ribbons: { frame: (await own("ribbons/summary_bg.png")).slice(0, 10), mon: await ink("ribbons/mon_info.pal") },
      matchCall: { frame: call.slice(0, 10), list: await ink("match_call/list_window.pal"), message: await ink("match_call/call_window.pal"), empty: rematch[1] },
      info: await ink("region_map/info_window.pal"),
    },
    cities,
    // sLandmarkLists: os lugares de cada casa de uma rota (a casa contada como em GetPositionOfCursorWithinMapSec)
    landmarks: [...landmarks.slice(landmarks.indexOf("sLandmarkLists[] =")).split("};")[0]!.replace(/#ifdef BUGFIX[\s\S]*?#else/g, "").matchAll(/\{(MAPSEC_\w+), (\d+), (Landmarks_\w+)\}/g)].map((match) => ({ section: match[1], cell: Number(match[2]), places: lists.get(match[3]!) })),
  });
}
