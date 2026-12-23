import { setFlag, type PartyMember, type ScriptHost } from "../script.js";
import type { EmeraldPart } from "./parts.js";
import { gameStat } from "./tv.js";
import { televiseRibbon } from "./tvEvents.js";

/** As fitas dos Pokémon: quem ganha uma e já tem muitas vira programa de TV. */

/** NUM_CUTIES_RIBBONS */
const CUTIES_RIBBONS = 4;
/** MAX_TOTAL_EVS */
const MAX_TOTAL_EVS = 510;

/** Dá a mesma fita a cada um; o que ficou com mais fitas (o primeiro, no empate) aparece no Spot the Cuties. */
export async function awardRibbon(host: ScriptHost, members: readonly PartyMember[], ribbon: string): Promise<void> {
  let best: { member: PartyMember; count: number } | undefined;
  for (const member of members) {
    const count = (member.ribbons?.length ?? 0) + 1;
    await host.giveRibbon?.(member.id, ribbon);
    if (!best || count > best.count) best = { member, count };
  }
  if (best && best.count > CUTIES_RIBBONS) televiseRibbon(host, best.member.name ?? host.speciesName(best.member.dex), best.count, ribbon.split("-")[0]!.toUpperCase());
}

export function countRibbon({ state }: Pick<ScriptHost, "state">): void {
  state.vars.SLIDEDEX_STAT_RECEIVED_RIBBONS = gameStat(state, "RECEIVED_RIBBONS") + 1;
}

/** A Effort Ribbon da mulher de Slateport. */
export const RIBBON_PART: EmeraldPart = {
  async special({ host, state }, name, result) {
    const lead = async () => (await host.party()).find((member) => !member.egg);
    switch (name) {
      case "LeadMonHasEffortRibbon":
        result((await lead())?.ribbons?.includes("effort") ? 1 : 0);
        return "next";
      case "Special_AreLeadMonEVsMaxedOut":
        result(((await lead())?.evTotal ?? 0) >= MAX_TOTAL_EVS ? 1 : 0);
        return "next";
      case "GiveLeadMonEffortRibbon": {
        const member = await lead();
        countRibbon(host);
        setFlag(state, "FLAG_SYS_RIBBON_GET");
        if (member) await awardRibbon(host, [member], "effort");
        return "next";
      }
      default:
        return undefined;
    }
  },
};
