import { tradeImages } from "../trade/scrapeTrade.js";
import { HoennArea, composite, crop, fillBackdrop, layer, renderSprite } from "./kit.js";

/**
 * A tela de troca do Emerald (trade.c e data/trade.h), com as mesmas camadas da de Kanto, e a cena de chocar o ovo
 * (egg_hatch.c CB2_LoadEggHatch), que usa a plataforma da troca: BG1 = gTradeGba_Gfx com gTradeGba2_Pal nos bancos 1 a 5 e
 * gTradePlatform_Tilemap (64x32); BG0 = a caixa de texto da batalha, só com o banco 0 da paleta.
 */
export async function scrapeHoennTrade(): Promise<void> {
  const area = await HoennArea.open("trade");
  for (const [name, image] of Object.entries(await tradeImages(area.source))) await area.write(name, image);
  const text = (await area.pal("graphics/trade/text.pal"))[0]!;

  const textbox = (await area.pal("graphics/battle_interface/textbox_0.pal"))[0]!;
  const platform = [textbox, ...(await area.pal("graphics/trade/gba_pal2.pal"))];
  const bg1 = layer(await area.tiles("graphics/trade/gba.png"), await area.bin("graphics/trade/platform.bin"), platform, { widthTiles: 64, heightTiles: 32 });
  const bg0 = layer(await area.tiles("graphics/battle_interface/textbox.png"), await area.bin("graphics/battle_interface/textbox_map.bin"), platform);
  await area.write("hatch-background.png", composite(fillBackdrop(crop(bg1, 0, 0, 240, 160), textbox[0]!), crop(bg0, 0, 0, 240, 160)));
  const egg = (await area.pal("graphics/pokemon/egg/normal.pal"))[0]!;
  for (const name of ["hatch", "shard"]) await area.write("egg-" + name + ".png", renderSprite(await area.png("graphics/pokemon/egg/" + name + ".png"), egg));

  await area.manifest({ text: { fg: text[15], shadow: text[14] }, hatch: { bg: textbox[15], fg: textbox[5], shadow: textbox[6] } });
}
