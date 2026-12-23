import { getVar, pauseScript } from "../script.js";
import type { Facing } from "../state.js";
import type { EmeraldPart } from "./parts.js";

/** constants/battle_frontier.h SPECIAL_BATTLE_STEVEN. */
const isStevenBattle = (value: number | string) => value === "SPECIAL_BATTLE_STEVEN" || Number(value) === 8;

/** As batalhas que os scripts do Emerald montam: a demonstração do Wally, a do Centro Espacial com o Steven e a volta da batalha de dois treinadores. */
export const battles: EmeraldPart = {
  async command(_context, op, args) {
    // a equipe do bot continua inteira: a batalha já usa só os escolhidos, na ordem
    return op === "frontier_saveparty" || (op === "frontier_set" && args[0] === "FRONTIER_DATA_SELECTED_MON_ORDER") ? "next" : undefined;
  },
  async special({ host, state, run, collectText }, name) {
    switch (name) {
      case "LoadWallyZigzagoon":
      case "ReducePlayerPartyToSelectedMons":
        return "next";
      case "StartWallyTutorialBattle":
        return collectText ? pauseScript(host, run, { kind: "cutscene", scene: "wally-catch" }) : "next";
      case "DoSpecialTrainerBattle":
        // battle_tower.c SPECIAL_BATTLE_STEVEN: os dois vêm do MaxieTrainer e do TabithaTrainer do mapa
        if (!isStevenBattle(getVar(state, "VAR_0x8004"))) return undefined;
        return pauseScript(host, run, { kind: "battle", trainer: "TRAINER_MAXIE_MOSSDEEP", trainer2: "TRAINER_TABITHA_MOSSDEEP", partner: "steven", early: false });
      case "PlayerFaceTrainerAfterBattle":
        // só muda algo quando dois treinadores vieram: o jogador ficou olhando para o segundo e quem fala é o primeiro
        if (state.vars.SLIDEDEX_FACE_TRAINER) state.player.facing = state.vars.SLIDEDEX_FACE_TRAINER as Facing;
        delete state.vars.SLIDEDEX_FACE_TRAINER;
        return "next";
      default:
        return undefined;
    }
  },
};
