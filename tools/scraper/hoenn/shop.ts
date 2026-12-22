import { HoennArea, layer } from "./kit.js";

/** O fundo da compra do Poké Mart (BuyMenuDecompressBgGraphics, src/shop.c): gShopMenu_Tilemap no BG1; onde o tile é 0 aparece o mapa. */
export async function scrapeHoennShop(): Promise<void> {
  const area = await HoennArea.open("shop");
  const palette = (await area.pal("graphics/shop/menu.png"))[0]!;
  await area.write("menu.png", layer(await area.tiles("graphics/shop/menu.png"), await area.bin("graphics/shop/menu.bin"), () => palette));
  await area.manifest({});
}
