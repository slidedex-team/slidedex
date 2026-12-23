import { pauseScript, visitingTrainerOf } from "../script.js";
import { frontierData } from "./frontierData.js";
import type { EmeraldPart } from "./parts.js";

/** FillEReaderTrainerWithPlayerData: a classe do cartão sai dos bytes do ID do treinador. */
export function visitorClass(female: boolean, trainerId: number, secretId: number): string {
  const classes = frontierData().towerClasses[female ? "female" : "male"];
  const bytes = [trainerId, secretId].flatMap((id) => [id & 0xff, (id >> 8) & 0xff]);
  return classes[bytes.reduce((sum, byte) => sum + byte, 0) % classes.length]!;
}

/** constants/battle_frontier.h SPECIAL_BATTLE_EREADER. */
const isEReaderBattle = (value: number | string | undefined) => value === "SPECIAL_BATTLE_EREADER" || Number(value) === 2;

/**
 * A casa dos eventos de Sootopolis (SootopolisCity_MysteryEventsHouse): o treinador do e-Reader, que aqui é outro
 * treinador de Hoenn do servidor, como em Seven Island; o resto dos specials dele tem o mesmo nome em Kanto.
 */
export const VISITING_HOUSE_PART: EmeraldPart = {
  async command({ host, state }, op) {
    if (op !== "frontier_checkvisittrainer") return undefined;
    // ValidateEReaderTrainer: 0, o cartão vale; 1, não há visitante
    const visitor = await host.visitingTrainer?.();
    if (visitor) state.strVars.SLIDEDEX_EREADER = JSON.stringify(visitor);
    else delete state.strVars.SLIDEDEX_EREADER;
    state.vars.VAR_RESULT = visitor ? 0 : 1;
    return "next";
  },
  async special({ host, state, run, collectText }, name) {
    switch (name) {
      case "SetEReaderTrainerGfxId":
        state.vars.VAR_OBJ_GFX_ID_0 = frontierData().classes[visitingTrainerOf(state)?.facilityClass ?? ""]?.gfx ?? "OBJ_EVENT_GFX_BOY_1";
        return "next";
      case "CopyEReaderTrainerGreeting":
        state.strVars.gStringVar4 = visitingTrainerOf(state)?.greeting ?? "";
        return "next";
      case "DoSpecialTrainerBattle":
        if (!isEReaderBattle(state.vars.VAR_0x8004)) return undefined;
        if (visitingTrainerOf(state)) return pauseScript(host, run, { kind: "battle", trainer: "EREADER", early: false, tower: true, ereader: true });
        state.vars.VAR_RESULT = 3;
        return "next";
      case "FieldShowRegionMap":
        return collectText ? pauseScript(host, run, { kind: "wall-map" }) : "next";
      default:
        return undefined;
    }
  },
};
