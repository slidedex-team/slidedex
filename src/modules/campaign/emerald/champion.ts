import { setFlag, type ScriptHost } from "../script.js";
import { awardRibbon, countRibbon } from "./ribbons.js";

/** post_battle_event_funcs.c GameClear: a CHAMPION RIBBON de quem ainda não a tem, contada em GAME_STAT_RECEIVED_RIBBONS. */
export async function championRibbons(host: ScriptHost): Promise<void> {
  const winners = (await host.party()).filter((mon) => !mon.egg && !mon.ribbons?.includes("champion"));
  if (!winners.length) return;
  countRibbon(host);
  setFlag(host.state, "FLAG_SYS_RIBBON_GET");
  await awardRibbon(host, winners, "champion");
}
