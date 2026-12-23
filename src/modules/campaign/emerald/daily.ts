import { setFlag, type ScriptHost } from "../script.js";
import { newLotteryNumber, updateMirage } from "./luck.js";
import { updateTrendsPerDay } from "./trend.js";
import { updateTelevisionPerDay } from "./tv.js";

/** Lugares em que o DoTimeBasedEvents não olha o relógio (InPokemonCenter): o dia só vira quando o jogador sai. */
const CLOCK_STOPS = /_POKEMON_CENTER_1F$|^MAP_EVER_GRANDE_CITY_POKEMON_LEAGUE_1F$|^MAP_BATTLE_COLOSSEUM_|^MAP_TRADE_CENTER$|^MAP_RECORD_CORNER$/;

/** clock.c DoTimeBasedEvents (UpdatePerDay): o que muda no Emerald quando o dia vira no relógio do jogador. */
export function updatePerDay(host: Pick<ScriptHost, "state" | "world" | "rng" | "localTime" | "playerName" | "trainerId">): void {
  const { state } = host;
  const today = host.localTime?.().days;
  if (today === undefined || CLOCK_STOPS.test(state.map)) return;
  const last = state.vars.VAR_DAYS;
  if (last !== undefined && today <= Number(last)) return;
  state.vars.VAR_DAYS = today;
  if (last === undefined) return;
  for (const flag of state.flags.filter((name) => name.startsWith("FLAG_DAILY_"))) setFlag(state, flag, false);
  const days = today - Number(last);
  updateTrendsPerDay(host, days);
  updateTelevisionPerDay(host, days);
  updateMirage(host, days);
  const cycle = (name: string, length: number) => {
    state.vars[name] = ((Number(state.vars[name]) || 0) + days) % length;
  };
  cycle("VAR_BIRCH_STATE", 7);
  cycle("VAR_FRONTIER_MANIAC_FACILITY", 10);
  cycle("VAR_FRONTIER_GAMBLER_CHALLENGE", 12);
  setFlag(state, "FLAG_SYS_SHOAL_ITEM");
  newLotteryNumber(host, days);
}
