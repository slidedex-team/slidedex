import { setFlag, type ScriptHost } from "../script.js";

/** post_battle_event_funcs.c GameClear: a CHAMPION RIBBON de quem ainda não a tem, contada em GAME_STAT_RECEIVED_RIBBONS. */
export async function championRibbons(host: ScriptHost): Promise<void> {
  const { state } = host;
  const winners = (await host.party()).filter((mon) => !mon.egg && !mon.ribbons?.includes("champion"));
  if (!winners.length) return;
  for (const mon of winners) await host.giveRibbon?.(mon.id, "champion");
  state.vars.SLIDEDEX_STAT_RECEIVED_RIBBONS = (Number(state.vars.SLIDEDEX_STAT_RECEIVED_RIBBONS) || 0) + 1;
  setFlag(state, "FLAG_SYS_RIBBON_GET");
}
