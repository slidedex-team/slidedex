import { scrapeHoennBerries } from "./berries.js";
import { scrapeHoennDex } from "./dex.js";
import { scrapeHoennMail } from "./mail.js";
import { scrapeHoennPc } from "./pc.js";
import { scrapeHoennPokeblock } from "./pokeblock.js";
import { scrapeHoennPokenav } from "./pokenav.js";
import { scrapeHoennRegion } from "./region.js";
import { scrapeHoennShop } from "./shop.js";
import { scrapeHoennUi } from "./ui.js";

/** As telas do Emerald, uma tarefa por área (hoenn-screens roda todas; hoenn-screens <área>, só uma). */
export const HOENN_SCREENS: Record<string, () => Promise<void>> = {
  ui: scrapeHoennUi,
  shop: scrapeHoennShop,
  pc: scrapeHoennPc,
  mail: scrapeHoennMail,
  dex: scrapeHoennDex,
  region: scrapeHoennRegion,
  pokenav: scrapeHoennPokenav,
  berries: scrapeHoennBerries,
  pokeblock: scrapeHoennPokeblock,
};

export async function scrapeHoennScreens(area?: string): Promise<void> {
  if (area && !HOENN_SCREENS[area]) throw new Error("Área desconhecida: " + area + " (use " + Object.keys(HOENN_SCREENS).join(", ") + ")");
  for (const [name, scrape] of Object.entries(HOENN_SCREENS)) if (!area || area === name) await scrape();
}
