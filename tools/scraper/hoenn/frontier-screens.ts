import { trainerHillArt } from "./trainerHill.js";
import { composite, crop, fillBackdrop, HoennArea, layer, rectMap, renderSprite, sheet, type RgbaImage } from "./kit.js";
import { pyramidScreens } from "./pyramid.js";

/** ScanlineEffect e HblankCb_TourneyTree: até que linha cada faixa vai, as colunas e qual dos dois brilhos não aparece nelas. */
const GLOW_HOLES = [
  { from: 43, to: 50, down: false, inner: false },
  { from: 59, to: 75, down: false, inner: true },
  { from: 76, to: 82, down: false, inner: false },
  { from: 96, to: 103, down: true, inner: false },
  { from: 104, to: 119, down: true, inner: true },
  { from: 128, to: 135, down: true, inner: false },
];
const HOLE_COLUMNS = { inner: [[88, 96], [144, 152]], outer: [[85, 88], [152, 155]] };
/** REG_BG3CNT muda no meio da tela: o brilho de baixo passa para a frente do de cima. */
const GLOW_SPLIT = 91;
/** LINE_H: o primeiro tile das linhas acesas (sTourneyTreeLineSections) e quantos o tourney_tree.png tem até o último. */
const LINE_TILES = { first: 0x21, count: 0x29, palette: 6 };

/** battle_dome.c: a chave (o brilho, o desenho e as linhas acesas), as fichas e os botões. */
async function domeScreens(area: HoennArea): Promise<void> {
  const folder = "graphics/battle_frontier/";
  const palettes = await area.pal(folder + "tourney_tree.png");
  const backdrop = palettes[0]![0]!;

  const glow = await area.tiles(folder + "tourney_line.png");
  const down = layer(glow, await area.bin(folder + "tourney_line_down_map.bin"), palettes);
  const up = layer(glow, await area.bin(folder + "tourney_line_up_map.bin"), palettes, { view: { y: 11 } });
  const hole = (image: RgbaImage, wanted: boolean) => {
    for (const { from, to, inner } of GLOW_HOLES.filter((entry) => entry.down === wanted)) {
      for (const [left, right] of HOLE_COLUMNS[inner ? "inner" : "outer"]) {
        for (let y = from; y < to; y++) image.data.fill(0, (y * image.width + left!) * 4, (y * image.width + right!) * 4);
      }
    }
  };
  hole(down, false);
  hole(up, true);
  const lower = crop(composite(down, up), 0, GLOW_SPLIT, down.width, down.height - GLOW_SPLIT);
  await area.write("dome-glow.png", fillBackdrop(composite(composite(up, down), lower, 0, GLOW_SPLIT), backdrop));
  const tree = await area.tiles(folder + "tourney_tree.png");
  await area.write("dome-tree.png", layer(tree, await area.bin(folder + "tourney_tree.bin"), palettes));
  await area.write("dome-lines.png", sheet(tree, palettes[LINE_TILES.palette]!, Array.from({ length: LINE_TILES.count }, (_, tile) => LINE_TILES.first + tile), 1, 1));

  const cards = await area.tiles(folder + "tourney_info_card.png");
  const [match] = await area.pal(folder + "tourney_match_card_bg.pal");
  const background = await area.bin(folder + "tourney_info_card_bg.bin");
  // 64x64 em quatro blocos de 32x32: a coluna da esquerda, com a ficha da partida em cima e a do treinador embaixo
  const blocks = await area.bin(folder + "tourney_info_card_tilemap.bin");
  const map = Uint8Array.from([...blocks.subarray(0, 0x800), ...blocks.subarray(0x1000, 0x1800)]);
  for (const [name, colors, y] of [["trainer", palettes, 160], ["match", palettes.map((bank, slot) => (slot === 5 ? match! : bank)), 0]] as const) {
    await area.write("dome-" + name + ".png", composite(fillBackdrop(layer(cards, background, colors), backdrop), layer(cards, map, colors, { heightTiles: 64, view: { y } })));
  }

  const buttons = await area.tiles(folder + "tourney_buttons.png");
  const colors = await area.pal(folder + "tourney_buttons.pal");
  await area.write("dome-balls.png", sheet(buttons, colors[0]!, [20, 24], 4, 2));
  await area.write("dome-close.png", sheet(buttons, colors[1]!, [8, 0, 40, 32], 8, 4));
  await area.write("dome-arrow-up.png", sheet(buttons, colors[2]!, [18], 2, 2));
  await area.write("dome-arrow-right.png", sheet(buttons, colors[2]!, [16], 2, 1));
}

/** As telas do Battle Frontier. */
export async function scrapeHoennFrontierScreens(): Promise<void> {
  const area = await HoennArea.open("frontier");
  // gBattleArenaJudgmentSymbolsGfx: o X, o triângulo, o círculo e a linha, em 16x16
  const symbols = await area.png("graphics/battle_frontier/arena_judgment_symbols.png");
  await area.write("judgment.png", renderSprite(symbols, symbols.palette));

  // battle_factory_screen.c: o fundo, o quadro atrás do Pokémon, as Poké Balls e as peças dos menus
  const factory = "graphics/battle_frontier/factory_screen/";
  const menu = await area.pal(factory + "menu.png");
  await area.write("factory-menu.png", fillBackdrop(layer(await area.tiles(factory + "menu.png"), await area.bin(factory + "menu.bin"), menu), menu[0]![0]!));
  const picture = await area.pal(factory + "mon_pic_bg.png");
  await area.write("factory-picture.png", layer(await area.tiles(factory + "mon_pic_bg.png"), rectMap(await area.bin(factory + "mon_pic_bg.bin"), 8, 8), () => picture[0], { view: { width: 64, height: 64 } }));
  const balls = await area.tiles("graphics/starter_choose/pokeball_selection.png");
  for (const [name, file] of [["gray", "pokeball_gray"], ["selected", "pokeball_selected"]] as const) {
    await area.write("factory-ball-" + name + ".png", sheet(balls, (await area.pal(factory + file + ".pal"))[0]!, [0], 16, 4));
  }
  const pieces = (await area.pal(factory + "interface.pal"))[0]!;
  for (const piece of ["arrow", "menu_highlight_left", "menu_highlight_right", "action_box_left", "action_box_right"]) {
    await area.write("factory-" + piece.replaceAll("_", "-") + ".png", renderSprite(await area.png(factory + piece + ".png"), pieces));
  }
  await domeScreens(area);
  await trainerHillArt(area);
  await pyramidScreens(area);
  await area.manifest({ factoryText: (await area.pal(factory + "text.pal"))[0]!, domeText: (await area.pal("graphics/battle_interface/text.pal"))[0]!, domeOut: (await area.pal("graphics/battle_frontier/tourney_buttons.pal"))[3]![1]! });
}
