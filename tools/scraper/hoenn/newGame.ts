import { composite, fillBackdrop, HoennArea, layer, renderSprite, sheet, sprite } from "./kit.js";

/**
 * O começo do Emerald: a fala do Prof. Birch (main_menu.c, Task_NewGameBirchSpeech_*) e a mala dele com as três Poké
 * Balls (starter_choose.c).
 */
export async function scrapeHoennNewGame(): Promise<void> {
  const area = await HoennArea.open("new-game");

  // sBirchSpeechBgGradientPal: o chão com as cores 1 a 8 a partir de cada ponto do degradê (0 aceso, 8 apagado)
  const speech = "graphics/birch_speech/";
  const palettes = [...(await area.pal(speech + "bg0.pal")), ...(await area.pal(speech + "bg1.pal"))];
  const gradient = (await area.pal(speech + "bg2.pal"))[0]!;
  const tiles = await area.tiles(speech + "shadow.png");
  const map = await area.bin(speech + "map.bin");
  for (let step = 0; step <= 8; step++) {
    const lit = [palettes[0]![0]!, ...gradient.slice(step, step + 8), ...palettes[0]!.slice(9)];
    await area.write("platform-" + step + ".png", layer(tiles, map, [lit, palettes[1]!], { view: { width: 256 } }));
  }
  const birch = await area.png(speech + "birch.png");
  await area.write("birch.png", renderSprite(birch, birch.palette));
  const particles = await area.tiles("graphics/battle_anims/sprites/particles.png");
  await area.write("particles.png", sheet(particles, (await area.pal("graphics/battle_anims/sprites/circle_impact.png"))[0]!, [0, 1, 2], 1, 1));

  const starter = "graphics/starter_choose/";
  const bagTiles = await area.tiles(starter + "tiles.png");
  const bagPalette = await area.pal(starter + "tiles.png");
  const grass = fillBackdrop(layer(bagTiles, await area.bin(starter + "birch_grass.bin"), bagPalette), bagPalette[0]![0]!);
  await area.write("bag.png", composite(grass, layer(bagTiles, await area.bin(starter + "birch_bag.bin"), bagPalette)));
  const balls = await area.tiles(starter + "pokeball_selection.png");
  const ballPalette = (await area.pal(starter + "pokeball_selection.png"))[0]!;
  await area.write("balls.png", sheet(balls, ballPalette, [0, 16, 32], 16, 4));
  await area.write("hand.png", sprite(balls, ballPalette, 48, 16, 4));
  const circle = await area.png(starter + "starter_circle.png");
  await area.write("circle.png", renderSprite(circle, circle.palette));
  await area.manifest({});
}
