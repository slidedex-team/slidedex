import { fillBackdrop, HoennArea, layer, rectMap, renderSprite, sheet } from "./kit.js";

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
  await area.manifest({ factoryText: (await area.pal(factory + "text.pal"))[0]! });
}
