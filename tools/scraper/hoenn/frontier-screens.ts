import { HoennArea, renderSprite } from "./kit.js";

/** As telas do Battle Frontier. */
export async function scrapeHoennFrontierScreens(): Promise<void> {
  const area = await HoennArea.open("frontier");
  // gBattleArenaJudgmentSymbolsGfx: o X, o triângulo, o círculo e a linha, em 16x16
  const symbols = await area.png("graphics/battle_frontier/arena_judgment_symbols.png");
  await area.write("judgment.png", renderSprite(symbols, symbols.palette));
}
