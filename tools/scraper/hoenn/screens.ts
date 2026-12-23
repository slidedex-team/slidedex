import { scrapeHoennBerries } from "./berries.js";
import { scrapeHoennContests } from "./contests.js";
import { scrapeHoennDex } from "./dex.js";
import { scrapeHoennEasyChat } from "./easyChat.js";
import { scrapeHoennEnding } from "./ending.js";
import { scrapeHoennFilms } from "./films.js";
import { scrapeHoennFrontierScreens } from "./frontier-screens.js";
import { scrapeHoennMail } from "./mail.js";
import { scrapeHoennMatchCall } from "./matchCall.js";
import { scrapeHoennMonAnims } from "./monAnims.js";
import { scrapeHoennNewGame } from "./newGame.js";
import { scrapeHoennPc } from "./pc.js";
import { scrapeHoennPokeblock } from "./pokeblock.js";
import { scrapeHoennPokenav } from "./pokenav.js";
import { scrapeHoennRegion } from "./region.js";
import { scrapeHoennScenes } from "./scenes.js";
import { scrapeHoennSecretBase } from "./secretBase.js";
import { scrapeHoennTv } from "./tv.js";
import { scrapeHoennShop } from "./shop.js";
import { scrapeHoennTrade } from "./trade.js";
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
  "mon-anims": scrapeHoennMonAnims,
  trade: scrapeHoennTrade,
  ending: scrapeHoennEnding,
  "new-game": scrapeHoennNewGame,
  berries: scrapeHoennBerries,
  pokeblock: scrapeHoennPokeblock,
  contest: scrapeHoennContests,
  "secret-base": scrapeHoennSecretBase,
  tv: scrapeHoennTv,
  "easy-chat": scrapeHoennEasyChat,
  "match-call": scrapeHoennMatchCall,
  frontier: scrapeHoennFrontierScreens,
  scenes: scrapeHoennScenes,
  films: scrapeHoennFilms,
};

export async function scrapeHoennScreens(area?: string): Promise<void> {
  if (area && !HOENN_SCREENS[area]) throw new Error("Área desconhecida: " + area + " (use " + Object.keys(HOENN_SCREENS).join(", ") + ")");
  for (const [name, scrape] of Object.entries(HOENN_SCREENS)) if (!area || area === name) await scrape();
}
